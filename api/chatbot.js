// API del asistente de configuraciones para el chat web (/chatbot/) y la bandeja del analista.
// POST JSON { accion, ... }. Variables de entorno: ver chatbot/LEEME.md.
import { atender, reiniciarConversacion, motorListo, MOTOR } from './_chatbot/motor.js';
import { MODO, conHilo, escribirAlAnalista, reabierta, respuestaDelAnalista } from './_chatbot/solicitudes.js';
import { sb, enc } from './_chatbot/supabase.js';
import { despertarEjecutor, enviarWhatsApp, notificarAvance, notificarResultado, repoEjecutor, textoParaPersona, whatsappListo } from './_chatbot/avisos.js';
import { datosSap, enVivo, textoFrescura, panorama, explorador, exportar, ficha, sugerir, SITUACIONES, ETAPAS } from './_chatbot/datos.js';
import { anotarUso, despertando } from './_chatbot/vivo.js';
import { entender } from './_chatbot/entender.js';

export const config = { maxDuration: 60 };

const ESTADOS = ['nueva', 'lista', 'ejecutando', 'ejecutada', 'corregir', 'revisar', 'rechazada', 'resuelta', 'cancelada'];

function esAnalista(req) {
  const clave = process.env.CHATBOT_CLAVE_ANALISTA;
  return Boolean(clave) && req.headers['x-clave-analista'] === clave;
}

// El chat funciona sin clave (pedido de Carlos, 2026-11-17). Con la clave (enlace que la trae, recordada en el
// equipo) el origen queda identificado y los cambios y documentos van directo al ejecutor.
function conClave(req) {
  const clave = process.env.CHATBOT_CLAVE;
  return (Boolean(clave) && req.headers['x-clave'] === clave) || esAnalista(req);
}

const PLANTAS = ['ATE', 'LIMA'];
const corto = (v, max = 80) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const entero = (v, min, max, defecto) => (Number.isInteger(v) ? Math.min(max, Math.max(min, v)) : defecto);

const COLUMNAS_PROPIAS = 'id,creado,tipo,resumen,estado,rmd,producto,etapa,op_lote,material,detalle,cambios,resultado,respuesta_analista,ejecucion_inicio,ejecutado_en';
const TERMINADAS = ['ejecutada', 'corregir', 'revisar', 'rechazada', 'resuelta'];
const DOCUMENTOS = { plantilla: 'Plantilla para Producción', pdf_master: 'PDF del master', estado_rmd: 'Estado en SAP', revisar_paso: 'Revisión del paso' };

/** Lo que el chat web muestra de una solicitud propia. Al terminar, el mismo texto que recibiría por WhatsApp. */
function propia(fila) {
  const s = conHilo(fila);
  const doc = DOCUMENTOS[((s.cambios || [])[0] || {}).accion];
  const titulo = doc || (s.tipo === 'cambio' ? s.resumen : String(s.resumen || '').split(/ - (?:RMD|lote|material) |: /)[0]);
  const lineas = String(s.detalle || '').split('\n');
  return {
    id: s.id, creado: s.creado, tipo: s.tipo, titulo, resumen: s.resumen, estado: s.estado, rmd: s.rmd || '', producto: s.producto || '', etapa: s.etapa || '',
    lote: s.op_lote || '', material: s.material || '',
    detalle: doc ? '' : (s.tipo === 'cambio' && lineas.length > 1 ? lineas.slice(1).map((l) => l.replace(/^- /, '')).join('\n') : s.detalle || ''),
    opciones: s.estado === 'corregir' ? (((s.cambios || []).find((c) => c.error) || {}).opciones || []).map((o) => o.num) : undefined,
    respuesta_analista: s.respuesta_analista || '', hilo: s.hilo, inicio: s.ejecucion_inicio || null, fin: s.ejecutado_en || null,
    aviso: TERMINADAS.includes(s.estado) ? textoParaPersona(s) : '',
    avance: s.estado === 'ejecutando' ? s.resultado || '' : '',
  };
}

