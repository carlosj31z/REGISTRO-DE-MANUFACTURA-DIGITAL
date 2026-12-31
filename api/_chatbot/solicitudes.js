// Registro de solicitudes, común al bot guiado (sin IA) y al motor con Claude.
import { sb, enc } from './supabase.js';
import { alRegistrar, alRegistrarLote } from './avisos.js';

// automatico: los cambios completos (habilitar paso / decimales) pasan directo al ejecutor.
// aprobacion: todo espera a que el analista lo apruebe en la bandeja o por WhatsApp.
export const MODO = (process.env.CHATBOT_MODO || 'automatico').toLowerCase();
export const ACCIONES_AUTOMATICAS = ['cambiar_predecesor', 'configurar_decimal', 'quitar_cc'];
// Número del paso como lo ve Producción en el registro: 4.4.11 (paso) o 4.4.11.1 (proceso menor).
const NUM_PASO = /^\d{1,2}(\.\d{1,3}){2,3}$/;
const esPM = (n) => String(n).split('.').length === 4;
// Pedidos de solo lectura que el ejecutor atiende en SAP (no escriben nada): estado del RMD, plantilla y PDF del master.
export const ACCIONES_LECTURA = { estado_rmd: 'estado', plantilla: 'documento', pdf_master: 'documento' };

// ---------- validación de cambios: decide si el ejecutor puede aplicarlos solo ----------
export function cambioCompleto(c) {
  if (c && ACCIONES_LECTURA[c.accion]) return true;
  if (!c || !ACCIONES_AUTOMATICAS.includes(c.accion)) return false;
  // Bot guiado (2026-11-18): el paso va por su número del registro; el ejecutor lo ubica en el RMD.
  if (c.numero !== undefined) {
    if (!NUM_PASO.test(String(c.numero))) return false;
    if (c.accion === 'quitar_cc') return true;
    if (c.accion === 'configurar_decimal') return Number.isInteger(c.decimal) && c.decimal >= 0 && c.decimal <= 6;
    if (esPM(c.numero)) return false; // un proceso menor no tiene predecesor
    if (c.sin_predecesor) return !c.predecesor_numero;
    return NUM_PASO.test(String(c.predecesor_numero || '')) && !esPM(c.predecesor_numero);
  }
  // Formato anterior: lista + texto u orden del paso; el predecesor, por texto u orden.
  if (c.accion === 'quitar_cc' || !c.lista || !(c.paso || Number.isInteger(c.orden_paso))) return false;
  if (c.accion === 'cambiar_predecesor') return Boolean(c.sin_predecesor) !== Boolean(c.predecesor || Number.isInteger(c.predecesor_orden));
  if (c.accion === 'configurar_decimal') return Number.isInteger(c.decimal) && c.decimal >= 0 && c.decimal <= 6;
  return false;
}

export function limpiarCambios(lista) {
  if (!Array.isArray(lista)) return [];
  return lista.map((c) => {
    if (c && ACCIONES_LECTURA[c.accion]) return { accion: c.accion };
    if (c && c.numero !== undefined) {
      const x = { accion: c.accion, numero: String(c.numero).trim() };
      if (c.accion === 'configurar_decimal' && c.decimal !== undefined) x.decimal = Number(c.decimal);
      if (c.accion === 'cambiar_predecesor') {
        if (c.sin_predecesor) x.sin_predecesor = true;
        else if (c.predecesor_numero) x.predecesor_numero = String(c.predecesor_numero).trim();
      }
      return x;
    }
    const x = { accion: c.accion, lista: String(c.lista || '').trim(), paso: String(c.paso || '').trim() };
    if (Number.isInteger(c.orden_paso)) x.orden_paso = c.orden_paso;
    if (c.accion === 'cambiar_predecesor') {
      if (c.sin_predecesor) x.sin_predecesor = true;
      else if (c.predecesor) x.predecesor = String(c.predecesor).trim();
      if (Number.isInteger(c.predecesor_orden)) x.predecesor_orden = c.predecesor_orden;
      if (c.predecesor_lista && !c.sin_predecesor) x.predecesor_lista = String(c.predecesor_lista).trim();
    }
    if (c.accion === 'configurar_decimal' && c.decimal !== undefined) x.decimal = Number(c.decimal);
    return x;
  });
}

const soloDigitos = (x) => String(x || '').replace(/\D/g, '');

// Origen identificado: el chat web abierto con la clave (enlace con la clave adentro o clave recordada en el equipo) o
// un número de WhatsApp de la lista. Sin clave el chat funciona, pero los cambios y los documentos los aprueba el analista.
export function origenConfiable(quien) {
  if (quien.canal === 'web') return quien.confiable === true;
  if (quien.canal === 'whatsapp') {
    const lista = (process.env.CHATBOT_WHATSAPP_PERMITIDOS || '').split(',').map(soloDigitos).filter(Boolean);
    return lista.includes(soloDigitos(String(quien.contacto).replace(/^wa:/, '')));
  }
  return false;
}

