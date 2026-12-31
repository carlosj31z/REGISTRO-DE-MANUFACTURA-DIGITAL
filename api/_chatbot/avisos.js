// Avisos hacia afuera: WhatsApp (API oficial de WhatsApp Business, Meta) y el ejecutor en GitHub Actions.
// Todo es opcional: si falta la variable de entorno, el aviso simplemente no se envía.
import { sb, enc } from './supabase.js';

const GRAPH = 'https://graph.facebook.com/v21.0';

export function whatsappListo() {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

export async function enviarWhatsApp(numero, texto) {
  if (!whatsappListo() || !numero) return false;
  const partes = [];
  for (let i = 0; i < texto.length; i += 3800) partes.push(texto.slice(i, i + 3800)); // límite ~4096
  for (const body of partes) {
    const r = await fetch(`${GRAPH}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: numero, type: 'text', text: { body } }),
    });
    if (!r.ok) console.error('WhatsApp', r.status, (await r.text()).slice(0, 300));
  }
  return true;
}

// Repositorio del ejecutor. AUTOMATIZACION-DE-RMD se renombró a RMD-MEJORAS (2026-12-03): con el nombre viejo GitHub
// redirige y el aviso (POST) se pierde, así que se corrige aquí aunque la variable de entorno siga con el nombre viejo.
export function repoEjecutor() {
  return (process.env.GITHUB_EJECUTOR_REPO || 'carlosj31z/RMD-MEJORAS').trim().replace(/\/AUTOMATIZACION-DE-RMD$/i, '/RMD-MEJORAS');
}

/** Despierta al ejecutor (workflow «Atender solicitudes del chatbot» de RMD-MEJORAS). */
export const despertarEjecutor = () => avisarGithub('solicitud-chatbot');

/** Avisa a los workflows de RMD-MEJORAS que atienden ese evento. false si falta el token o GitHub no lo aceptó. */
export async function avisarGithub(evento) {
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) return false;
  const repo = repoEjecutor();
  const r = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ event_type: evento }),
  });
  if (!r.ok) console.error('GitHub dispatch', r.status, (await r.text()).slice(0, 300));
  return r.ok;
}

export function lineaCambio(c) {
  if (c.numero || c.nombre) {
    const paso = c.numero || `«${c.nombre}»`;
    if (c.accion === 'revisar_paso') return `- Paso ${paso} → revisar por qué no se activa`;
    if (c.accion === 'quitar_cc') return `- Paso ${paso} → quitar la casilla Estado CC (lo registra Producción)`;
    if (c.accion === 'configurar_decimal') return `- Paso ${paso} → ${c.decimal} decimales`;
    return `- Paso ${paso} → ${c.sin_predecesor ? 'sin predecesor' : `depende del ${c.predecesor_numero}`}`;
  }
  const paso = [c.paso && `«${c.paso}»`, c.orden_paso && `#${c.orden_paso}`].filter(Boolean).join(' ');
  if (c.accion === 'cambiar_predecesor') {
    const pred = [c.predecesor && `«${c.predecesor}»`, c.predecesor_orden && `#${c.predecesor_orden}`].filter(Boolean).join(' ');
    const destino = c.sin_predecesor ? 'sin predecesor' : `depende de ${pred}${c.predecesor_lista ? ` (${c.predecesor_lista})` : ''}`;
    return `- ${c.lista}: paso ${paso} → ${destino}`;
  }
  if (c.accion === 'configurar_decimal') return `- ${c.lista}: paso ${paso} → ${c.decimal} decimales`;
  return `- ${JSON.stringify(c)}`;
}

export function resumenSolicitud(s) {
  const quien = [s.nombre, s.area].filter(Boolean).join(', ') || s.contacto;
  const lineas = [
    `Solicitud #${s.id} (${s.tipo}${s.prioridad === 'alta' ? ', PRIORIDAD ALTA' : ''}) de ${quien}`,
    s.resumen,
    s.rmd ? `RMD ${s.rmd}` : '',
    [s.material && `Material ${s.material}`, s.producto, s.etapa, s.planta].filter(Boolean).join(' · '),
    s.op_lote ? `Lote: ${s.op_lote}` : '',
    ...(s.cambios || []).map(lineaCambio),
    s.detalle ? `Detalle: ${s.detalle}` : '',
  ];
  return lineas.filter(Boolean).join('\n');
}

/** Al registrar una solicitud: aviso al analista y, si está lista, al ejecutor. */
export async function alRegistrar(s) {
  const tareas = [];
  if (s.estado === 'lista') tareas.push(despertarEjecutor());
  const analista = process.env.CHATBOT_WHATSAPP_ANALISTA;
  // La consulta de estado se responde sola: no se le avisa al analista.
  if (analista && !(s.tipo === 'estado' && s.estado === 'lista')) {
    const pie = s.estado === 'lista'
      ? 'Se aplicará automáticamente en SAP. Te aviso el resultado.'
      : s.automatica
        ? `Responde «aprobar ${s.id}» para que se aplique solo, o «rechazar ${s.id} motivo».`
        : `Responde «responder ${s.id} <texto>» para contestarle, o «resuelta ${s.id}».`;
    tareas.push(enviarWhatsApp(analista, `${resumenSolicitud(s)}\n\n${pie}`));
  }
  await Promise.allSettled(tareas);
}

/** Quien pidió le escribió al analista sobre una solicitud que ya tenía. */
export async function avisarRespuesta(s, texto) {
  const quien = [s.nombre, s.area].filter(Boolean).join(', ') || s.contacto;
  return enviarWhatsApp(process.env.CHATBOT_WHATSAPP_ANALISTA, `Solicitud #${s.id} (${s.resumen}). ${quien} escribió:\n${texto}\n\nResponde «responder ${s.id} <texto>» para contestarle, o «resuelta ${s.id}».`);
}

/** Varias solicitudes registradas juntas: un solo aviso al ejecutor y uno al analista. */
export async function alRegistrarLote(filas, titulo = '') {
  const tareas = [];
  if (filas.some((s) => s.estado === 'lista')) tareas.push(despertarEjecutor());
  const analista = process.env.CHATBOT_WHATSAPP_ANALISTA;
  const avisar = filas.filter((s) => !(s.tipo === 'estado' && s.estado === 'lista'));
  if (analista && avisar.length) {
    const quien = [avisar[0].nombre, avisar[0].area].filter(Boolean).join(', ') || avisar[0].contacto;
    tareas.push(enviarWhatsApp(analista, [
      `${avisar.length} solicitudes de ${quien}${titulo ? `: ${titulo}` : ''}`,
      ...avisar.map((s) => `#${s.id} ${s.resumen}${s.estado === 'lista' ? '' : ' (por revisar)'}`),
    ].join('\n')));
  }
  await Promise.allSettled(tareas);
}

/** El motivo de «revisar» en palabras simples (sin el plan técnico del ejecutor). */
export function motivoSimple(resultado) {
  const r = String(resultado || '');
  if (!r) return '';
  if (/^Error al aplicar/.test(r)) return 'hubo un problema técnico al trabajar en SAP';
  const errores = r.split('\n').filter((l) => l.includes('✗'))
    .map((l) => l.replace(/^.*?✗\s*\d+\.\s*[\w_]+:\s*/, '').replace(/\s*\[[^\]]*\]\s*$/, '').trim()).filter(Boolean);
  if (errores.length) return errores.join('; ');
  const linea = r.split('\n')[0].replace(/^No se pudo aplicar solo:?\s*/, '').trim();
  return linea.length <= 200 ? linea.replace(/\.$/, '') : '';
}

/** Lo que se pidió por su nombre, con el paso que resultó ser. */
const pasosHallados = (s) => (s.cambios || []).filter((c) => c.nombre && c.numero).map((c) => `. «${c.nombre}» es el paso ${c.numero}`).join('');

/** Un dato del pedido no cuadra con el RMD: qué pasó, los pasos entre los que elegir y cómo corregirlo. */
function textoCorregir(s) {
  const motivo = motivoSimple(s.resultado) || 'un dato no cuadra con el RMD en SAP', f = (s.cambios || []).find((c) => c.error);
  const opciones = ((f && f.opciones) || []).map((o) => `\n${o.num} ${o.texto}`).join('');
  const como = f ? `Escriba el número correcto${opciones ? '' : ' del paso, como aparece en el registro,'} y lo hago enseguida.` : `Escriba «corregir ${s.id}» con el lote, el material o la etapa correcta.`;
  return `Su solicitud #${s.id} necesita que confirme un dato: ${motivo}.${opciones}\n${como}`;
}

/** Lo que se le dice a quien pidió cuando el ejecutor termina (también lo muestra el chat web). */
export function textoParaPersona(s) {
  const ok = s.estado === 'ejecutada';
  if (ok && (s.tipo === 'estado' || s.tipo === 'documento')) return `Solicitud #${s.id}. ${s.resultado || s.resumen}`;
  if (ok) return `Listo: su solicitud #${s.id} ya se aplicó en SAP${s.rmd ? ` (RMD ${s.rmd})` : ''} y se actualizó el RMD en línea. ${s.resumen}${pasosHallados(s)}`;
  if (s.estado === 'corregir') return textoCorregir(s);
  if (s.estado === 'resuelta') return `El analista de Documentación Técnica dio por atendida su solicitud #${s.id}. ${s.resumen}`;
  if (s.estado === 'rechazada') return `El analista de Documentación Técnica no pudo atender su solicitud #${s.id}. ${s.resumen}`;
  if (s.estado !== 'revisar') return `Su solicitud #${s.id} necesita que la revise el analista de Documentación Técnica; le escribirá por aquí. ${s.resumen}`;
  const motivo = motivoSimple(s.resultado);
  return `Su solicitud #${s.id} (${s.resumen}) no se pudo completar sola${motivo ? `: ${motivo}` : ''}. ` +
    'La revisará el analista de Documentación Técnica y le escribirá por aquí.';
}

/** Mientras se atiende (lo llama el ejecutor al ubicar el RMD): el avance solo a quien pidió, para que no espere a ciegas. */
export async function notificarAvance(id) {
  const [s] = await sb(`chatbot_solicitudes?id=eq.${enc(id)}&select=*`);
  if (!s || s.estado !== 'ejecutando' || !s.resultado) return s || null;
  if (s.canal === 'whatsapp') await enviarWhatsApp(s.contacto.replace(/^wa:/, ''), `Solicitud #${s.id}. ${s.resultado}`).catch(() => {});
  return s;
}

/** Tras ejecutarse (lo llama el ejecutor): resultado a quien pidió y al analista. */
export async function notificarResultado(id) {
  const [s] = await sb(`chatbot_solicitudes?id=eq.${enc(id)}&select=*`);
  if (!s) return null;
  const aPersona = textoParaPersona(s);
  const tareas = [];
  if (s.canal === 'whatsapp') tareas.push(enviarWhatsApp(s.contacto.replace(/^wa:/, ''), aPersona));
  if (process.env.CHATBOT_WHATSAPP_ANALISTA && s.estado !== 'corregir') { // falta un dato de quien pidió: no es para el analista
    tareas.push(enviarWhatsApp(process.env.CHATBOT_WHATSAPP_ANALISTA, `Solicitud #${s.id}: ${s.estado.toUpperCase()}\n${s.resultado || ''}`));
  }
  await Promise.allSettled(tareas);
  return s;
}