/** El explorador del chat web: consultas de solo lectura sobre los datos de SAP que ya tiene Status RMD. */
async function explorar(b, res) {
  const ix = await datosSap();
  if (!ix) return res.json({ sinDatos: true });
  if (b.accion === 'resumen') return res.json(panorama(ix));
  if (b.accion === 'ficha') {
    // Por master o, en un enlace compartido, por el código del RMD.
    const codigo = corto(b.rmd, 20), linaje = b.linaje ? corto(b.linaje, 40) : [...(ix.porCodigo.get(codigo) || [])].find((l) => ficha(ix, l));
    const f = linaje ? ficha(ix, linaje) : null;
    return f ? res.json(f) : res.status(404).json({ error: 'Ese RMD no tiene una versión Autorizada, Ingresada ni Suspendida.' });
  }
  if (b.accion === 'sugerir') {
    // Mientras se escribe en el chat: solo si lo escrito parece un producto o un código, no un pedido.
    const texto = corto(b.texto), x = entender(texto);
    return res.json({ sugerencias: x.intencion && x.intencion !== 'explorar' ? [] : sugerir(ix, texto, 5) });
  }
  const textos = (l, max) => (Array.isArray(l) ? l : []).slice(0, max).map((t) => corto(t, 60)).filter(Boolean);
  const filtro = (f) => ({
    texto: corto(f.texto), situacion: f.situacion === 'ordenes' || Object.hasOwn(SITUACIONES, f.situacion || '') ? f.situacion : '',
    etapas: textos(f.etapas, 5).filter((e) => ETAPAS.includes(e)), planta: PLANTAS.includes(f.planta) ? f.planta : '',
  });
  if (b.accion === 'exportar') {
    const f = b.filtro && typeof b.filtro === 'object' ? b.filtro : {}, dia = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '');
    return res.json(exportar(ix, { ...filtro(f), cc: corto(f.cc, 20), rmds: textos(f.rmds, 200), revisor: textos(f.revisor, 20), desde: dia(f.desde), hasta: dia(f.hasta) }));
  }
  return res.json(explorador(ix, { ...filtro(b), offset: entero(b.offset, 0, 100000, 0), limite: entero(b.limite, 1, 60, 40) }));
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Usa POST.' });
  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  try {
    switch (b.accion) {
      case 'estado':
        return res.json({
          modo: MODO,
          whatsapp: whatsappListo(),
          requiereClave: false,
          conClave: conClave(req),
          listo: motorListo(),
          motor: MOTOR,
        });

      case 'mensaje': {
        const texto = String(b.texto || '').trim().slice(0, 4000);
        const contacto = String(b.contacto || '').trim();
        if (!texto || !/^web:[\w-]{8,64}$/.test(contacto)) return res.status(400).json({ error: 'Falta el mensaje o el contacto.' });
        const r = await atender({ canal: 'web', contacto, nombre: b.nombre, area: b.area, confiable: conClave(req) }, texto);
        return res.json({ ...r, solicitudes: r.solicitudes.map(propia) });
      }

      case 'reiniciar':
        await reiniciarConversacion(String(b.contacto || ''));
        return res.json({ ok: true });

      case 'resumen':
      case 'explorar':
      case 'exportar':
      case 'ficha':
      case 'sugerir':
        return await explorar(b, res);

      // Con el asistente abierto: mantiene la lectura de SAP y dice si cambió algo (cambio) para volver a pintar.
      case 'vivo': {
        const ix = await datosSap().catch(() => null);
        await anotarUso(ix ? ix.pulso : 0);
        return res.json(ix ? { enVivo: enVivo(ix), leyendo: !enVivo(ix) && despertando(), cambio: ix.cambio, generado: ix.generado ? ix.generado.toISOString() : null, frescura: textoFrescura(ix) } : { sinDatos: true });
      }

      case 'mis_solicitudes': {
        const contacto = String(b.contacto || '');
        if (!/^web:[\w-]{8,64}$/.test(contacto)) return res.status(400).json({ error: 'Falta el contacto.' });
        const filas = await sb(`chatbot_solicitudes?contacto=eq.${enc(contacto)}&select=${COLUMNAS_PROPIAS}&order=id.desc&limit=60`);
        return res.json({ solicitudes: filas.map(propia) });
      }

      // Le contesta al analista, o le agrega un dato, sobre una solicitud suya.
      case 'responder': {
        const contacto = String(b.contacto || ''), texto = String(b.texto || '').trim();
        if (!texto || !/^web:[\w-]{8,64}$/.test(contacto)) return res.status(400).json({ error: 'Falta el mensaje o el contacto.' });
        const r = await escribirAlAnalista({ contacto }, Number(b.id) || 0, texto);
        return r.error ? res.status(409).json({ error: r.error }) : res.json({ solicitud: propia(r.solicitud) });
      }

      // ---- bandeja del analista ----
      case 'bandeja': {
        if (!esAnalista(req)) return res.status(401).json({ error: 'Clave de analista incorrecta.' });
        const filas = await sb('chatbot_solicitudes?select=*&order=id.desc&limit=200');
        return res.json({ solicitudes: filas.map(conHilo), modo: MODO });
      }

      case 'actualizar': {
        if (!esAnalista(req)) return res.status(401).json({ error: 'Clave de analista incorrecta.' });
        const id = Number(b.id);
        const cambios = {};
        if (b.estado) {
          if (!ESTADOS.includes(b.estado)) return res.status(400).json({ error: 'Estado no válido.' });
          cambios.estado = b.estado;
        }
        const respuesta = typeof b.respuesta === 'string' ? b.respuesta.trim() : '';
        if (respuesta || b.estado === 'nueva') {
          const [antes] = await sb(`chatbot_solicitudes?id=eq.${id}&select=detalle,respuesta_analista`);
          Object.assign(cambios, respuesta ? respuestaDelAnalista(antes || {}, respuesta) : reabierta(antes || {}));
        }
        if (b.estado === 'lista') {
          cambios.aprobado_por = String(b.analista || 'analista');
          cambios.aprobado_en = new Date().toISOString();
        }
        const [s] = await sb(`chatbot_solicitudes?id=eq.${id}`, { method: 'PATCH', body: cambios, prefer: 'return=representation' });
        if (!s) return res.status(404).json({ error: 'No existe la solicitud.' });
        if (b.estado === 'lista') await despertarEjecutor().catch(() => {});
        if (cambios.respuesta_analista && s.canal === 'whatsapp') {
          await enviarWhatsApp(s.contacto.replace(/^wa:/, ''), `Documentación Técnica, sobre su solicitud #${s.id}: ${cambios.respuesta_analista}\n\nPara contestarle escriba «responder ${s.id}» y su mensaje.`);
        }
        return res.json({ solicitud: conHilo(s) });
      }

      // Salud del asistente para la bandeja: configuración, datos de SAP, cola y última ejecución. Sin datos personales.
      case 'diagnostico': {
        if (!esAnalista(req)) return res.status(401).json({ error: 'Clave de analista incorrecta.' });
        const desde = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
        const [recientes, ix] = await Promise.all([
          sb(`chatbot_solicitudes?creado=gte.${enc(desde)}&select=id,estado,tipo,creado,ejecucion_inicio,ejecutado_en&order=id.desc&limit=500`),
          datosSap().catch(() => null),
        ]);
        const porEstado = {};
        for (const f of recientes) porEstado[f.estado] = (porEstado[f.estado] || 0) + 1;
        const enCola = recientes.filter((f) => f.estado === 'lista');
        const terminadas = recientes.filter((f) => f.ejecutado_en && f.ejecucion_inicio);
        const ultima = terminadas.sort((a, b) => String(b.ejecutado_en).localeCompare(String(a.ejecutado_en)))[0] || null;
        const seg = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 1000));
        const durac = terminadas.map((f) => seg(f.creado, f.ejecutado_en)).sort((a, b) => a - b);
        return res.json({
          modo: MODO, motor: MOTOR, listo: motorListo(), whatsapp: whatsappListo(),
          ejecutor: { aviso: Boolean(process.env.GITHUB_DISPATCH_TOKEN), repo: repoEjecutor(), resultados: Boolean(process.env.CHATBOT_CLAVE_ANALISTA) },
          datos: ix ? {
            generado: ix.generado ? ix.generado.toISOString() : null,
            horas: ix.generado ? Math.round((Date.now() - ix.generado.getTime()) / 360000) / 10 : null,
            enVivo: enVivo(ix), versiones: ix.versiones.length, masters: ix.porLinaje.size, ordenes: ix.porOrden.size, enFlujo: ix.flujo.size,
          } : null,
          semana: { total: recientes.length, porEstado, medianaSegundos: durac.length ? durac[Math.floor(durac.length / 2)] : null },
          cola: { lista: enCola.length, masAntiguaMin: enCola.length ? Math.round((Date.now() - new Date(enCola.at(-1).creado)) / 60000) : 0 },
          ultima: ultima ? { id: ultima.id, estado: ultima.estado, fin: ultima.ejecutado_en, segundosEnSap: seg(ultima.ejecucion_inicio, ultima.ejecutado_en), segundosTotal: seg(ultima.creado, ultima.ejecutado_en) } : null,
        });
      }

      case 'notificar': {
        if (!esAnalista(req)) return res.status(401).json({ error: 'Clave de analista incorrecta.' });
        const s = b.avance ? await notificarAvance(Number(b.id)) : await notificarResultado(Number(b.id));
        return res.json({ ok: Boolean(s) });
      }

      default:
        return res.status(400).json({ error: 'Acción desconocida.' });
    }
  } catch (e) {
    console.error('chatbot', e);
    return res.status(500).json({ error: 'No se pudo atender: ' + e.message });
  }
}