/** Fila de chatbot_solicitudes para un pedido: valida los cambios y decide si va directo al ejecutor («lista») o al analista. */
function armarFila(input, quien, conversacion = '') {
  const cambios = limpiarCambios(input.cambios);
  const rmdOk = /^\d{10}$/.test(String(input.rmd || '').trim());
  // El RMD se identifica por su código, por el lote (el ejecutor lo busca en «Ver OP») o por material + etapa.
  const material = String(input.material || '').trim().toUpperCase();
  const ubicable = rmdOk || Boolean(material && input.etapa) || Boolean(String(input.op_lote || '').trim());
  // El ejecutor puede atenderlo solo si es un cambio completo (habilitar paso / decimales) o un pedido de lectura.
  const tipoOk = (c) => (ACCIONES_LECTURA[c.accion] ? input.tipo === ACCIONES_LECTURA[c.accion] : input.tipo === 'cambio');
  const automatica = ubicable && cambios.length > 0 && cambios.every((c) => cambioCompleto(c) && tipoOk(c));
  // Decisión de Carlos (2026-11-17, tarjeta «Todo sin supervisión», con el riesgo explicado: la página es pública):
  // todo lo que el ejecutor puede atender va directo, con o sin lote y con o sin clave. El ejecutor sigue validando el RMD,
  // el paso y el lote (si se dio) antes de tocar SAP, y el analista recibe el aviso. CHATBOT_MODO=aprobacion frena los
  // cambios en SAP (la lectura sigue directa).
  const directo = input.tipo === 'estado' || input.tipo === 'documento' || MODO === 'automatico';
  const estado = automatica && directo ? 'lista' : 'nueva';
  return {
    canal: quien.canal,
    contacto: quien.contacto,
    nombre: quien.nombre || null,
    area: quien.area || null,
    tipo: input.tipo,
    prioridad: input.prioridad || 'normal',
    resumen: String(input.resumen || '').slice(0, 300),
    rmd: rmdOk ? String(input.rmd).trim() : null,
    material: material || null,
    producto: input.producto || null,
    etapa: input.etapa || null,
    planta: input.planta || null,
    op_lote: input.op_lote || null,
    detalle: String(input.detalle || ''),
    cambios,
    automatica,
    estado,
    conversacion: String(conversacion || '').slice(-6000),
  };
}

/** Varios pedidos a la vez (p. ej. la plantilla de varios RMD): se guardan juntos y con un solo aviso. */
export async function registrarLote(inputs, quien, titulo, conversacion = '') {
  const filas = inputs.map((i) => armarFila(i, quien, conversacion));
  if (!filas.length) return [];
  const creadas = await sb('chatbot_solicitudes', { method: 'POST', body: filas, prefer: 'return=representation' });
  await alRegistrarLote(creadas, titulo).catch((e) => console.error('avisos', e.message));
  return creadas;
}

export async function registrarSolicitud(input, quien, conversacion = '') {
  const fila = armarFila(input, quien, conversacion);
  const { estado, automatica } = fila;
  const [creada] = await sb('chatbot_solicitudes', { method: 'POST', body: fila, prefer: 'return=representation' });
  await alRegistrar(creada).catch((e) => console.error('avisos', e.message));
  let siguiente;
  if (estado === 'lista') {
    siguiente =
      'Se aplicará automáticamente en SAP con la cuenta del analista en unos minutos (Guardar y Actualizar RMD en Línea). ' +
      'El analista recibe el detalle. Avisa a la persona que le confirmaremos el resultado.';
  } else if (automatica) {
    siguiente = 'Quedó para que el analista lo apruebe; al aprobarlo se aplica solo en SAP.';
  } else {
    siguiente = 'El analista de Documentación Técnica lo revisará y responderá por este mismo chat.';
  }
  return { solicitud: creada, texto: JSON.stringify({ numero: creada.id, estado, que_sigue: siguiente }) };
}

export async function misSolicitudes(contacto, limite = 5) {
  return sb(
    `chatbot_solicitudes?contacto=eq.${enc(contacto)}&select=id,creado,tipo,resumen,estado,resultado,respuesta_analista,ejecucion_inicio,ejecutado_en&order=id.desc&limit=${limite}`
  );
}

export async function verMisSolicitudes(quien) {
  const filas = await sb(
    `chatbot_solicitudes?contacto=eq.${enc(quien.contacto)}&select=id,creado,resumen,estado,resultado,respuesta_analista&order=id.desc&limit=5`
  );
  return JSON.stringify(filas.length ? filas : 'No tiene solicitudes registradas.');
}

