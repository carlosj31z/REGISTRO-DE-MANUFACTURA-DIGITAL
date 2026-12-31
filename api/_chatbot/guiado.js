// Asistente guiado, sin IA de pago: entiende pedidos escritos con sus palabras y con errores de tipeo (entender.js),
// responde al instante con los datos de SAP que ya tiene Status RMD (datos.js) y resuelve dudas frecuentes (saber.js).
// Las opciones numeradas siguen valiendo (el chat web las muestra como botones). Trata de usted y sin emojis.
// Producción no da el código del RMD: lote (u orden), código o nombre del material, y la etapa; el paso, con su número
// del registro (4.4.11; 4.4.11.1 es un proceso menor).
// Cada conversación se guarda en chatbot_conversaciones.mensajes = { paso, d, ctx } (ctx = último RMD consultado).
import { sb, enc } from './supabase.js';
import { registrarSolicitud, registrarLote, misSolicitudes, conHilo, escribirAlAnalista } from './solicitudes.js';
import { RE_CONTENIDO, RE_FALLA, entender, numerosDe, esProcesoMenor, ETAPAS, etapaDe } from './entender.js';
import { responderPregunta, FAQ } from './saber.js';
import { CAMPOS_GRUPO, conItems, definido, grupoDe, mismo, partirCambios, unirGrupos } from './cambios.js';
import { enviarWhatsApp, motivoSimple } from './avisos.js';
import { plano } from './texto.js';
import * as D from './datos.js';
import * as L from './lote.js';
import { filtroDe, situacionDe } from './filtro.js';

const HUELLA = 'guiado-8';
const VIDA_PASO_MS = 2 * 3600 * 1000; // una conversación a medias se olvida a las 2 h
const VIDA_CTX_MS = 10 * 3600 * 1000; // el último RMD consultado se recuerda un turno (10 h)
const LIMITE_HORA = Math.max(1, Number(process.env.CHATBOT_LIMITE_HORA) || 20);
const LISTA_MAX = 30; // RMD que se listan a la vez
// Opción n = n decimales (1 a 6); la 7 es «sin decimales». Así el número que se escribe coincide con la opción.
const DECIMALES = [1, 2, 3, 4, 5, 6, 0];

const TEMAS = [
  ['Error del portal', 'incidencia', 'normal'],
  ['OP o lote detenido', 'incidencia', 'alta'],
  ['Otro cambio en el RMD', 'cambio', 'normal'],
  ['Consulta', 'consulta', 'normal'],
];
/** El tema de una consulta por sus palabras (número de TEMAS), o null. */
const temaDe = (c = '') => (/\b(detenid\w*|parad\w*|no (puedo|podemos) (iniciar|empezar|avanzar)|urgente)\b/.test(c) ? 2
  : RE_FALLA.test(c) || /\b(error|falla\w*|fallo|no (me |nos )?deja)\b/.test(c) ? 1
    : /\b(agregar|anadir|crear|falta|rango|texto|version nueva|nueva version)\b/.test(c) ? 3 : null);
// Lo que cambia el contenido del RMD va en la plantilla o en un control de cambio, salvo que pida hablar con el analista.
const esContenido = (c = '') => RE_CONTENIDO.test(c) && !/\banalista\b/.test(c);
/** «Tengo una duda: ¿qué es la vigente?»: la pregunta sola. */
const sinPreambulo = (t) => t.replace(/^(?:(?:hola|buen[oa]s?(?: d[ií]as| tardes| noches)?)[\s,.]+)?(?:tengo|tenemos|(?:quiero|quisiera|deseo) hacer(?:le|les)?|les? hago) una (?:duda|consulta|pregunta)\s*[:,.;]\s*(?=\S+\s+\S+\s+\S)/i, '');
/** Un mensaje que solo pide hablar con el analista («consultar al analista sobre el RMD 22…, envase»), sin decir todavía qué. */
const soloPideConsultar = (c = '') => c.replace(/[^a-z0-9ñ ]+/g, ' ').split(/\s+/).filter((w) => /[a-zñ]{3,}/.test(w)
  && !/^(consult\w*|dudas?|preguntas?|preguntar|analistas?|documentacion|tecnica|sobre|rmds?|lote|orden|material|producto|para|con|del|las|los|una|uno|tengo|tenemos|quiero|quisiera|necesito|necesitamos|deseo|hacer|hacerle|hablar|comunicar\w*|llamar|pasar\w*|alguien|persona|ayuda|favor|por|buen[oa]s?|dias|tardes|noches|hola|gracias|que|fabricacion|envase|acondicionado|recubrimiento|inspeccion|planta|ate|lima)$/.test(w)).length < 2;

// Pedidos de solo lectura que el ejecutor atiende en SAP.
const LECTURAS = {
  plantilla: { accion: 'plantilla', tipo: 'documento', titulo: 'Plantilla para Producción' },
  pdf: { accion: 'pdf_master', tipo: 'documento', titulo: 'PDF del master' },
  estado: { accion: 'estado_rmd', tipo: 'estado', titulo: 'Estado del RMD' },
  paso: { accion: 'revisar_paso', tipo: 'estado', titulo: 'Por qué no se activa el paso' },
};

// «Habilitar un paso» puede ser tres cosas distintas.
const QUE = [
  ['cc', 'Que lo registre Producción (hoy le toca a Calidad en Operaciones: se quita la casilla Estado CC)'],
  ['pred', 'Que se pueda registrar antes (cambiar el paso del que depende)'],
  ['sin', 'Que no dependa de ningún paso (quitar el predecesor)'],
];

// [clave, título, detalle]
const OPCIONES_MENU = [
  ['buscar', 'Buscar un producto o RMD', 'su ficha completa, como en SAP'],
  ['plantilla', 'Pedir plantillas para Producción', 'una o varias a la vez'],
  ['pdf', 'Pedir el PDF del master', 'de la versión vigente'],
  ['habilitar', 'Habilitar un paso', 'que lo registre Producción o que se registre antes'],
  ['decimales', 'Cambiar los decimales de un dato', 'por el número del paso o el nombre del dato'],
  ['consulta', 'Consultar al analista', 'un problema del portal o una duda'],
  ['mis', 'Ver mis solicitudes', 'cómo van las que ya pidió'],
  ['faq', 'Preguntas frecuentes', 'vigente, predecesor, decimales y más'],
];
// Las preguntas frecuentes que se listan (las demás se responden si se escriben).
const FAQ_MENU = FAQ.slice(0, 10);

const AYUDA = [
  'Puedo hacer esto; escríbalo con sus palabras o elija una opción del menú:',
  '- Explorar SAP al instante: el nombre de un producto («paracetamol envase»), un material, un lote, un código de RMD o un control de cambio («26-503-CC»). Le muestro sus RMD Autorizados, Ingresados y Suspendidos con su vigente, la versión en curso y su flujo, los controles de cambio, las órdenes próximas y su historial.',
  '- Listados: «autorizados esta semana», «suspendidos de envase en ATE», «qué falta autorizar», «qué devolvió Producción», «qué tiene pendiente» y el nombre del jefe o gerente.',
  '- Plantillas: «plantilla del lote L2611A, envase», una lista pegada con materiales y etapas, o «plantilla de <producto> en todas sus presentaciones en ENV y ACO».',
  '- PDF del master: «PDF del material 6000003412, envase».',
  '- Habilitar un paso: «habilitar para Producción el 4.4.11 y 4.4.11.1 del lote 2100886, fabricación» o «que el 4.4.20 se registre desde el 4.4.15, orden 2100032380».',
  '- Un paso que no se activa: «no se activa el 4.4.18 del lote 2100886, fabricación». Reviso cómo está configurado en SAP y le digo la causa.',
  '- Decimales: «el 4.5.3 con 2 decimales, material 6000003412, envase» o por el nombre del dato: «el peso promedio con 1 decimal».',
  '- Órdenes que vienen: «próximas órdenes de envase».',
  '- Sus solicitudes: «mis solicitudes», «cancelar 12», «repetir 12», «corregir 12».',
  '- Dudas: «¿qué pasos no llevan predecesor?», «¿qué es la vigente?».',
  'Si es sobre el mismo RMD de antes, no hace falta repetir el lote.',
  '',
  '0. Volver al menú',
].join('\n');

// ---------------------------------------------------------------- textos y utilidades

function saludoHora() {
  const h = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Lima', hour: 'numeric', hour12: false })) % 24;
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
}

function inicioMenu(quien, entrada) {
  const nombre = quien && quien.nombre ? `, ${String(quien.nombre).split(/\s+/)[0]}` : '';
  if (entrada === 'saludo') return `${saludoHora()}${nombre}. Le saluda el asistente de Documentación Técnica para los RMD. ¿En qué le puedo ayudar?`;
  return entrada === 'otra' ? '¿Le puedo ayudar en algo más?' : '¿En qué le puedo ayudar?';
}
function menu(quien, entrada = 'saludo') {
  return [inicioMenu(quien, entrada), ...OPCIONES_MENU.map((o, i) => `${i + 1}. ${o[1]} (${o[2]})`), '',
    'También puede escribirme lo que necesita: el nombre de un producto, «habilitar para Producción el 4.4.11 del lote 2100886, fabricación» o pegar una lista de materiales para pedir sus plantillas.'].join('\n');
}

const lista = (titulo, opciones, cero = 'Volver al menú') => [titulo, ...opciones.map((o, i) => `${i + 1}. ${o}`), `0. ${cero}`].join('\n');
const elegir = (texto, n) => { const k = Number(String(texto).trim()); return /^\d{1,2}$/.test(String(texto).trim()) && k >= 1 && k <= n ? k : null; };
const unir = (ns) => (ns.length <= 1 ? ns.join('') : `${ns.slice(0, -1).join(', ')} y ${ns.at(-1)}`);
const partes = (n) => n.split('.').map(Number);
// a antes que b en el registro (solo se comparan pasos de la misma lista: mismos dos primeros números)
const anterior = (a, b) => { const x = partes(a), y = partes(b); return x[0] === y[0] && x[1] === y[1] ? x[2] < y[2] : true; };
const LOTE = /^[A-Za-z0-9-]{3,15}$/;
const MATERIAL = /^[A-Za-z0-9-]{4,18}$/;
const RE_ESCRIBIR = /^(?:responder|respuesta|contestar|escribir)(?: al analista)?(?:,? (?:a|de|sobre|en))?(?: la)?(?: solicitud)?\s*#?\s*(\d{1,7})(?![\d.])[\s:,.-]*([\s\S]*)$/i;
const RE_MISMO = /\b(el|la|del|de la) mism[oa]\b|\bmism[oa] (lote|rmd|material|producto|orden)\b|\bes[ea] (lote|rmd|material|producto|orden)\b|\bde antes\b|\b(el|la) anterior\b/;
// Un listado que se pide completo, aunque se esté viendo otra lista.
const RE_GENERAL = /\bque (?:rmds?|falta|hay|se|tiene|esta|estan|devolvi\w*)\b|\bcuant[oa]s (?:rmds?|hay)\b|\b(?:lista|listado|todos los|todas las)\b|\brmds? (?:suspendid|autorizad|ingresad|devuelt|en |por )/;
const RE_EN_SAP = /\b(confirm\w*|verific\w*|consult\w*|revis\w*) (\w+ ){0,3}en sap\b|\b(directo|directamente) en sap\b|\ben sap ahora\b/;
const EN_LA_PAGINA = 'El Excel se descarga desde la página del asistente (status-rmd.vercel.app/asistente).';
const RE_EXCEL = /\b(?:excel|xlsx?|hoja de calculo|exporta\w*)\b/;
const RE_TAMBIEN = /\b(tambien|ademas|agrega\w*|anade\w*|suma\w*|y el|y los|otro mas)\b/;

const datos = () => D.datosSap().catch(() => null);
const tieneUbicacion = (d) => Boolean(d.op || d.material || d.rmd);
const claveUbic = (d) => [d.op || '', d.material || '', d.rmd || '', d.etapa || ''].join('|');

function hace(iso) {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  const min = Math.round(ms / 60000);
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `hace ${h} h` : `el ${D.fmtFecha(new Date(iso))}`;
}

/** Lo esencial de un master para mostrarlo y registrarlo. */
function infoFamilia(r) {
  if (!r) return null;
  return {
    linaje: r.linaje, rmd: r.rmd, desc: r.desc, etapa: r.etapa, planta: r.planta, material: r.material,
    vigente: r.vigente ? r.vigente.version : null, ingresada: r.ingresada ? r.ingresada.version : null,
    suspendida: r.suspendida ? r.suspendida.version : null, ultima: r.ultima ? r.ultima.version : null,
    ultimaEstado: r.ultima ? r.ultima.estado : '', etiqueta: r.chip ? r.chip.etiqueta : '', tono: r.chip ? r.chip.tono : '',
  };
}

const nombreRmd = (f) => `RMD ${f.rmd}${f.desc ? ` - ${f.desc}` : ''}`;
/** Dónde está el RMD, en una línea («RMD 2202609013 - X, lote 2100886, FABRICACION»). */
function donde(d) {
  const etapa = d.etapa ? `, ${d.etapa}` : '';
  if (d.fam) return `${nombreRmd(d.fam)}${d.op ? `, lote ${d.op}` : ''}${etapa}`;
  return d.op ? `lote ${d.op}${etapa}` : d.material ? `material ${d.material}${etapa}` : d.rmd ? `RMD ${d.rmd}${etapa}` : 'sin RMD indicado';
}
const Donde = (d) => donde(d).replace(/^./, (c) => c.toUpperCase());

function ctxDe(d) {
  if (!tieneUbicacion(d) || !d.etapa) return null;
  return { ...(d.lectura === 'paso' ? { pasos: d.nums || [] } : {}), op: d.op || '', material: d.material || '', rmd: d.rmd || '', etapa: d.etapa, fam: d.fam || null, opInfo: d.opInfo || null, resuelto: d.resuelto || '', t: Date.now() };
}
const ubicDeCtx = (c) => (c ? {
  op: c.op || '', material: c.material || undefined, rmd: c.rmd || '', etapa: c.etapa || '', fam: c.fam || null, opInfo: c.opInfo || undefined, resuelto: c.resuelto || undefined,
} : {});

// ---------------------------------------------------------------- cambios: grupos y resumen

const grupoActual = (d) => Object.fromEntries(CAMPOS_GRUPO.map((k) => [k, d[k]]));
const porNombre = (g) => !(g.nums && g.nums.length) && Boolean(g.nombres && g.nombres.length);
const tieneItems = (g) => Boolean(g.nums && g.nums.length) || porNombre(g);
const gruposDe = (d) => [...(d.grupos || []), ...(tieneItems(d) ? [grupoActual(d)] : [])];
const sinGrupo = (d) => { const o = { ...d }; for (const c of CAMPOS_GRUPO) delete o[c]; return o; };
/** Varios cambios en el mismo pedido: el primero queda como actual y los demás por ver (avanzar pregunta lo que falte de cada uno). */
function conGrupos(d, nuevos) {
  const [g, ...porVer] = unirGrupos([...gruposDe(d), ...nuevos]);
  return { ...sinGrupo(d), grupos: [], ...g, porVer };
}

function lineaGrupo(g) {
  const it = porNombre(g) ? g.nombres.map((n) => `«${n}»`) : g.nums;
  const pl = it.length > 1, ns = unir(it);
  const quien = `${porNombre(g) && g.accion === 'configurar_decimal' ? (pl ? 'Datos' : 'Dato') : pl ? 'Pasos' : 'Paso'} ${ns}`;
  if (g.accion === 'configurar_decimal') return `${quien}: ${g.decimal ? `${g.decimal} ${g.decimal === 1 ? 'decimal' : 'decimales'}` : 'sin decimales'}`;
  if (g.que === 'cc') return `${quien}: que ${pl ? 'los' : 'lo'} registre Producción (se quita la casilla Estado CC)`;
  if (g.que === 'sin') return `${quien}: sin predecesor`;
  return `${quien}: que se ${pl ? 'puedan' : 'pueda'} registrar desde el paso ${g.predNum}`;
}

function tituloGrupo(g) {
  const ns = porNombre(g) ? g.nombres.join(', ') : g.nums.join(', ');
  if (g.accion === 'configurar_decimal') return `Decimales ${ns}: ${g.decimal}`;
  if (g.que === 'cc') return `Habilitar para Producción ${ns}`;
  if (g.que === 'sin') return `Quitar predecesor ${ns}`;
  return `Habilitar ${ns} desde ${g.predNum}`;
}

function cambiosDe(g) {
  return (porNombre(g) ? g.nombres.map((nombre) => ({ nombre })) : g.nums.map((numero) => ({ numero }))).map((paso) => {
    if (g.accion === 'configurar_decimal') return { accion: 'configurar_decimal', ...paso, decimal: g.decimal };
    if (g.que === 'cc') return { accion: 'quitar_cc', ...paso };
    if (g.que === 'sin') return { accion: 'cambiar_predecesor', ...paso, sin_predecesor: true };
    return { accion: 'cambiar_predecesor', ...paso, predecesor_numero: g.predNum };
  });
}

/** Al revés: los cambios guardados de una solicitud, otra vez como grupos para confirmarlos. */
const grupoDeCambio = (c) => ({
  ...(c.numero ? { nums: [c.numero] } : { nombres: [c.nombre] }),
  ...(c.accion === 'configurar_decimal' ? { accion: c.accion, decimal: c.decimal }
    : { accion: 'habilitar', que: c.accion === 'quitar_cc' ? 'cc' : c.sin_predecesor ? 'sin' : 'pred', predNum: c.predecesor_numero || '' }),
});

function resumen(d) {
  const gs = gruposDe(d);
  const unid = gs.filter((g) => g.unidad).map((g) => `- Unidad de medida (${g.unidad}): esa no se cambia por aquí; márquela en la plantilla`);
  const enVersion = d.fam && !d.op ? (d.fam.vigente ? ` (vigente v${d.fam.vigente})` : d.fam.ultima ? ` (v${d.fam.ultima}, sin versión Autorizada)` : '') : '';
  return [`${Donde(d)}${enVersion}`, ...gs.map((g) => `- ${lineaGrupo(g)}`), ...unid].join('\n');
}

/** El mismo resumen como tarjeta, para la página: el RMD, la orden y una fila por cambio. */
function tarjetaResumen(d) {
  const f = d.fam, o = d.opInfo, mayus = (t) => t.replace(/^./, (c) => c.toUpperCase());
  const filas = [];
  if (d.op) filas.push(['Lote', [o && o.lote ? o.lote : d.op, o && o.orden && o.orden !== o.lote && `orden ${o.orden}`, o && o.inicio && `inicia el ${D.fmtFecha(new Date(o.inicio))}`].filter(Boolean).join(', ')]);
  else if (f) filas.push(['Versión', f.vigente ? `v${f.vigente}, vigente` : `v${f.ultima}, sin versión Autorizada`]);
  for (const g of gruposDe(d)) {
    const [quien, ...que] = lineaGrupo(g).split(': ');
    filas.push([quien, mayus(que.join(': '))]);
    if (g.unidad) filas.push(['Unidad', `${g.unidad}: se marca en la plantilla, no por aquí`]);
  }
  return {
    tipo: 'tarjeta', titulo: f ? nombreRmd(f) : mayus(d.op ? `lote ${d.op}` : d.material ? `material ${d.material}` : `RMD ${d.rmd}`),
    subtitulo: [d.etapa, f && f.planta && `Planta ${f.planta}`].filter(Boolean).join(' · '), filas,
    etiqueta: 'Por confirmar', tono: 'curso', rmd: f ? f.rmd : d.rmd || '', linaje: f ? f.linaje : '',
  };
}
/** En la página, lo que ya dice la tarjeta no se repite en el texto. */
const sinRepetir = (notas) => String(notas || '').split('\n').filter((l) => l.trim() && !/^(Con gusto |Ubiqué la )/.test(l)).join('\n');

// ---------------------------------------------------------------- conversación guardada

async function cargar(contacto) {
  const [c] = await sb(`chatbot_conversaciones?contacto=eq.${enc(contacto)}&select=*`);
  if (!c || c.huella !== HUELLA) return { paso: 'menu', d: {}, ctx: null, aparte: 0 };
  const m = c.mensajes && typeof c.mensajes === 'object' && !Array.isArray(c.mensajes) ? c.mensajes : {};
  const ctx = m.ctx && Date.now() - Number(m.ctx.t || 0) < VIDA_CTX_MS ? m.ctx : null;
  const aparte = m.aparte || 0;
  if (!m.paso || Date.now() - new Date(c.actualizado).getTime() > VIDA_PASO_MS) return { paso: 'menu', d: {}, ctx, aparte };
  return { paso: m.paso, d: m.d || {}, ctx, aparte };
}

async function guardar(contacto, estado) {
  await sb('chatbot_conversaciones', {
    method: 'POST',
    body: { contacto, huella: HUELLA, mensajes: estado, actualizado: new Date().toISOString() },
    prefer: 'resolution=merge-duplicates',
  });
}

export async function reiniciarConversacion(contacto) {
  await sb(`chatbot_conversaciones?contacto=eq.${enc(contacto)}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------- solicitudes

const ETIQUETA_ESTADO = {
  corregir: 'falta un dato suyo', nueva: 'la revisa el analista', lista: 'en cola para SAP', ejecutando: 'atendiéndose en SAP', ejecutada: 'lista',
  revisar: 'la revisa el analista', rechazada: 'rechazada', resuelta: 'resuelta', cancelada: 'cancelada',
};
const etiquetaEstado = (s) => (s.estado === 'ejecutada' ? (s.tipo === 'documento' ? 'lista' : s.tipo === 'estado' ? 'respondida' : 'aplicada')
  : ETIQUETA_ESTADO[s.estado] || s.estado);

async function textoMisSolicitudes(contacto) {
  const filas = await misSolicitudes(contacto, 6);
  if (!filas.length) return 'Por ahora no tiene solicitudes registradas.';
  const lineas = filas.map((s) => {
    const cuando = s.estado === 'ejecutando' && s.ejecucion_inicio ? `desde ${hace(s.ejecucion_inicio).replace(/^hace /, 'hace ')}` : hace(s.creado);
    let l = `#${s.id} · ${s.resumen} · ${etiquetaEstado(s)}${cuando ? ` (${cuando})` : ''}`;
    if (s.respuesta_analista) l += `\n   Analista: ${s.respuesta_analista}`;
    return l;
  });
  const cancelables = filas.filter((s) => ['nueva', 'lista', 'corregir'].includes(s.estado)).map((s) => s.id);
  const repetibles = filas.filter((s) => ['documento', 'estado'].includes(s.tipo) && ['ejecutada', 'revisar', 'resuelta', 'cancelada', 'rechazada'].includes(s.estado)).map((s) => s.id);
  const pie = [];
  if (cancelables.length) pie.push(`Para cancelar una que aún no empieza, escriba «cancelar ${cancelables[0]}».`);
  const falta = filas.find((s) => s.estado === 'corregir');
  if (falta) pie.unshift(`Para dar el dato que falta, escriba «corregir ${falta.id}».`);
  const contestada = filas.find((s) => s.respuesta_analista);
  if (contestada) pie.push(`Para contestarle al analista, escriba «responder ${contestada.id}» y su mensaje.`);
  if (repetibles.length) pie.push(`Para pedir de nuevo un documento o estado (por ejemplo si venció el enlace), escriba «repetir ${repetibles[0]}».`);
  return ['Sus últimas solicitudes:', ...lineas, ...(pie.length ? ['', ...pie] : [])].join('\n');
}

async function excedeLimite(quien, varias = 0) {
  const desde = new Date(Date.now() - 3600 * 1000).toISOString();
  const filas = await sb(`chatbot_solicitudes?contacto=eq.${enc(quien.contacto)}&creado=gte.${enc(desde)}&select=id,creado`) || [];
  // Las que se piden juntas (una lista de plantillas) se guardan a la vez y cuentan como un pedido.
  const pedidos = new Set(filas.map((f) => f.creado)).size;
  return pedidos >= LIMITE_HORA || filas.length + varias > LIMITE_HORA + 4 * L.LOTE_MAX;
}
const AVISO_LIMITE = `Registró muchas solicitudes en la última hora (máximo ${LIMITE_HORA}). Espere unos minutos, por favor; si es urgente, escriba al analista de Documentación Técnica.`;

function ubicacionInput(d) {
  const u = { op_lote: d.op || undefined, etapa: d.etapa || undefined, material: d.material || undefined, rmd: d.rmd || undefined };
  // Sin lote ni material (se dio el código del RMD o se eligió por el nombre): el material del RMD, para ubicarlo en SAP.
  if (!d.op && !d.material && d.fam && d.fam.material) u.material = d.fam.material;
  const desc = (d.fam && d.fam.desc) || (d.opInfo && d.opInfo.desc);
  if (desc) u.producto = desc.slice(0, 200);
  if (d.fam && d.fam.planta) u.planta = d.fam.planta;
  return u;
}

const lineaPasos = (d) => `${itemsDe(d).length > 1 ? 'Pasos' : 'Paso'} ${unir(itemsDe(d))}`;
const inputLectura = (d) => {
  const T = LECTURAS[d.lectura];
  if (d.lectura === 'paso') {
    const cambios = [...(d.nums || []).map((numero) => ({ accion: T.accion, numero })), ...(d.nombres || []).map((nombre) => ({ accion: T.accion, nombre }))];
    return { tipo: T.tipo, prioridad: d.op ? 'alta' : 'normal', resumen: `Revisar por qué no se activa ${unir(itemsDe(d))} - ${donde(d)}`, ...ubicacionInput(d), detalle: `${Donde(d)}\n- ${lineaPasos(d)}: por qué no se activa`, cambios };
  }
  return { tipo: T.tipo, prioridad: 'normal', resumen: `${T.titulo} - ${donde(d)}`, ...ubicacionInput(d), detalle: `${T.titulo} del ${donde(d)}.`, cambios: [{ accion: T.accion }] };
};

const recorte = (v, max) => { const s = String(v || '').replace(/\s+/g, ' ').trim(); return s.length > max ? `${s.slice(0, max - 1).trim()}…` : s; };

async function registrar(quien, d) {
  if (await excedeLimite(quien)) {
    return { solicitud: null, texto: `${AVISO_LIMITE}\n\n0. Volver al menú` };
  }
  const u = ubicacionInput(d);
  let input;
  if (d.flujo === 'lectura') {
    input = inputLectura(d);
  } else if (d.flujo === 'consulta') {
    const [tema, tipo, prioridad] = TEMAS[(d.tema || 4) - 1], titulo = d.titulo || tema;
    input = {
      tipo, prioridad: d.op ? 'alta' : prioridad,
      resumen: tieneUbicacion(d) ? `${titulo} - ${donde(d)}` : `${titulo}: ${recorte(d.descripcion, 80)}`,
      ...u, detalle: d.descripcion, cambios: [],
    };
  } else {
    const gs = gruposDe(d);
    input = {
      tipo: 'cambio', prioridad: d.op ? 'alta' : 'normal', resumen: gs.map(tituloGrupo).join(' · '),
      ...u, detalle: resumen(d), cambios: gs.flatMap(cambiosDe),
    };
  }
  const conv = `Bot guiado: ${JSON.stringify({ ...d, opcFam: undefined, opcProd: undefined, l: undefined, lp: undefined })}`;
  const { solicitud } = await registrarSolicitud(input, quien, conv);
  // La que se corrigió queda cerrada: sigue en la nueva.
  if (d.deSol) {
    await sb(`chatbot_solicitudes?id=eq.${enc(d.deSol)}&contacto=eq.${enc(quien.contacto)}&estado=eq.corregir`, { method: 'PATCH', body: { estado: 'cancelada', resultado: `Corregida: sigue como #${solicitud.id}.` } });
  }
  const rmdTxt = d.fam ? ` para el ${nombreRmd(d.fam)}` : '';
  let sigue, corto; // corto: para la página, donde la tarjeta de seguimiento ya muestra el RMD, el estado y el tiempo
  if (d.flujo === 'lectura' && solicitud.estado === 'lista') {
    corto = d.lectura === 'paso' ? 'Reviso en SAP cómo está configurado y le digo aquí la causa.' : d.lectura === 'estado' ? 'Lo consulto en SAP y le respondo por aquí.'
      : d.fam ? `${d.lectura === 'plantilla' ? 'La' : 'Lo'} preparo desde SAP y le dejo aquí el enlace.` : 'Primero ubico el RMD en SAP y le confirmo cuál es; luego le dejo aquí el enlace.';
    sigue = d.lectura === 'paso' ? 'Reviso en SAP cómo está configurado y le digo por aquí la causa y qué se puede hacer; suele tomar entre 2 y 3 minutos.' : d.lectura === 'estado'
      ? 'Lo consulto en SAP y le respondo por aquí; suele tomar entre 2 y 3 minutos.'
      : `${d.lectura === 'plantilla' ? 'La' : 'Lo'} preparo desde SAP${d.fam ? ' y' : '. Primero ubico el RMD y le confirmo por aquí cuál es (descripción y versión); luego'} le envío el enlace de descarga. Suele tomar entre 2 y 4 minutos.`;
  } else if (d.flujo === 'lectura') {
    sigue = 'Documentación Técnica lo revisará y se lo enviará por aquí.';
    corto = `Registrado. ${sigue}`;
  } else if (solicitud.estado === 'lista') {
    corto = d.fam ? 'Registrado. Lo aplico en SAP y le aviso aquí el resultado.' : 'Registrado. Primero ubico el RMD en SAP y le confirmo cuál es; luego lo aplico y le aviso.';
    sigue = `Se aplicará en SAP (guardar y «Actualizar RMD en Línea»). ${d.fam ? 'Le aviso' : 'Primero ubico el RMD y le confirmo por aquí cuál es; luego le aviso'} el resultado. Suele tomar entre 3 y 5 minutos.`;
  } else if (solicitud.automatica) {
    sigue = 'El analista la aprobará y se aplicará sola en SAP. Le aviso por aquí.';
    corto = 'Registrado. El analista lo aprobará y luego se aplica solo en SAP. Le aviso por aquí.';
  } else {
    sigue = 'El analista de Documentación Técnica la revisará y le responderá por aquí.';
    corto = 'Registrado. El analista de Documentación Técnica lo revisará y le responderá por aquí.';
  }
  return { solicitud, corto, texto: `Gracias. Registré su solicitud #${solicitud.id}${rmdTxt}. ${sigue}\n\n0. Volver al menú` };
}

async function cancelarSolicitud(quien, id) {
  const [s] = await sb(`chatbot_solicitudes?id=eq.${enc(id)}&contacto=eq.${enc(quien.contacto)}&select=id,estado,resumen`);
  if (!s) return `No encuentro la solicitud #${id} entre las suyas.`;
  if (s.estado === 'cancelada') return `La solicitud #${id} ya estaba cancelada.`;
  if (s.estado === 'ejecutando') return `La solicitud #${id} ya se está atendiendo en SAP y no se puede detener. Le aviso apenas termine.`;
  if (!['nueva', 'lista', 'corregir'].includes(s.estado)) return `La solicitud #${id} ya terminó (${etiquetaEstado(s)}); no hay nada que cancelar.`;
  const filas = await sb(`chatbot_solicitudes?id=eq.${enc(id)}&contacto=eq.${enc(quien.contacto)}&estado=in.(nueva,lista,corregir)`, {
    method: 'PATCH', body: { estado: 'cancelada', resultado: 'Cancelada por quien la pidió.' }, prefer: 'return=representation',
  });
  if (!filas || !filas.length) return `La solicitud #${id} acaba de empezar a atenderse en SAP y ya no se puede cancelar. Le aviso apenas termine.`;
  if (s.estado === 'nueva' && process.env.CHATBOT_WHATSAPP_ANALISTA) {
    await enviarWhatsApp(process.env.CHATBOT_WHATSAPP_ANALISTA, `Solicitud #${id} cancelada por quien la pidió: ${s.resumen}`).catch(() => {});
  }
  return `Listo, cancelé la solicitud #${id} (${s.resumen}).`;
}

async function repetirSolicitud(quien, id) {
  const [s] = await sb(`chatbot_solicitudes?id=eq.${enc(id)}&contacto=eq.${enc(quien.contacto)}&select=*`);
  if (!s) return { texto: `No encuentro la solicitud #${id} entre las suyas.` };
  if (!['documento', 'estado'].includes(s.tipo)) {
    return { texto: `La solicitud #${id} es un cambio o una consulta: para repetirla, pídala de nuevo indicando el paso (así revisamos que siga siendo necesaria).` };
  }
  if (['nueva', 'lista', 'ejecutando'].includes(s.estado)) return { texto: `La solicitud #${id} todavía está en curso (${etiquetaEstado(s)}). Le aviso apenas termine.` };
  if (await excedeLimite(quien)) return { texto: AVISO_LIMITE };
  const input = {
    tipo: s.tipo, prioridad: s.prioridad, resumen: s.resumen, rmd: s.rmd, material: s.material, producto: s.producto, etapa: s.etapa,
    planta: s.planta, op_lote: s.op_lote, detalle: `Repite la solicitud #${id}. ${conHilo(s).detalle}`.trim(), cambios: s.cambios,
  };
  const { solicitud } = await registrarSolicitud(input, quien, `Repite #${id}`);
  const sigue = s.tipo === 'estado' ? 'Le respondo por aquí en 2 a 3 minutos.' : 'Le envío el enlace nuevo por aquí en 2 a 4 minutos.';
  return { texto: `Listo, la pedí de nuevo como solicitud #${solicitud.id} (${s.resumen}). ${sigue}`, solicitud };
}

// ---------------------------------------------------------------- datos de SAP (Status RMD)

/** Solo los RMD que se muestran, sin los másters de reacondicionado (agrupan muchos productos) si hay otros. */
const depurar = (fams) => D.sinRea(fams.filter((x) => x && x.visible && x.rmd));
const sinPunto = (t) => String(t || '').replace(/^Datos de SAP /, '').replace(/\.$/, '');

/**
 * Con los datos de SAP: completa la etapa cuando no hay duda, ubica el RMD (su descripción y versión) y prepara las
 * opciones cuando hay varias. Solo lectura. Sin datos, no cambia nada: el ejecutor lo ubica en SAP.
 */
async function resolver(o) {
  const notas = [];
  if (!tieneUbicacion(o) || o.resuelto === claveUbic(o)) return { d: o, notas };
  const ix = await datos();
  if (!ix) return { d: o, notas };
  const d = { ...o };
  delete d.fam; delete d.opcFam; delete d.opcEtapas; delete d.oculto; delete d.ocultoDesc;
  const fijarFam = (r, { conRmd = true } = {}) => {
    d.fam = infoFamilia(r);
    if (conRmd && r.rmd) d.rmd = r.rmd;
    if (!d.etapa) d.etapa = r.etapa;
  };
  if (o.rmd && !o.op && !o.material) {
    const u = D.ubicar(ix, { rmd: o.rmd }), fams = depurar(u.familias);
    if (!fams.length) {
      notas.push(u.ocultas.length ? L.motivoOculto(u.ocultas[0]) : `No encuentro el RMD ${o.rmd} en los datos de SAP (${sinPunto(D.textoFrescura(ix))}).`);
      d.oculto = true;
      d.ocultoDesc = u.ocultas.length ? u.ocultas[0].desc : '';
      d.rmd = '';
    } else if (fams.length === 1) {
      if (d.etapa && d.etapa !== fams[0].etapa) notas.push(`El RMD ${o.rmd} es de ${fams[0].etapa}; sigo con esa etapa.`);
      d.etapa = fams[0].etapa;
      fijarFam(fams[0]);
    } else {
      d.opcFam = fams.slice(0, 12).map(infoFamilia);
    }
  } else if (o.op) {
    // Un lote puede tener una orden por etapa: se usa la orden de la etapa indicada (o la única que haya).
    const cands = D.opsDe(ix, o.op).map((op) => {
      const fams = op.rmd ? depurar(D.ubicar(ix, { rmd: op.rmd }).familias) : [];
      const fam = fams.length === 1 ? fams[0] : null;
      return { op, fam, etapas: fam ? [fam.etapa] : D.etapasDeMaterial(ix, op.material) };
    });
    const elegidos = d.etapa ? cands.filter((c) => c.etapas.includes(d.etapa)) : cands;
    if (elegidos.length === 1) {
      const { op, fam, etapas } = elegidos[0];
      d.opInfo = { orden: op.orden, lote: op.lote, material: op.material, desc: op.desc, inicio: op.inicio ? op.inicio.toISOString() : '' };
      notas.push(`Ubiqué la ${D.textoOp(op)}.`);
      if (fam) fijarFam(fam, { conRmd: false });
      else {
        if (!d.etapa && etapas.length === 1) [d.etapa] = etapas;
        else if (!d.etapa && etapas.length > 1) d.opcEtapas = etapas;
        if (d.etapa) {
          const fams = depurar(D.ubicar(ix, { material: op.material, etapa: d.etapa }).familias);
          if (fams.length === 1) fijarFam(fams[0], { conRmd: false });
        }
      }
    } else if (!d.etapa && cands.length > 1) {
      const etapas = new Set(cands.flatMap((c) => c.etapas));
      if (etapas.size > 1) d.opcEtapas = D.ETAPAS.filter((e) => etapas.has(e));
    } else if (cands.length && !elegidos.length) {
      // El lote está, pero no con una orden de esa etapa: se dice cuál es y el ejecutor lo busca en «Ver OP».
      const { op, etapas } = cands[0];
      d.opInfo = { lote: op.lote, desc: op.desc };
      notas.push(`El lote ${op.lote || o.op} es de ${op.desc}${etapas.length ? ` y su orden es de ${etapas.join(' o ')}` : ''}. No veo una de ${d.etapa}${d.flujo === 'consulta' ? '' : ': la busco directamente en SAP'}.`);
    }
  } else if (o.material) {
    const etapas = D.etapasDeMaterial(ix, o.material);
    const descs = new Set(depurar(D.ubicar(ix, { material: o.material }).familias).map((f) => f.desc));
    const desc = descs.size === 1 ? [...descs][0] : '';
    const ocultas = etapas.length ? [] : D.ubicar(ix, { material: o.material }).ocultas;
    if (ocultas.length) {
      notas.push(L.motivoOculto(ocultas[0]));
      d.oculto = true;
      d.ocultoDesc = ocultas[0].desc;
      d.material = '';
    } else if (!etapas.length) {
      if (o.sinDatos !== o.material) notas.push(`No encuentro el material ${o.material} en los datos de SAP (${sinPunto(D.textoFrescura(ix))}); lo busco directamente en SAP.`);
      d.sinDatos = o.material;
    } else if (d.etapa && !etapas.includes(d.etapa)) {
      notas.push(`El material ${o.material}${desc ? ` (${desc})` : ''} no tiene RMD de ${d.etapa}; tiene de: ${etapas.join(', ')}.`);
      d.etapa = '';
      if (etapas.length === 1) [d.etapa] = etapas; else d.opcEtapas = etapas;
    } else if (!d.etapa) {
      if (etapas.length === 1) { [d.etapa] = etapas; notas.push(`El material ${o.material}${desc ? ` (${desc})` : ''} solo tiene RMD de ${d.etapa}.`); }
      else d.opcEtapas = etapas;
    }
    if (d.etapa && etapas.length) {
      const fams = depurar(D.ubicar(ix, { material: o.material, etapa: d.etapa }).familias);
      if (fams.length === 1) fijarFam(fams[0]);
      else if (fams.length > 1 && !(o.rmd && fams.some((f) => f.rmd === o.rmd))) d.opcFam = fams.slice(0, 12).map(infoFamilia);
      else if (fams.length > 1) fijarFam(fams.find((f) => f.rmd === o.rmd));
    }
  }
  d.resuelto = claveUbic(d);
  return { d, notas };
}

/** Estado al instante con los datos de SAP: una tarjeta por RMD. null si no hay datos para responder. */
async function estadoAlInstante(o, { enfoque = '' } = {}) {
  const ix = await datos();
  if (!ix) return null;
  let fams = [];
  if (o.fam && o.fam.linaje) fams = [D.resumenFamilia(ix, o.fam.linaje)];
  else if (o.rmd) fams = D.ubicar(ix, { rmd: o.rmd }).familias;
  else if (o.op) fams = D.ubicar(ix, { op: o.op, etapa: o.etapa }).familias;
  else if (o.material) fams = D.ubicar(ix, { material: o.material, etapa: o.etapa }).familias;
  fams = depurar(fams);
  if (!fams.length) return null;
  fams.sort((a, b) => D.ETAPAS.indexOf(a.etapa) - D.ETAPAS.indexOf(b.etapa));
  const tarjetas = fams.slice(0, 3).map((f) => {
    const t = D.textoEstado(f);
    if (enfoque === 'flujo' && !f.ingresada) t.tarjeta.filas.push(['Flujo', 'no tiene una versión en el flujo de aprobación']);
    return t;
  });
  const intro = o.opInfo ? `Lote ${o.opInfo.lote || o.op}: orden ${o.opInfo.orden}${o.opInfo.inicio ? `, inicia el ${D.fmtFecha(new Date(o.opInfo.inicio))}` : ''}.` : '';
  return { ix, fams, tarjetas, intro, frescura: D.textoFrescura(ix) };
}

/** Todo lo que hay de un producto por su nombre; si en las etapas pedidas no hay nada, lo que tenga en las demás. */
async function buscarPorNombre(texto, etapas = [], planta = '') {
  const ix = await datos();
  if (!ix) return null;
  const limpiar = (r) => {
    const todos = depurar(r.familias), f = planta ? todos.filter((y) => y.planta === planta) : todos;
    const sinPlanta = Boolean(planta && todos.length && !f.length), fams = sinPlanta ? todos : f;
    return { ...r, familias: fams, sinPlanta: sinPlanta ? planta : '', total: fams.length === r.familias.length ? r.total : fams.length };
  };
  const filtrado = etapas.length ? limpiar(D.explorar(ix, texto, { etapas, limite: 200 })) : null;
  if (filtrado && filtrado.total) return { ix, ...filtrado };
  const todo = limpiar(D.explorar(ix, texto, { limite: 200 }));
  return { ix, ...todo, sinEtapa: Boolean(filtrado && todo.total) };
}

// Palabras de un pedido que no son parte del nombre del producto («muéstrame qué rmd hay de …», «necesito la plantilla de …»).
const RE_NO_NOMBRE = /\b(excel|xlsx?|exporta\w*|descarg\w*|hoja|calculo|archivo|cuadro|reporte|tabla|busc\w*|busq\w*|ficha|explorar|ver|muestr\w*|mostrar\w*|dame|deme|denme|quier\w*|necesit\w*|solicit\w*|requier\w*|informacion|info|datos|estado|estatus|status|flujo|aprobacion|vigentes?|ultim[ao]s?|version(es)?|autorizad\w*|ingresad\w*|suspendid\w*|plantillas?|borrador(es)?|pdf|master|maestro|que|cual(es)?|hay|tien\w*|exist\w*|es|son|esta|estan|quien|para|produccion|por|favor|mi|me|se|con|sobre|hola|buen[oa]s?|dias?|tardes|noches|pued\w*|podr\w*|pasa\w*|envi\w*|habilit\w*|pasos?|decimal\w*|cambi\w*|configur\w*|registr\w*|desde|orden(es)?|proxim[ao]s?|siguientes?|lotes?|numero|est[eao]s?|es[eao]s?|devuelt\w*|devolvi\w*|rechaz\w*|autoriz\w*|falta\w*|pendientes?|revision|revis\w*|curso|actualizacion|sol[oa]|solamente|list\w*|ayer|mes|pasad[oa]|enero|febrero|marzo|abril|mayo|junio|julio|agosto|setiembre|septiembre|octubre|noviembre|diciembre|item|items|punto|puntos|actualizar|vien\w*|vendr\w*|programad\w*|semana|hoy|manana|rmd|rmds|como|donde|cuando|cuantos|cuantas|si|no|un|una|uno|otro|otra|todo|toda|gracias|urgente|jefe|gerente|unidad)\b/g;
const RE_PLANTA = /\b(?:planta\s*(?:de\s+)?(ate|lima|1|2)|(p1|p2)|(?:de|en|fabricacion|fab|envase|env|recubrimiento|inspeccion|acondicionado|aco)[\s,]+(ate|lima))\b/;
/** Planta nombrada en el mensaje («planta lima», «en ate», «P1»). */
const plantaDe = (t) => { const m = plano(t).match(RE_PLANTA); return m ? { ate: 'ATE', 1: 'ATE', p1: 'ATE', lima: 'LIMA', 2: 'LIMA', p2: 'LIMA' }[m[1] || m[2] || m[3]] : ''; };
const plantaSola = (t) => { const m = plano(t).match(/^(?:solo |y |los de |las de |l[oa]s? de la )*(?:planta )?(ate|lima)$/); return m ? m[1].toUpperCase() : ''; };
const nombreConsulta = (t) => L.nombreDe(plano(t).replace(RE_PLANTA, (m) => (L.etapaDePalabra(m.split(/[\s,]/)[0]) ? m.split(/[\s,]/)[0] : ' ')).replace(/\b(?:a|con|de)?\s*\d\s+decimal\w*/g, ' ').replace(/(?<![\w.])\d+(\.\d+)+(?![\w.])/g, ' ').replace(RE_NO_NOMBRE, ' '));
const pareceNombre = (n) => /[a-zñ]{4,}/.test(n) && n.split(' ').length <= 9;
const esDelPedido = (w) => !w.replace(RE_NO_NOMBRE, '').trim() || Boolean(L.etapaDePalabra(w)) || w === 'ate' || w === 'lima';
/** El producto que nombra un mensaje: lo que queda sin las palabras del pedido o, si eso no es un producto, el tramo que sí está en el catálogo. */
function nombreDelMensaje(ix, texto) {
  const n = nombreConsulta(texto), vale = pareceNombre(n);
  if (!ix || (vale && D.explorar(ix, n, { limite: 1 }).exacto)) return vale ? n : '';
  return D.nombreEnTexto(ix, texto, esDelPedido) || (vale ? n : '');
}
/** ¿El mensaje nombra un producto que está en SAP? */
async function hayProducto(texto) {
  const ix = await datos(), n = ix ? nombreDelMensaje(ix, texto) : '';
  return pareceNombre(n) && D.explorar(ix, n, { limite: 1 }).exacto;
}
/** Números sin etiqueta: con los datos se sabe si son un RMD, una orden o lote, o un material. */
async function clasificar(sueltos) {
  const ix = await datos();
  const out = { rmd: '', op: '', material: '', dudas: [] };
  for (const v of sueltos) {
    const tipos = ix ? D.clasificarNumero(ix, v) : [];
    if (tipos.length === 1) { if (!out[tipos[0]]) out[tipos[0]] = v; continue; }
    if (tipos.includes('op') && !out.op) { out.op = v; continue; }
    out.dudas.push(v);
  }
  return out;
}

// ---------------------------------------------------------------- pasos de la conversación

const PREGUNTA = {
  material: 'Por favor, escriba el código del material (el de la OP o del producto) o el nombre del producto.',
  opNumero: 'Por favor, escriba el número de lote (o el número de la orden).',
  buscar: 'Escriba el nombre del producto, un código de RMD, un material, un lote u orden, o un control de cambio (por ejemplo 26-503-CC).',
  numeros: 'Escriba el número del paso tal como aparece en el registro, por ejemplo 4.4.11. Si son varios, sepárelos con comas: 4.4.11, 4.4.11.1. Si no lo tiene, escriba el nombre del dato (por ejemplo, peso promedio) y ubico el paso en SAP.',
  que: (ns) => lista(`¿Qué necesita en ${ns.length > 1 ? 'esos pasos' : 'ese paso'} (${unir(ns)})?`, QUE.map((q) => q[1])),
  predNum: 'Escriba el número del paso desde el que debe poder registrarse, por ejemplo 4.4.5.',
  predParalelo: 'Para que se registren en paralelo, deben depender del mismo paso anterior. ¿Cuál es? Escriba su número, por ejemplo 4.4.5.',
  decimales: lista('¿Cuántos decimales necesita?', DECIMALES.map((n) => (n === 0 ? 'Sin decimales (0)' : n === 1 ? '1 decimal' : `${n} decimales`))),
  opConsulta: lista('¿De qué RMD se trata?', ['De un lote u orden en proceso', 'De un producto (por su nombre o su material)', 'De ninguno en particular']),
  descripcion: (d) => `Escriba en un solo mensaje su consulta${tieneUbicacion(d) ? ` sobre el ${donde(d)}` : ''}: qué paso, qué ocurre y qué necesita. Se la paso al analista de Documentación Técnica.`,
  otroCambio: lista('¿Qué otro cambio necesita en el mismo RMD?', ['Habilitar un paso', 'Cambiar los decimales de un dato'], 'Cancelar todo'),
  pasarAnalista: lista('No estoy seguro de haberle entendido. ¿Le paso su mensaje al analista de Documentación Técnica tal cual?', ['Sí, enviarlo al analista', 'No, ver el menú']),
  porBorrador: 'Los rangos, textos, equipos, unidades, tipos de dato y pasos nuevos cambian el contenido del RMD: se proponen en la plantilla para Producción (o con un control de cambio) y entran en una versión nueva, no se corrigen en la que está en uso.',
  queEsNumero: (v) => lista(`¿Qué es el ${v}?`, ['Un lote o un número de orden', 'Un código de material', 'El código del RMD']),
};

function opcionesUbicar(d, ctx) {
  const ops = [];
  if (ctx) ops.push(['ctx', `El mismo de antes: ${donde(ubicDeCtx(ctx))}`]);
  const lote = ['lote', 'Con el número de lote (o de la orden)'];
  const mat = ['material', 'Con el código del material o el nombre del producto'];
  if (d.flujo === 'cambio') ops.push(lote, mat); else ops.push(mat, lote);
  return ops;
}

function confirmarTexto(d) {
  const ops = ['Confirmar', ...(d.flujo === 'cambio' ? ['Agregar otro cambio a este mismo RMD'] : []), 'Corregir (empezar de nuevo)'];
  return lista('', ops, 'Cancelar').replace(/^\n/, '');
}

/** Lo que falta preguntar (o registrar, si ya está todo). */
function siguientePaso(d, ctx) {
  if (d.flujo === 'consulta') {
    if (!d.descripcion) return ['descripcion', PREGUNTA.descripcion(d)];
    if (d.op === undefined && d.material === undefined && !d.rmd) return ['opConsulta', PREGUNTA.opConsulta];
    if (d.opcFam) return ['elegirRmd', ''];
    if (tieneUbicacion(d) && !d.etapa) return ['etapa', lista('¿De qué etapa es el RMD?', d.opcEtapas || ETAPAS)];
    return ['registrar', ''];
  }
  if (!tieneUbicacion(d)) return ['ubicar', lista('¿Cómo ubico el RMD?', opcionesUbicar(d, ctx).map((o) => o[1]))];
  if (d.opcFam) return ['elegirRmd', ''];
  if (!d.etapa) return ['etapa', lista('¿De qué etapa es el RMD?', d.opcEtapas || ETAPAS)];
  if (d.flujo === 'lectura') return d.lectura === 'paso' && !tieneItems(d) ? ['numeros', PREGUNTA.numeros] : ['registrar', ''];
  if (!tieneItems(d)) return ['numeros', PREGUNTA.numeros];
  if (d.accion === 'configurar_decimal') return d.decimal == null ? ['decimales', PREGUNTA.decimales] : ['confirmar', ''];
  if (!d.que) return ['que', PREGUNTA.que(itemsDe(d))];
  if (d.que === 'pred' && !d.predNum) return ['predNum', d.paralelo ? PREGUNTA.predParalelo : PREGUNTA.predNum];
  return ['confirmar', ''];
}

const itemsDe = (d) => [...(d.nums || []), ...(d.nombres || []).map((n) => `«${n}»`)];

// ---------------------------------------------------------------- listas y fichas

const SITUACION = { pendiente: ['Pendiente', 'alerta'], curso: ['Se aplica en la versión en curso', 'curso'], aplicado: ['Aplicado en la vigente', 'ok'] };
const ORDEN_SITUACION = Object.keys(SITUACION);

/**
 * Filas numeradas en grupos: en texto (WhatsApp) y en un bloque para el chat web. grupos: [{ titulo, items: [{ n?, titulo, detalle,
 * etiqueta, tono }] }]. escoger: en el chat web, tocar una fila responde con su número (si no, abre la ficha de ese RMD).
 */
function presentarGrupos(grupos, { elegir: escoger = false } = {}) {
  const g = grupos.filter((x) => x.items.length);
  const texto = g.map((x) => [`${x.titulo}${x.nota ? `: ${x.nota}` : ''}`, ...x.items.map((it) => `${it.n ? `${it.n}. ` : '- '}${it.titulo}${it.etiqueta ? ` · ${it.etiqueta}` : ''}${it.detalle ? `\n   ${it.detalle}` : ''}`)].join('\n')).join('\n\n');
  return { texto, bloque: { tipo: 'lista', grupos: g, ...(escoger ? { elegir: true } : {}) } };
}

const pedirVarias = (n, total, lectura = 'plantilla') => `Pedir ${lectura === 'pdf' ? `los ${n} PDF` : `las ${n} plantillas`}${n === total ? '' : ' disponibles'}`;

/** Cómo se pide esa misma lista en el explorador del chat web o en Excel, o null si es una lista suelta. */
const filtroDeLista = (o) => {
  switch (o && o.tipo) {
    case 'nombre': return { texto: o.q, etapas: o.etapas || [], planta: o.planta || '' };
    case 'ordenes': return { situacion: 'ordenes', texto: o.texto || '', etapas: o.etapas || [] };
    case 'cc': return { cc: o.codigo };
    case 'filtro': return { situacion: o.situacion, texto: o.texto || '', etapas: o.etapas || [], planta: o.planta || '', ...(o.revisor && o.revisor.length ? { revisor: o.revisor } : {}), ...(o.desde ? { desde: o.desde, hasta: o.hasta } : {}) };
    default: return null;
  }
};

/** Los RMD de una lista por etapa, o por situación del control de cambio. */
function gruposDeFamilias(fams, situacion = '') {
  const grupos = [];
  fams.forEach((f, i) => {
    const titulo = f.situacion ? (SITUACION[f.situacion.clave] || ['Otros'])[0] : f.etapa || 'SIN ETAPA';
    let g = grupos.find((x) => x.titulo === titulo);
    if (!g) grupos.push((g = { titulo, items: [] }));
    const fila = D.filaLista(f, { situacion });
    if (f.situacion) Object.assign(fila, { detalle: `${f.etapa} · ${fila.detalle}`, etiqueta: f.situacion.texto, tono: (SITUACION[f.situacion.clave] || [])[1] || 'tenue' });
    g.items.push({ n: i + 1, ...fila });
  });
  return grupos;
}

function cuentasTexto(c, total) {
  if (total === 1) return `1 RMD, ${c.vigentes ? 'con versión vigente' : c.enCurso ? 'con una versión en curso' : 'suspendido'}`;
  if (total > 1 && c.vigentes === total && !c.enCurso) return `${total} RMD, todos con versión vigente`;
  const p = [];
  if (c.vigentes) p.push(`${c.vigentes} con versión vigente`);
  if (c.enCurso) p.push(`${c.enCurso} con una versión en curso`);
  if (c.suspendidos) p.push(`${c.suspendidos} ${c.suspendidos === 1 ? 'suspendido' : 'suspendidos'}`);
  return `${total} RMD${p.length ? `: ${unir(p)}` : ''}`;
}

// Lo que se puede hacer desde la ficha de un RMD.
const ACCION = {
  plantilla: 'Pedir su plantilla para Producción', pdf: 'Pedir su PDF del master', habilitar: 'Habilitar un paso',
  decimales: 'Cambiar los decimales de un dato', sap: 'Confirmarlo en SAP ahora (toma 2 a 3 minutos)', consulta: 'Consultarlo con el analista',
  lista: 'Volver a la lista',
};
function accionesFicha(ix, r, volver) {
  const a = r.vigente || r.ingresada ? ['plantilla', 'pdf', 'habilitar', 'decimales'].map((k) => [k, ACCION[k]]) : [];
  if (volver) a.push(['lista', ACCION.lista]);
  else {
    const base = D.nombreBase(r.desc);
    const otros = pareceNombre(base) ? D.explorar(ix, base, { limite: 200 }) : null;
    if (otros && otros.exacto && otros.total > 1) a.push(['presentaciones', `Ver los ${otros.total} RMD de ${base.toUpperCase()}`]);
  }
  a.push(['sap', ACCION.sap]);
  if (!r.vigente && !r.ingresada) a.push(['consulta', ACCION.consulta]);
  return a;
}
const ACCIONES_VARIOS = [['plantilla', 'Pedir la plantilla para Producción'], ['pdf', 'Pedir el PDF del master'], ...['habilitar', 'decimales', 'sap'].map((k) => [k, ACCION[k]])];

/** Reglas del registro: un proceso menor no tiene predecesor; el predecesor va antes y en la misma lista. */
function validar(o) {
  const d = { ...o };
  let nota = '';
  if (d.flujo !== 'cambio' || !d.nums || !d.nums.length) return { d, nota };
  const pm = d.nums.filter(esProcesoMenor);
  if (d.accion === 'habilitar' && !d.que && pm.length === d.nums.length) {
    d.que = 'cc';
    nota = `${unir(pm)} ${pm.length > 1 ? 'son procesos menores' : 'es un proceso menor'}: no ${pm.length > 1 ? 'tienen' : 'tiene'} predecesor, así que lo que se puede hacer es quitar la casilla Estado CC para que lo registre Producción.`;
  }
  if (d.accion === 'habilitar' && ['pred', 'sin'].includes(d.que) && pm.length) {
    nota = `${unir(pm)} ${pm.length > 1 ? 'son procesos menores' : 'es un proceso menor'} y no ${pm.length > 1 ? 'tienen' : 'tiene'} predecesor. Para ${pm.length > 1 ? 'ellos' : 'él'} solo se puede quitar la casilla Estado CC (opción 1); si necesita otra cosa, escriba 0 y pídalo como consulta para el analista.`;
    d.que = ''; d.predNum = '';
  }
  if (d.que === 'pred' && d.predNum) {
    if (esProcesoMenor(d.predNum)) { nota = 'Un proceso menor no puede ser predecesor: indique el paso (por ejemplo 4.4.5).'; d.predNum = ''; }
    else {
      const malos = d.nums.filter((n) => n === d.predNum || !anterior(d.predNum, n));
      if (malos.length) { nota = `Debe ser un paso anterior al ${unir(malos)}.`; d.predNum = ''; }
    }
  }
  if (d.accion === 'configurar_decimal' && d.decimal != null && !(Number.isInteger(d.decimal) && d.decimal >= 0 && d.decimal <= 6)) {
    nota = 'Los decimales van de 0 a 6.'; d.decimal = null;
  }
  return { d, nota };
}

// Inicio de cada flujo.
const FLUJOS = {
  habilitar: [{ flujo: 'cambio', accion: 'habilitar' }, 'Con gusto le ayudo a habilitar el paso.'],
  decimales: [{ flujo: 'cambio', accion: 'configurar_decimal' }, 'Con gusto le ayudo a cambiar los decimales.'],
  paso: [{ flujo: 'lectura', lectura: 'paso' }, 'Reviso por qué no se activa el paso.'],
  plantilla: [{ flujo: 'lectura', lectura: 'plantilla' }, 'Con gusto le preparo la plantilla para Producción.'],
  pdf: [{ flujo: 'lectura', lectura: 'pdf' }, 'Con gusto le preparo el PDF del master.'],
  estado: [{ flujo: 'lectura', lectura: 'estado' }, ''],
  flujo: [{ flujo: 'lectura', lectura: 'estado', enfoque: 'flujo' }, ''],
  consulta: [{ flujo: 'consulta' }, ''],
};

/** Suma a la conversación lo que se entendió de un mensaje: solo se pregunta lo que falta. */
function absorber(d, x, { soloUbicacion = false } = {}) {
  const o = { ...d };
  if (x.lote) { o.op = x.lote; if (!x.material) delete o.material; if (!x.rmd) o.rmd = ''; }
  if (x.material) { o.material = x.material; if (!x.lote) o.op = ''; if (!x.rmd) o.rmd = ''; }
  if (x.rmd) { o.rmd = x.rmd; if (!x.lote) o.op = ''; if (!x.material) delete o.material; }
  if (x.etapa) o.etapa = x.etapa;
  if (soloUbicacion) return o;
  if (o.flujo === 'cambio' || o.lectura === 'paso') {
    if (x.numeros && x.numeros.length) {
      o.nums = RE_TAMBIEN.test(x.corregido || '') && o.nums ? [...new Set([...o.nums, ...x.numeros])] : x.numeros;
      o.nombres = undefined;
    } else if (x.parametros && x.parametros.length && !(o.nums && o.nums.length)) {
      o.nombres = x.parametros;
    }
    if (x.unidad) o.unidad = x.unidad;
    if (o.accion === 'habilitar') {
      if (x.que) o.que = x.que;
      if (x.predNum) { o.predNum = x.predNum; if (!x.que || x.que === 'pred') o.que = 'pred'; }
      if (x.paralelo) { o.paralelo = true; if (!o.que) o.que = 'pred'; }
    }
    if (o.accion === 'configurar_decimal' && x.decimal != null) o.decimal = x.decimal;
  }
  return o;
}

// Con estas intenciones, un control de cambio escrito es lo que se busca («¿ya está aplicado el 26-503-CC?»).
const CON_CC = ['estado', 'explorar', 'flujo'];

/** Por qué no se puede preparar o cambiar el RMD elegido: '' si se puede. */
function motivoSinVersion(o) {
  const f = o.fam;
  if (!f || f.vigente || o.flujo === 'consulta' || (o.flujo === 'lectura' && (['estado', 'paso'].includes(o.lectura) || f.ingresada))) return '';
  if (!f.ingresada) return 'suspendido';
  return o.op ? '' : 'necesitaLote'; // sin vigente, el cambio va en la versión que usa la OP
}

const textoEnCurso = (o) => {
  const f = o.fam;
  return lista(`El ${nombreRmd(f)} tiene la v${f.ingresada} en curso (${f.etiqueta}). Mientras esa versión no se autorice, Documentación Técnica no envía la plantilla: los cambios que proponga sobre ${f.vigente ? `la vigente v${f.vigente}` : 'ella'} no se verían en la que ya se está revisando. ¿Qué desea hacer?`,
    [`Pedir igual la plantilla de ${f.vigente ? `la vigente v${f.vigente}` : `la v${f.ingresada}`}`, 'Consultarlo con el analista']);
};
const textoSinVersion = (o, otros = 0) => {
  const f = o.fam;
  if (motivoSinVersion(o) === 'necesitaLote') {
    return lista(`El ${nombreRmd(f)} aún no tiene una versión Autorizada. Para cambiar la v${f.ingresada} Ingresada necesito el lote de la OP que la usa.`, ['Indicar el lote u orden', 'Consultarlo con el analista']);
  }
  const que = o.flujo === 'cambio' ? 'hacer el cambio' : `preparar ${o.lectura === 'pdf' ? 'el PDF' : 'la plantilla'}`;
  return lista(`El ${nombreRmd(f)} está Suspendido (v${f.suspendida}) y no tiene una versión Autorizada ni Ingresada: no hay de dónde ${que}.`,
    ['Consultarlo con el analista', ...(otros > 1 ? [`Ver los ${otros} RMD del producto`] : [])]);
};
/** Cuántos RMD tiene el producto (todas sus etapas y presentaciones). */
async function otrosDelProducto(f) {
  const ix = await datos();
  const base = D.nombreBase(f && f.desc);
  const r = ix && pareceNombre(base) ? D.explorar(ix, base, { limite: 200 }) : null;
  return r && r.exacto ? r.total : 0;
}

const cambioUbicacion = (a, b) => claveUbic(a) !== claveUbic(b);
const cambioAlgo = (a, b) => JSON.stringify(a) !== JSON.stringify(b);

/**
 * Atiende un mensaje con el asistente guiado.
 * @returns {Promise<{texto:string, solicitudes:object[], bloques?:object[]}>}
 */
export async function atender(quien, texto) {
  const t = sinPreambulo(String(texto || '').trim());
  const est = await cargar(quien.contacto);
  const { paso } = est;
  let { d, ctx } = est;
  let { aparte } = est; // la solicitud contestada por el analista de la que ya dijo que no estaba hablando
  const x = entender(t), excel = RE_EXCEL.test(plano(t));

  const responder = async (nuevoPaso, salida, datosNuevos = d, solicitudes = [], extra = {}) => {
    const c = extra.ctx !== undefined ? extra.ctx : ctx;
    await guardar(quien.contacto, { paso: nuevoPaso, d: datosNuevos, ctx: c, aparte });
    const r = { texto: salida, solicitudes: solicitudes.filter(Boolean) };
    if (extra.bloques) r.bloques = extra.bloques;
    if (extra.grupo) r.grupo = extra.grupo;
    return r;
  };

  const responderMenu = (entrada = 'menu', pre = '') => responder('menu', [pre, menu(quien, entrada)].filter(Boolean).join('\n\n'), {}, [], {
    bloques: [
      { tipo: 'texto', texto: [pre, inicioMenu(quien, entrada)].filter(Boolean).join('\n\n') },
      { tipo: 'menu', opciones: OPCIONES_MENU.map(([clave, titulo, detalle], i) => ({ n: i + 1, clave, titulo, detalle })) },
    ],
  });

  // Registra y vuelve al menú, recordando el RMD.
  const registrarYCerrar = async (datosReg, pre = '') => {
    const r = await registrar(quien, datosReg);
    return responder('menu', `${pre ? `${pre}\n\n` : ''}${r.texto}`, {}, [r.solicitud], {
      ctx: ctxDe(datosReg) || ctx,
      bloques: r.corto ? [{ tipo: 'texto', texto: [sinRepetir(pre), `${r.corto}\n\n0. Volver al menú`].filter(Boolean).join('\n\n') }] : undefined,
    });
  };

  // El resumen de los cambios, para confirmarlos: antes, lo que conviene saber (pre).
  const responderConfirmar = (o, pre = '', antes = '¿Confirma este cambio?') => responder('confirmar', `${pre ? `${pre}\n\n` : ''}Resumen:\n${resumen(o)}\n\n${confirmarTexto(o)}`, o, [], {
    bloques: [{ tipo: 'texto', texto: [sinRepetir(pre), gruposDe(o).length > 1 ? antes.replace('este cambio', 'estos cambios') : antes].filter(Boolean).join('\n\n') }, tarjetaResumen(o), { tipo: 'texto', texto: confirmarTexto(o) }],
  });

  // La ficha de uno o hasta tres RMD (con tarjetas) y lo que se puede hacer con ellos; más de tres se listan.
  const responderEstado = async (o, inst, pre = '', { volver = null } = {}) => {
    if (inst.fams.length > 3) return responderLista(inst.fams, { titulo: [pre, inst.intro, `${cuentasTexto(D.cuentasDe(inst.fams), inst.fams.length)}.`].filter(Boolean).join('\n') });
    const unico = inst.fams.length === 1 ? inst.fams[0] : null;
    const base = unico ? { ...o, etapa: unico.etapa, fam: infoFamilia(unico), rmd: o.op ? o.rmd : unico.rmd, resuelto: undefined, opcFam: undefined } : { ...o, opcFam: undefined };
    if (unico) base.resuelto = claveUbic(base);
    else if (!o.etapa) base.opcEtapas = inst.fams.map((f) => f.etapa).filter((e, i, a) => a.indexOf(e) === i);
    base.opcTras = unico ? accionesFicha(inst.ix, unico, volver) : ACCIONES_VARIOS;
    if (volver) base.volver = volver;
    const ejemplo = unico && (unico.vigente || unico.ingresada) ? ` También puede escribirlo, por ejemplo «habilitar el 4.4.11 para Producción» o «y el de ${unico.etapa === 'ENVASE' ? 'acondicionado' : 'envase'}».` : '';
    const cola = lista(unico ? `¿Necesita algo más de este RMD?${ejemplo}` : '¿Necesita algo de alguno? Escríbalo con la etapa, por ejemplo «plantilla de envase».', base.opcTras.map((a) => a[1]));
    const textoTarjetas = inst.tarjetas.map((tt) => tt.texto).join('\n\n');
    const cabeza = [pre, inst.intro].filter(Boolean).join('\n\n');
    const texto2 = [cabeza, textoTarjetas, inst.frescura, cola].filter(Boolean).join('\n\n');
    const bloques = [
      ...(cabeza ? [{ tipo: 'texto', texto: cabeza }] : []),
      ...inst.tarjetas.map((tt) => ({ tipo: 'tarjeta', ...tt.tarjeta })),
      ...(inst.frescura ? [{ tipo: 'nota', texto: inst.frescura }] : []),
      { tipo: 'texto', texto: cola },
    ];
    return responder('trasEstado', texto2, base, [], { bloques, ctx: unico ? ctxDe(base) || ctx : ctx });
  };

  // Una lista de RMD (un producto, un control de cambio, las órdenes que vienen): cada uno se abre con su número y, si varios
  // pueden enviar su plantilla, se ofrece pedirlas juntas.
  const responderLista = async (fams, { titulo = '', notas = [], pie = '', total = fams.length, origen = null, conLote = true, grupos = null } = {}) => {
    const vista = fams.slice(0, LISTA_MAX);
    const { texto: filas, bloque } = presentarGrupos(grupos || gruposDeFamilias(vista));
    const listas = conLote && fams.length <= 2 * L.LOTE_MAX ? L.clasificar(fams, 'plantilla').listas : [];
    const opciones = listas.length >= 2 ? [pedirVarias(listas.length, fams.length)] : [];
    const elecciones = [...opciones.map((o, i) => `${vista.length + i + 1}. ${o}`), '0. Volver al menú'];
    const cola = [`Escriba el número para ver su ficha completa${opciones.length ? ' o elija:' : '.'}`, ...elecciones].join('\n');
    const cabeza = [...notas, titulo].filter(Boolean).join('\n');
    const ix = await datos();
    const nota = [total > vista.length ? `Se muestran ${vista.length} de ${total}. Para acotar escriba, por ejemplo, «solo envase», «planta Lima» o parte del nombre.` : '', pie, D.textoFrescura(ix)].filter(Boolean).join(' ');
    const l = vista.map((r) => r.linaje), filtro = filtroDeLista(origen);
    if (filtro) Object.assign(bloque, { filtro, total });
    if (excel) bloque.excel = true;
    return responder('explorar', [cabeza, filas, nota, excel && EN_LA_PAGINA, cola].filter(Boolean).join('\n\n'), { l, lp: listas.map((r) => r.linaje), origen: origen || { tipo: 'lista', l } }, [], {
      bloques: [...(cabeza ? [{ tipo: 'texto', texto: cabeza }] : []), bloque, ...(nota ? [{ tipo: 'nota', texto: nota }] : []), { tipo: 'texto', texto: elecciones.join('\n') }],
    });
  };

  // La ficha de un RMD de una lista, con la opción de volver a ella.
  const verFicha = async (linaje, { volver = null, pre = '' } = {}) => {
    const ix = await datos();
    const r = ix && D.resumenFamilia(ix, linaje);
    if (!r || !r.visible) return responder('menu', 'Ese RMD ya no aparece en los datos de SAP.\n\n0. Volver al menú', {});
    const f = infoFamilia(r);
    const o = { fam: f, rmd: f.rmd, etapa: f.etapa, material: f.material };
    o.resuelto = claveUbic(o);
    const inst = await estadoAlInstante(o);
    return inst ? responderEstado(o, inst, pre, { volver }) : responder('menu', '0. Volver al menú', {});
  };

  // Un RMD que no se muestra (Inactivo, Cancelado, solo una solicitud): por qué, y lo que sí hay de ese producto.
  const responderOculto = async (o, notas) => {
    const base = D.nombreBase(o.ocultoDesc);
    const r = pareceNombre(base) ? await buscarPorNombre(base) : null;
    if (r && r.total && r.exacto) {
      return responderLista(r.familias, {
        titulo: `De ${base.toUpperCase()} hay ${cuentasTexto(D.cuentasDe(r.familias), r.total)}.`, notas, total: r.total, origen: { tipo: 'nombre', q: base, etapas: [] },
      });
    }
    return responder('buscar', `${notas.join('\n')}\n\n0. Volver al menú`, {});
  };

  // Todo lo que hay de un producto, por su nombre.
  const explorarTexto = async (texto, { etapas = [], planta = '', nota = '' } = {}) => {
    const r = await buscarPorNombre(texto, etapas, planta);
    // «¿por qué está suspendido …?», «¿por qué devolvieron …?»: primero los que están así.
    const S = r && /\bpor que\b/.test(plano(t)) && D.SITUACIONES[situacionDe(x.corregido)];
    const asi = S ? r.familias.filter(S.de) : [];
    const nadie = S && r.total > 0 && !asi.length ? `Ninguno de sus RMD figura ${S.uno.replace(/^S/, 's')}.` : '';
    if (asi.length && asi.length < r.total) Object.assign(r, { familias: asi, total: asi.length });
    if (!r) return responder('menu', 'Ahora no tengo los datos de SAP para buscar por nombre. Escríbame el código de RMD, el material o el lote, por favor.\n\n0. Volver al menú', {});
    if (!r.total) return responder('buscar', `No encontré RMD Autorizados, Ingresados ni Suspendidos con «${texto}». Pruebe con otra palabra del nombre, el material o el código de RMD.\n\n0. Volver al menú`, {});
    const notas = [
      ...(nota ? [nota] : []),
      ...(r.exacto ? [] : [`No encontré «${texto}» tal cual; lo más parecido es:`]),
      ...(r.sinEtapa ? [`No tiene RMD de ${etapas.join(' ni ')}; tiene:`] : []),
      ...(r.sinPlanta ? [`No tiene RMD en la planta ${r.sinPlanta}; tiene:`] : []),
      ...(nadie ? [nadie] : []),
    ];
    if (r.total === 1) return verFicha(r.familias[0].linaje, { pre: notas.join('\n') });
    return responderLista(r.familias, {
      titulo: `${r.exacto ? `${texto.toUpperCase()} · ` : ''}${cuentasTexto(D.cuentasDe(r.familias), r.total)}.`, notas, total: r.total,
      origen: { tipo: 'nombre', q: texto, etapas, planta },
    });
  };

  // Un listado como los del portal: por situación, etapa, planta, producto, revisor y fecha.
  const explorarFiltro = async (f) => {
    const ix = await datos();
    if (!ix) return responder('menu', 'Ahora no tengo los datos de SAP para armar ese listado. Intente en unos minutos, por favor.\n\n0. Volver al menú', {});
    const r = D.filtrar(ix, f), S = D.SITUACIONES[f.situacion];
    const donde2 = [f.texto && f.texto.toUpperCase(), f.etapas && f.etapas.length && unir(f.etapas), f.planta && `Planta ${f.planta}`].filter(Boolean).join(' · ');
    const que = [`RMD${S ? ` ${r.total === 1 ? S.uno : S.texto}` : ''}`, f.quien && (f.situacion === 'aprobacion' ? `que tiene ${f.quien}` : `de ${f.quien}`), f.cuando].filter(Boolean).join(' ');
    if (!r.total) return responder('buscar', `No hay ${que}${donde2 ? ` (${donde2})` : ''} en los datos de SAP.\n\n0. Volver al menú`, {});
    const titulo = `${donde2 ? `${donde2} · ` : ''}${r.total} ${que}.`;
    if (r.total === 1) return verFicha(r.familias[0].linaje, { pre: titulo });
    const orden = S && S.antiguos ? 'Del que lleva más tiempo al más reciente' : 'Del más reciente al más antiguo';
    const vista = r.familias.slice(0, LISTA_MAX);
    // Con fecha (autorizado, ingresado, enviado, devuelto) se listan por esa fecha; los demás, por etapa.
    const grupos = S && f.situacion !== 'suspendidos' ? [{ titulo: orden, items: vista.map((y, i) => { const fila = D.filaLista(y, { situacion: f.situacion }); return { n: i + 1, ...fila, detalle: `${y.etapa} · ${fila.detalle}` }; }) }] : f.situacion ? gruposDeFamilias(vista, f.situacion) : null;
    return responderLista(r.familias, { titulo, total: r.total, grupos, conLote: Boolean(f.texto), origen: { ...f, tipo: 'filtro' } });
  };

  // El filtro que trae el mensaje («suspendidos de envase en ATE», «autorizados esta semana», «qué tiene Juan Pérez»), o null.
  const filtroDelMensaje = async () => {
    const ix = await datos();
    const revisor = ix ? D.buscarRevisor(ix, t) : null;
    const f = ix ? filtroDe(x.corregido, t, revisor) : null;
    if (!f) return null;
    const nombre = nombreDelMensaje(ix, f.quien ? plano(t).replace(new RegExp(`\\b(${revisor.palabras.join('|')})\\b`, 'g'), ' ') : t);
    return { ...f, texto: nombre, etapas: L.etapasDeTexto(t), planta: plantaDe(t) };
  };

  // Los RMD que nombran un control de cambio en sus Observaciones: pendientes, en curso y aplicados.
  const responderCc = async (codigo) => {
    const ix = await datos();
    if (!ix) return responder('menu', `Ahora no tengo los datos de SAP para buscar el ${codigo}. Intente en unos minutos, por favor.\n\n0. Volver al menú`, {});
    const fams = D.buscarCc(ix, codigo).sort((a, b) => ORDEN_SITUACION.indexOf(a.situacion.clave) - ORDEN_SITUACION.indexOf(b.situacion.clave));
    if (!fams.length) {
      return responder('buscar', `Ningún RMD Autorizado, Ingresado o Suspendido nombra el ${codigo} en sus Observaciones (${sinPunto(D.textoFrescura(ix))}).\n\n0. Volver al menú`, {});
    }
    const cuenta = ORDEN_SITUACION.map((c) => [fams.filter((f) => f.situacion.clave === c).length, c]).filter((c) => c[0]);
    const palabras = { pendiente: 'pendiente en', curso: 'en curso en', aplicado: 'aplicado en' };
    return responderLista(fams, { titulo: `${codigo} · ${fams.length} RMD: ${unir(cuenta.map(([n, c]) => `${palabras[c]} ${n}`))}.`, conLote: false, origen: { tipo: 'cc', codigo } });
  };

  // Las órdenes de los próximos días, por fecha, con el RMD de cada una: qué viene y qué aún no tiene un RMD vigente.
  const responderOrdenes = async ({ etapas = [], texto = '' } = {}) => {
    const ix = await datos();
    if (!ix || !ix.porOrden.size) return responder('menu', 'Ahora no tengo las órdenes de producción cargadas. Escríbame el número de lote u orden, por favor.\n\n0. Volver al menú', {});
    const r = D.proximasOrdenes(ix, { etapas, texto, limite: LISTA_MAX });
    const de = [texto && texto.toUpperCase(), etapas.length && unir(etapas)].filter(Boolean).join(' en ');
    if (!r.total) {
      const no = `No hay órdenes próximas${de ? ` de ${de}` : ''} en SAP${ix.opsHasta ? ` hasta el ${D.fmtFecha(ix.opsHasta)}` : ''}.`;
      return texto ? explorarTexto(texto, { etapas, nota: no }) : responder('buscar', `${no}\n\n0. Volver al menú`, {});
    }
    const grupos = [], l = [];
    for (const { op, fams, etapas: et } of r.ordenes) {
      const dia = op.inicio ? op.inicio.toLocaleDateString('es-PE', { timeZone: 'America/Lima', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }) : 'Sin fecha';
      const titulo = dia.replace(/^./, (c) => c.toUpperCase());
      let g = grupos.at(-1);
      if (!g || g.titulo !== titulo) grupos.push((g = { titulo, items: [] }));
      const f = fams.length === 1 ? fams[0] : fams.find((x2) => x2.vigente) || fams[0] || null;
      const sin = !fams.some((x2) => x2.vigente);
      if (f) l.push(f.linaje);
      g.items.push({
        ...(f ? { n: l.length } : {}), titulo: (f && f.desc) || op.desc || op.material,
        detalle: [`Orden ${op.orden}`, op.lote && op.lote !== op.orden && `lote ${op.lote}`, et.join(' y ')].filter(Boolean).join(' · '),
        etiqueta: sin ? (f && f.ingresada ? `v${f.ingresada.version} sin autorizar` : 'Sin RMD vigente') : fams.length === 1 ? `Vigente v${f.vigente.version}` : 'Vigente', tono: sin ? 'alerta' : 'ok',
      });
    }
    const fams = l.map((x2) => D.resumenFamilia(ix, x2));
    return responderLista(fams, {
      titulo: `Órdenes próximas${de ? ` de ${de}` : ''}: ${r.total}${r.sinVigente ? `, ${r.sinVigente} sin un RMD vigente` : ', todas con su RMD vigente'}.`,
      pie: r.total > r.ordenes.length ? 'Escriba «órdenes de envase» o «órdenes de <producto>» para acotar.' : '',
      grupos, conLote: false, origen: { tipo: 'ordenes', etapas, texto },
    });
  };

  // «todos los RMD en Excel»: sin nada que listar aquí, solo la descarga.
  const responderTodo = async () => {
    const ix = await datos();
    if (!ix) return responderMenu('menu', 'Ahora no tengo los datos de SAP para armar el Excel. Intente en unos minutos, por favor.');
    const { total } = D.panorama(ix), cabeza = `SAP tiene ${total.toLocaleString('es-PE')} RMD Autorizados, Ingresados o Suspendidos. Puede descargarlos todos o pedir solo una parte, por ejemplo «suspendidos de ATE en Excel».`;
    return responder('menu', `${cabeza} ${EN_LA_PAGINA}\n\n0. Volver al menú`, {}, [], {
      bloques: [{ tipo: 'texto', texto: cabeza }, { tipo: 'lista', grupos: [], filtro: {}, total, excel: true }, { tipo: 'nota', texto: D.textoFrescura(ix) }, { tipo: 'texto', texto: '0. Volver al menú' }],
    });
  };

  const repetirLista = async (o) => {
    if (o && o.tipo === 'cc') return responderCc(o.codigo);
    if (o && o.tipo === 'nombre') return explorarTexto(o.q, { etapas: o.etapas || [], planta: o.planta || '' });
    if (o && o.tipo === 'ordenes') return responderOrdenes(o);
    if (o && o.tipo === 'filtro') return explorarFiltro(o);
    const ix = await datos();
    const fams = ((o && o.l) || []).map((x2) => ix && D.resumenFamilia(ix, x2)).filter((r) => r && r.visible);
    return fams.length ? responderLista(fams, { titulo: `${cuentasTexto(D.cuentasDe(fams), fams.length)}.` }) : responderMenu();
  };

  // Avanza a la siguiente pregunta que falte; con todo, confirma (cambios), responde o registra (lecturas).
  const avanzar = async (datosIn, intro = '') => {
    const notas = intro ? [intro] : [];
    const v = validar(datosIn);
    if (v.nota) notas.push(v.nota);
    const r = await resolver(v.d);
    let o = r.d;
    notas.push(...r.notas);
    if (o.oculto && !tieneUbicacion(o) && o.flujo === 'lectura') return responderOculto(o, r.notas);
    if (o.flujo === 'lectura' && o.lectura === 'estado' && tieneUbicacion(o) && !o.enSap) {
      const inst = await estadoAlInstante(o, { enfoque: o.enfoque });
      if (inst) return responderEstado(o, inst, notas.filter((n) => !/^Ubiqué la /.test(n)).join('\n'));
    }
    if (o.fam && !o.opcFam) {
      const sinIntro = notas.filter((n) => n !== intro);
      const pre2 = sinIntro.length ? `${sinIntro.join('\n')}\n\n` : '';
      if (o.flujo === 'lectura' && o.lectura === 'plantilla' && o.fam.ingresada && !o.enCursoOk) return responder('plantillaEnCurso', pre2 + textoEnCurso(o), o);
      if (motivoSinVersion(o)) {
        o.nOtros = await otrosDelProducto(o.fam);
        return responder('sinVersion', pre2 + textoSinVersion(o, o.nOtros), o);
      }
    }
    let [p, pregunta] = siguientePaso(o, ctx);
    while (p === 'confirmar' && o.porVer && o.porVer.length) {
      const [g, ...porVer] = o.porVer, v2 = validar({ ...sinGrupo(o), grupos: gruposDe(o), ...g, porVer });
      if (v2.nota) notas.push(v2.nota);
      o = v2.d;
      [p, pregunta] = siguientePaso(o, ctx);
    }
    const pre = notas.length ? `${notas.join('\n')}\n\n` : '';
    if (o.contenido && ['opConsulta', 'etapa', 'registrar'].includes(p)) return porBorrador(o);
    if (p === 'registrar') return registrarYCerrar(o, notas.join('\n'));
    if (p === 'confirmar') {
      const aviso = gruposDe(o).some((g) => g.que === 'sin')
        ? 'Quitar el predecesor es la excepción: sirve para pasos condicionales o en paralelo. Si solo necesita registrarlo antes, es mejor que dependa de un paso anterior.' : '';
      const sinAut = o.fam && !o.fam.vigente ? 'Este RMD aún no tiene una versión Autorizada: el cambio se hará en la versión que usa esa OP.' : '';
      const nombres = gruposDe(o).some(porNombre) ? 'Busco el paso por ese nombre en el RMD. Si hay más de uno, le pregunto cuál es antes de cambiar nada.' : '';
      return responderConfirmar(o, [notas.join('\n'), aviso, sinAut, nombres].filter(Boolean).join('\n\n'));
    }
    if (p === 'ubicar') o.opcUbicar = opcionesUbicar(o, ctx).map((u) => u[0]);
    // Un material con varios RMD (o un código repetido en SAP): se elige entre los que hay, con su versión, y no una etapa a ciegas.
    if (p === 'elegirRmd' || (p === 'etapa' && o.opcEtapas && o.material && !o.op)) {
      const ix = await datos();
      const fams = !ix ? [] : o.opcFam ? o.opcFam.map((f) => D.resumenFamilia(ix, f.linaje)) : depurar(D.ubicar(ix, { material: o.material }).familias);
      if (fams.length) {
        return elegirEnLista({ familias: fams, total: fams.length }, { ...o, opcFam: undefined, opcEtapas: undefined }, '', notas.join('\n'),
          { titulo: o.material ? `Material ${o.material}` : `RMD ${o.rmd}` });
      }
      if (p === 'elegirRmd') return responder('etapa', `${pre}${lista('¿De qué etapa es el RMD?', ETAPAS)}`, { ...o, opcFam: undefined, etapa: '' });
    }
    return responder(p, pre + pregunta, o);
  };

  // Un producto escrito por su nombre dentro de un pedido: se elige el RMD y el pedido sigue. Para una plantilla, también todas.
  const elegirEnLista = async (r, base, nombre = '', intro = '', { etapas = [], planta = '', titulo = nombre.toUpperCase() } = {}) => {
    const falta = r.sinPlanta ? `No tiene RMD en la planta ${r.sinPlanta}; tiene:` : r.sinEtapa ? 'No tiene RMD de esa etapa; tiene:' : '';
    if (r.total === 1 && !falta) {
      const f = infoFamilia(r.familias[0]);
      const o = { ...base, fam: f, rmd: f.rmd, etapa: f.etapa, material: base.op ? base.material : f.material };
      o.resuelto = claveUbic(o);
      return avanzar(o, `Encontré el ${nombreRmd(f)} (${f.etapa}).`);
    }
    const vista = r.familias.slice(0, LISTA_MAX);
    const { texto: filas, bloque } = presentarGrupos(gruposDeFamilias(vista), { elegir: true });
    const lp = ['plantilla', 'pdf'].includes(base.lectura) ? L.clasificar(r.familias, base.lectura).listas.map((f) => f.linaje) : [];
    const cabeza = [intro, !intro.includes(falta) && falta, `${titulo ? `${titulo} · ` : ''}${cuentasTexto(D.cuentasDe(r.familias), r.total)}. ¿${r.total === 1 ? 'Es este' : 'De cuál es'}?`].filter(Boolean).join('\n');
    const cola = [...(lp.length >= 2 ? [`${vista.length + 1}. ${pedirVarias(lp.length, r.familias.length, base.lectura)}`] : []), '0. Ninguno, volver al menú'].join('\n');
    const nota = r.total > vista.length ? `Se muestran ${vista.length} de ${r.total}: escriba más del nombre o la etapa para acotar.` : '';
    return responder('elegirProducto', [cabeza, filas, nota, cola].filter(Boolean).join('\n\n'), { ...base, opcProd: vista.map(infoFamilia), lp, buscado: r.exacto ? { nombre, etapas, planta, total: r.total } : undefined }, [], {
      bloques: [{ tipo: 'texto', texto: cabeza }, bloque, ...(nota ? [{ tipo: 'nota', texto: nota }] : []), { tipo: 'texto', texto: cola }],
    });
  };

  // Un pedido de plantillas (o PDF) de varios RMD: qué se prepara, qué está en curso y qué no se encontró, con una sola confirmación.
  const responderLote = async (fams, { lectura = 'plantilla', noEncontrados = [], ocultos = [], notas = [] } = {}) => {
    const { listas, enCurso, sinVersion } = L.clasificar(fams, lectura);
    if (fams.length === 1 && !noEncontrados.length && !ocultos.length) {
      const f = infoFamilia(fams[0]);
      const o = { ...FLUJOS[lectura][0], fam: f, rmd: f.rmd, etapa: f.etapa, material: f.material };
      o.resuelto = claveUbic(o);
      return avanzar(o, notas.join('\n'));
    }
    const doc = lectura === 'pdf' ? 'el PDF' : 'la plantilla', docs = lectura === 'pdf' ? 'PDF' : 'plantillas';
    const n = listas.length, m = enCurso.length, tope = Math.min(n, L.LOTE_MAX);
    const fila = (r, etiqueta) => ({ ...D.filaLista(r), detalle: `${r.etapa} · RMD ${r.rmd}${r.planta ? ` · Planta ${r.planta}` : ''}`, ...(etiqueta ? { etiqueta } : {}) });
    const grupos = [
      { titulo: n ? `Se preparan (${n})` : '', items: listas.map((r) => fila(r, lectura === 'plantilla' ? `Vigente v${r.vigente.version}` : '')) },
      { titulo: `En actualización (${m})`, nota: 'Documentación Técnica no envía su plantilla mientras la versión Ingresada no se autorice.', items: enCurso.map((r) => fila(r)) },
      { titulo: `Sin una versión Autorizada ni Ingresada (${sinVersion.length})`, items: sinVersion.map((r) => fila(r)) },
      { titulo: `No los encontré en SAP (${noEncontrados.length})`, items: noEncontrados.map((x) => ({ titulo: x.texto, detalle: x.parecidos.length ? `Parecidos: ${x.parecidos.join('; ')}` : '', etiqueta: '', tono: 'tenue' })) },
      { titulo: 'No se muestran', items: ocultos.map((x) => ({ titulo: x, detalle: '', etiqueta: '', tono: 'tenue' })) },
    ];
    const { texto: filas, bloque } = presentarGrupos(grupos);
    const pedir = (k) => (k === 1 ? (lectura === 'pdf' ? 'el PDF' : 'la plantilla') : `${lectura === 'pdf' ? 'los' : 'las'} ${k} ${docs}`);
    const resto = [
      ...enCurso.map((r) => `${nombreRmd(infoFamilia(r))} (${r.etapa}): v${r.ingresada.version} Ingresada en curso`),
      ...sinVersion.map((r) => `${nombreRmd(infoFamilia(r))} (${r.etapa}): Suspendido`), ...noEncontrados.map((x) => `${x.texto}: no se encontró`), ...ocultos,
    ];
    const ops = [];
    if (n) ops.push(['pedir', `Pedir ${pedir(tope)}${n > tope ? ` (las primeras ${tope} de ${n})` : ''}`]);
    if (m) ops.push(['todas', n ? `Pedir también ${m === 1 ? 'la que está' : `las ${m} que están`} en actualización` : `Pedir igual ${pedir(m)}`]);
    if (resto.length) ops.push(['analista', n ? `Pedir ${n === 1 ? pedir(1) : `${lectura === 'pdf' ? 'los' : 'las'} ${tope}`} y pasar lo demás al analista` : 'Pasar el pedido al analista']);
    const cabeza = [...notas, `${lectura === 'pdf' ? 'PDF del master' : 'Plantillas para Producción'}: encontré ${n + m + sinVersion.length} RMD en SAP${noEncontrados.length + ocultos.length ? ` y ${noEncontrados.length + ocultos.length} que no se ${noEncontrados.length + ocultos.length === 1 ? 'puede' : 'pueden'} pedir` : ''}.`].join('\n');
    const ultimo = fams.length > 1 ? fams.at(-1).rmd : '';
    const ayuda = `Para quitar algo escriba, por ejemplo, «quitar envase»${ultimo ? ` o «quitar ${ultimo}»` : ''}; para sumar, «agregar» y el material o el producto.`;
    const cola = [...ops.map((o, i) => `${i + 1}. ${o[1]}`), '0. Cancelar'].join('\n');
    const lote = {
      lectura, ids: listas.map((r) => r.linaje), curso: enCurso.map((r) => r.linaje), sin: sinVersion.map((r) => r.linaje),
      noEnc: noEncontrados, ocultos, resto, ops,
    };
    return responder('lote', [cabeza, filas, `${ayuda}\n${cola}`].filter(Boolean).join('\n\n'), { lote }, [], {
      bloques: [{ tipo: 'texto', texto: cabeza }, ...(bloque.grupos.length ? [bloque] : []), { tipo: 'nota', texto: ayuda }, { tipo: 'texto', texto: cola }],
    });
  };

  const pedirLote = async (clave) => {
    const lo = d.lote || {}, ix = await datos();
    const ids = (clave === 'todas' ? [...lo.ids, ...lo.curso] : lo.ids || []).slice(0, L.LOTE_MAX);
    const fams = ids.map((x2) => ix && D.resumenFamilia(ix, x2)).filter((r) => r && r.visible);
    if (fams.length && await excedeLimite(quien, fams.length)) return responder('menu', `${AVISO_LIMITE}\n\n0. Volver al menú`, {});
    const T = LECTURAS[lo.lectura || 'plantilla'];
    const creadas = fams.length ? await registrarLote(fams.map((r) => {
      const f = infoFamilia(r);
      return inputLectura({ lectura: lo.lectura, fam: f, rmd: f.rmd, etapa: f.etapa, material: f.material });
    }), quien, `${T.titulo} de ${fams.length} RMD`, 'Pedido de varios RMD') : [];
    let consulta = null;
    if (clave === 'analista' && (lo.resto || []).length) {
      ({ solicitud: consulta } = await registrarSolicitud({
        tipo: 'consulta', prioridad: 'normal', resumen: `${T.titulo}: ${lo.resto.length} RMD que no se pudieron preparar`, detalle: lo.resto.join('\n'), cambios: [],
      }, quien, 'Pedido de varios RMD'));
    }
    const nums = creadas.map((c) => c.id).sort((a, b) => a - b);
    const rango = nums.length > 2 && nums.at(-1) - nums[0] === nums.length - 1 ? `#${nums[0]} a #${nums.at(-1)}` : nums.map((n) => `#${n}`).join(', ');
    const partes = [];
    if (nums.length) {
      partes.push(nums.length === 1 ? `Registré la solicitud ${rango} (${T.titulo}). La preparo desde SAP y le envío aquí el enlace; suele tomar entre 2 y 4 minutos.`
        : `Registré las solicitudes ${rango} (${nums.length} ${lo.lectura === 'pdf' ? 'PDF' : 'plantillas'}). La primera suele tardar de 2 a 4 minutos y las demás, menos de uno cada una; aquí le llegará el enlace de cada una.`);
    }
    if (consulta) partes.push(`Lo demás lo pasé al analista de Documentación Técnica (solicitud #${consulta.id}); le responderá por aquí.`);
    if (!partes.length) return responderMenu();
    const corto = [nums.length > 1 ? `${lo.lectura === 'pdf' ? 'Los' : 'Las'} preparo desde SAP y le dejo aquí el enlace de cada ${lo.lectura === 'pdf' ? 'uno' : 'una'}.` : nums.length ? 'Lo preparo desde SAP y le dejo aquí el enlace.' : '',
      consulta && `${nums.length ? 'Lo demás lo pasé' : 'Pasé su pedido'} al analista de Documentación Técnica; le responderá por aquí.`].filter(Boolean).join(' ');
    return responder('menu', `Gracias. ${partes.join(' ')}\n\n0. Volver al menú`, {}, [...creadas, consulta], {
      bloques: [{ tipo: 'texto', texto: `${corto}\n\n0. Volver al menú` }],
      grupo: nums.length > 1 ? { titulo: lo.lectura === 'pdf' ? 'PDF del master' : 'Plantillas para Producción', ids: nums } : undefined,
    });
  };

  // «quitar envase», «quitar 2202609031», «agregar 5000001234 envase»: corrige la lista antes de pedirla.
  const editarLote = async () => {
    const lo = d.lote || {}, ix = await datos();
    if (!ix) return null;
    const actuales = [...(lo.ids || []), ...(lo.curso || []), ...(lo.sin || [])].map((x2) => D.resumenFamilia(ix, x2)).filter(Boolean);
    const p = plano(t), etapas = L.etapasDeTexto(t);
    const codigos = [...t.matchAll(/(?<![\w.])[A-Za-z]{0,3}\d{5,10}[A-Za-z]?(?![\w.])/g)].map((m) => m[0].toUpperCase());
    const previos = { lectura: lo.lectura, noEncontrados: lo.noEnc || [], ocultos: lo.ocultos || [] };
    const RE_QUITAR = /\b(quit\w*|sac\w*|elimin\w*|retir\w*|excep\w*|menos|sin)\b/g;
    if (RE_QUITAR.test(p)) {
      const nombre = codigos.length ? '' : nombreConsulta(p.replace(RE_QUITAR, ' '));
      const porNombre2 = pareceNombre(nombre) ? new Set(D.buscarProducto(ix, nombre, { limite: 400 }).filter((h) => h.todos).map((h) => h.linaje)) : null;
      if (!codigos.length && !etapas.length && !porNombre2) return null;
      const fuera = actuales.filter((r) => (!codigos.length || codigos.some((c) => r.rmd === c || r.materiales.includes(c) || r.ops.some((o) => o.lote === c || o.orden === c)))
        && (!etapas.length || etapas.includes(r.etapa)) && (!porNombre2 || porNombre2.has(r.linaje)));
      if (!fuera.length) return responder(paso, `No encontré eso en la lista.\n\n${preguntaActual()}`, d);
      const quedan = actuales.filter((r) => !fuera.includes(r));
      if (!quedan.length && !previos.noEncontrados.length && !previos.ocultos.length) return responderMenu('otra', 'Quité todo de la lista.');
      return responderLote(quedan, { ...previos, notas: [`Quité ${fuera.length === 1 ? 'uno' : fuera.length} de la lista.`] });
    }
    const ped = L.partirPedido(t.replace(/^\s*(agreg\w*|a[nñ]ad\w*|suma\w*|incluy\w*|tambi[eé]n)\s*/i, ''), ix);
    if (/\b(agreg\w*|anad\w*|suma\w*|incluy\w*|tambien)\b/.test(p) || ped.items.some((it) => it.codigos.length)) {
      const r = L.resolverPedido(ix, ped);
      if (!r.familias.length && !r.noEncontrados.length && !r.ocultos.length) return null;
      const nuevos = r.familias.filter((f) => !actuales.some((a) => a.linaje === f.linaje));
      return responderLote([...actuales, ...nuevos], {
        lectura: lo.lectura, noEncontrados: [...previos.noEncontrados, ...r.noEncontrados], ocultos: [...previos.ocultos, ...r.ocultos],
        notas: [nuevos.length ? `Agregué ${nuevos.length === 1 ? 'uno' : nuevos.length} a la lista.` : 'No agregué nada nuevo.', ...r.notas],
      });
    }
    return null;
  };

  // Lo que se eligió en una ficha: el pedido sigue con ese RMD.
  const hacerAccion = async (clave, base) => {
    if (clave === 'lista') return repetirLista(d.volver);
    if (clave === 'presentaciones') return explorarTexto(D.nombreBase((d.fam || {}).desc));
    if (clave === 'sap') return avanzar({ ...base, flujo: 'lectura', lectura: 'estado', enSap: true });
    return arrancar(clave, {}, base);
  };

  // Un pedido que no se puede atender solo (en curso, suspendido): se pasa al analista con lo que se quiere.
  const pasarConsulta = (o) => {
    const f = o.fam || {};
    const que = o.flujo === 'cambio' ? `Cambio en el ${donde(o)}:\n${gruposDe(o).map((g) => `- ${lineaGrupo(g)}`).join('\n')}` : `Solicita ${o.lectura === 'pdf' ? 'el PDF del master' : 'la plantilla para Producción'} del ${donde(o)}.`;
    const estado = f.ingresada ? `Tiene la v${f.ingresada} Ingresada en curso (${f.etiqueta}).` : f.suspendida ? `Está Suspendido (v${f.suspendida}).` : '';
    return registrarYCerrar({ flujo: 'consulta', tema: o.flujo === 'cambio' ? 3 : 4, titulo: o.flujo === 'cambio' ? gruposDe(o).map(tituloGrupo).join(' · ') : LECTURAS[o.lectura].titulo, op: o.op || '', material: o.material, rmd: o.rmd || '', etapa: o.etapa, fam: o.fam, resuelto: o.resuelto, descripcion: [que, estado].filter(Boolean).join('\n') });
  };

  const ubicacionActual = () => (tieneUbicacion(d)
    ? { op: d.op, material: d.material, rmd: d.rmd, etapa: d.etapa, fam: d.fam, opInfo: d.opInfo, opcEtapas: d.opcEtapas, resuelto: d.resuelto } : {});

  const arrancar = async (intencion, xx = {}, base = {}) => {
    if (intencion === 'mis') return responder('menu', `${await textoMisSolicitudes(quien.contacto)}\n\n0. Volver al menú`, {});
    if (intencion === 'faq') return responder('faq', `${lista('Preguntas frecuentes:', FAQ_MENU.map((f) => f.p))}\n\nTambién puede escribir su pregunta con sus palabras.`, {});
    if (intencion === 'ayuda') return responder('menu', AYUDA, {});
    if (intencion === 'buscar') return responder('buscar', `${PREGUNTA.buscar}\n\n0. Volver al menú`, {});
    if (intencion === 'explorar' || intencion === 'ordenes') {
      const nombre = nombreDelMensaje(await datos(), t), etapas = L.etapasDeTexto(t);
      if (intencion === 'ordenes') return responderOrdenes({ etapas, texto: nombre });
      return nombre ? explorarTexto(nombre, { etapas, planta: plantaDe(t) }) : excel || /\btodos?\b/.test(plano(t)) ? responderTodo() : arrancar('buscar');
    }
    // «Habilitar el paso a texto para ingresar…»: el tipo de dato es contenido del RMD.
    if (intencion === 'habilitar' && xx.tipoDato && !xx.que && !xx.predNum) {
      return arrancar('consulta', { ...xx, corregido: `${xx.corregido || ''} rango` }, { ...base, descripcion: t.slice(0, 2000) });
    }
    // «No se activa el 4.4.18»: primero se ve la causa en SAP; ya con ella se pide el arreglo.
    if (intencion === 'habilitar' && xx.noActiva && !xx.que && !xx.predNum) return arrancar('paso', xx, base);
    const [d0, introFlujo] = FLUJOS[intencion] || FLUJOS.consulta;
    const varios = d0.flujo === 'cambio' ? partirCambios(t) : [];
    const introBase = varios.length ? `Entendí ${varios.length} cambios para el mismo RMD.` : introFlujo;
    const traeUbic = Boolean(xx.lote || xx.material || xx.rmd || (xx.sueltos && xx.sueltos.length));
    let o = { ...d0, ...(traeUbic ? {} : base) };
    // El mismo RMD de antes: si lo dice («el mismo lote») o si acaba de ver su estado.
    if (!traeUbic && !tieneUbicacion(o) && ctx && (RE_MISMO.test(xx.corregido || '') || paso === 'trasEstado' || (xx.numeros || []).some((n) => (ctx.pasos || []).includes(n)))) o = { ...o, ...ubicDeCtx(ctx) };
    if (xx.sueltos && xx.sueltos.length && !xx.lote && !xx.material && !xx.rmd) {
      const c = await clasificar(xx.sueltos);
      xx = { ...xx, lote: c.op, material: c.material, rmd: c.rmd };
      if (c.dudas.length && !c.op && !c.material && !c.rmd) {
        return responder('queEsNumero', PREGUNTA.queEsNumero(c.dudas[0]), { ...absorber(o, { ...xx, sueltos: [] }), numDuda: c.dudas[0] });
      }
    }
    o = absorber(o, xx);
    if (varios.length) o = conGrupos(sinGrupo(o), varios);
    if (o.lectura === 'estado' && RE_EN_SAP.test(xx.corregido || '')) o.enSap = true;
    if (intencion === 'consulta') {
      // Un mensaje que ya cuenta el problema es la consulta (no se vuelve a pedir); el tema sale de sus palabras.
      o.tema = o.tema ?? temaDe(xx.corregido);
      if (!o.descripcion && t.length >= 25 && t.split(/\s+/).length >= 5 && !soloPideConsultar(plano(t))) o.descripcion = t.slice(0, 2000);
      o.contenido = Boolean(o.descripcion) && esContenido(xx.corregido);
    }
    if (!tieneUbicacion(o)) {
      // El producto por su nombre en el mismo mensaje («plantilla de paracetamol, envase»).
      const nombre = nombreDelMensaje(await datos(), t), etapas = L.etapasDeTexto(t);
      const planta = plantaDe(t);
      const r = nombre ? await buscarPorNombre(nombre, etapas, planta) : null;
      // «el espesor de ibuprofeno»: el producto no es parte del parámetro.
      if (o.nombres) o.nombres = o.nombres.map((n) => n.replace(/ de(?:l| la)? (\S+)$/, (m, w) => (nombre.split(' ').includes(w) ? '' : m)));
      if (r && r.total && r.exacto) return o.lectura === 'estado' ? explorarTexto(nombre, { etapas, planta }) : elegirEnLista(r, o, nombre, introBase, r.sinEtapa || r.sinPlanta ? {} : { etapas, planta });
    }
    return avanzar(o, introBase);
  };

  // Rango, texto, paso nuevo…: se dice al momento por dónde va y se ofrece la plantilla de ese RMD.
  const porBorrador = (o) => responder('porBorrador', textoPorBorrador(o), o);
  const textoPorBorrador = (o) => lista(`${PREGUNTA.porBorrador}\n¿Cómo seguimos${tieneUbicacion(o) ? ` con el ${donde(o)}` : ''}?`, ['Pedir la plantilla para proponer el cambio', 'Enviárselo al analista']);

  // Una solicitud a la que le falta un dato: se corrige aquí y se vuelve a pedir, sin pasar por el analista.
  const pedirDato = (o) => {
    const i = o.corr.findIndex((c) => c.error), c = o.corr[i];
    if (i < 0) {
      const { corr, ...resto } = o;
      if (o.lectura === 'paso') return registrarYCerrar({ ...resto, nums: corr.map((y) => y.numero).filter(Boolean), nombres: corr.map((y) => y.nombre).filter(Boolean) });
      return avanzar(conGrupos({ ...resto, flujo: 'cambio' }, corr.map(grupoDeCambio)), 'Corregido.');
    }
    return responder('corregirDato', textoDato(c), o);
  };
  const textoDato = (c) => {
    const pred = c.campo === 'predecesor_numero', ops = c.opciones || [], paso2 = c.numero || `«${c.nombre}»`;
    const que = pred ? `¿Desde qué paso se debe poder registrar el ${paso2}?` : `¿Cuál es el paso${c.accion === 'configurar_decimal' ? ` que va con ${c.decimal} ${c.decimal === 1 ? 'decimal' : 'decimales'}` : ''}?`;
    const cabeza = `${c.error.replace(/^./, (y) => y.toUpperCase())}. ${que}`;
    return ops.length ? lista(`${cabeza} Elija uno o escriba su número del registro.`, ops.map((o) => `${o.num} ${o.texto}`.trim())) : `${cabeza} Escriba su número como aparece en el registro, por ejemplo 4.4.11.\n\n0. Volver al menú`;
  };
  const retomar = async (s, x) => { // x: lo que escribió, sin el «corregir 12»
    const accion = ((s.cambios || [])[0] || {}).accion, lectura = Object.keys(LECTURAS).find((y) => LECTURAS[y].accion === accion);
    const o = { ...(lectura ? { flujo: 'lectura', lectura } : { flujo: 'cambio' }), deSol: s.id };
    const ubic = { op: s.op_lote || '', material: s.op_lote ? undefined : s.material || undefined, rmd: s.op_lote ? '' : s.rmd || '', etapa: s.etapa || '' };
    if ((s.cambios || []).some((c) => c.error)) {
      const corr = s.cambios, i = corr.findIndex((c) => c.error);
      return x.numeros.length || x.predNum ? ponerDato({ ...o, ...ubic, corr }, i, numerosDato(x)) : pedirDato({ ...o, ...ubic, corr });
    }
    // Lo que no cuadró fue dónde: con otra etapa se busca igual; si no, se pide de nuevo el lote o el material.
    const pasos = lectura === 'paso' ? { nums: s.cambios.map((c) => c.numero).filter(Boolean), nombres: s.cambios.map((c) => c.nombre).filter(Boolean) } : {};
    let nuevo = { ...o, ...pasos };
    if (!lectura) nuevo = conGrupos(nuevo, (s.cambios || []).map(grupoDeCambio));
    const y = { ...x, numeros: [], parametros: [], predNum: '', que: '', decimal: null };
    if (x.sueltos.length && !x.lote && !x.material && !x.rmd) { const c = await clasificar(x.sueltos); Object.assign(y, { lote: c.op || (c.material || c.rmd ? '' : c.dudas[0]), material: c.material, rmd: c.rmd }); }
    if (y.lote || y.material || y.rmd) return avanzar(absorber(y.etapa ? nuevo : { ...nuevo, etapa: ubic.etapa }, y));
    if (y.etapa && y.etapa !== ubic.etapa) return avanzar({ ...nuevo, ...ubic, etapa: y.etapa });
    return avanzar(nuevo, `No lo pude ubicar en SAP: ${motivoSimple(s.resultado) || 'el lote, el material o la etapa no coinciden'}.`);
  };
  // El número correcto (o varios, si el nombre estaba en más de un paso y se quieren todos).
  const numerosDato = (y) => (y.numeros.length ? y.numeros : [y.predNum].filter(Boolean));
  const ponerDato = (o, i, nums) => {
    const { error, campo, opciones, nombre, ...c } = o.corr[i];
    const nuevos = campo === 'predecesor_numero' ? [{ ...c, ...(nombre ? { nombre } : {}), predecesor_numero: nums[0] }] : nums.map((numero) => ({ ...c, numero }));
    return pedirDato({ ...o, corr: [...o.corr.slice(0, i), ...nuevos, ...o.corr.slice(i + 1)] });
  };

  const preguntaActual = () => {
    const fijas = {
      material: PREGUNTA.material, opNumero: PREGUNTA.opNumero, numeros: PREGUNTA.numeros, predNum: PREGUNTA.predNum, decimales: PREGUNTA.decimales,
      opConsulta: PREGUNTA.opConsulta, descripcion: PREGUNTA.descripcion(d), otroCambio: PREGUNTA.otroCambio,
    };
    if (fijas[paso]) return fijas[paso];
    if (paso === 'que') return PREGUNTA.que(itemsDe(d));
    if (paso === 'buscar') return `${PREGUNTA.buscar}\n\n0. Volver al menú`;
    if (paso === 'explorar') return `Escriba el número del RMD para ver su ficha (1 a ${(d.l || []).length})${(d.lp || []).length >= 2 ? `, ${d.l.length + 1} para pedir las plantillas,` : ''} o lo que necesite.\n\n0. Volver al menú`;
    if (paso === 'lote') return lista('¿Qué hago con la lista?', ((d.lote || {}).ops || []).map((o) => o[1]), 'Cancelar');
    if (paso === 'plantillaEnCurso') return textoEnCurso(d);
    if (paso === 'sinVersion') return textoSinVersion(d, d.nOtros);
    if (paso === 'etapa') return lista('¿De qué etapa es el RMD?', d.opcEtapas || ETAPAS);
    if (paso === 'ubicar') return lista('¿Cómo ubico el RMD?', opcionesUbicar(d, ctx).map((o) => o[1]));
    if (paso === 'queNecesita') return queNecesitaTexto(d);
    if (paso === 'faqAccion') return lista('', [(OPCIONES_MENU.find((o) => o[0] === d.accion) || OPCIONES_MENU[0])[1]]).replace(/^\n/, '');
    if (paso === 'confirmar') return `Resumen:\n${resumen(d)}\n\n${confirmarTexto(d)}`;
    if (paso === 'trasEstado') return lista(d.fam ? '¿Necesita algo más de este RMD?' : '¿Necesita algo de alguno?', (d.opcTras || ACCIONES_VARIOS).map((a) => a[1]));
    if (paso === 'faq') return lista('Preguntas frecuentes:', FAQ_MENU.map((f) => f.p));
    if (paso === 'queEsNumero') return PREGUNTA.queEsNumero(d.numDuda || '');
    if (paso === 'pasarAnalista') return PREGUNTA.pasarAnalista;
    if (paso === 'porBorrador') return textoPorBorrador(d);
    if (paso === 'corregirDato') return textoDato(d.corr.find((c) => c.error));
    if (paso === 'otroCambio') return PREGUNTA.otroCambio;
    if (paso === 'elegirProducto') return `Escriba el número del RMD (1 a ${(d.opcProd || []).length})${(d.lp || []).length >= 2 ? ` o ${d.opcProd.length + 1} para pedir${d.lectura === 'pdf' ? ' todos los PDF' : ' todas las plantillas'}` : ''}.\n\n0. Ninguno, volver al menú`;
    return menu(quien, 'menu');
  };

  // Respuesta a una pregunta escrita (preguntas frecuentes y glosario).
  const responderDuda = async (r, volverA = null) => {
    const accion = ['estado', 'flujo'].includes(r.accion) ? 'buscar' : r.accion;
    const ofrece = accion ? OPCIONES_MENU.find((o) => o[0] === accion) : null;
    if (volverA) return responder(paso, `${r.respuesta}\n\n${volverA}`, d);
    const cola = ofrece ? lista('', [ofrece[1]]).replace(/^\n/, '') : '0. Volver al menú';
    return responder(ofrece ? 'faqAccion' : 'menu', `${r.respuesta}\n\n${cola}`, ofrece ? { accion: ofrece[0] } : {});
  };

  const flujoActual = d.lectura === 'estado' ? (d.enfoque === 'flujo' ? 'flujo' : 'estado') : d.lectura || (d.accion === 'configurar_decimal' ? 'decimales' : d.accion) || d.flujo;
  // Otro pedido escrito completo mientras se llenaba uno («¿quién tiene el RMD 22…?» cuando se le pedía la etapa de una plantilla).
  const otroPedido = () => d.flujo !== 'consulta' && x.puntaje >= 4 && FLUJOS[x.intencion] !== undefined && x.intencion !== flujoActual;

  // Mensaje que no encaja con la pregunta del paso: un pedido nuevo, una duda o, si no, se repregunta.
  const noEncaja = async (motivo = 'Disculpe, no le entendí.') => {
    // Una duda escrita como pregunta y sin datos de un RMD («¿qué es la vigente?»): se responde y se sigue donde estaba.
    if (x.pregunta && !(x.lote || x.material || x.rmd || (x.sueltos && x.sueltos.length)) && !x.numeros.length) {
      const r = responderPregunta(t);
      if (r && r.puntaje >= 6) return responderDuda(r, preguntaActual());
    }
    if (x.cc && !x.numeros.length && (!x.intencion || CON_CC.includes(x.intencion))) return responderCc(x.cc);
    if (x.intencion && x.puntaje >= 4 && x.intencion !== flujoActual && (FLUJOS[x.intencion] !== undefined || x.intencion === 'explorar' || x.intencion === 'ordenes')) {
      const base = x.lote || x.material || x.rmd || (x.sueltos && x.sueltos.length) ? {} : ubicacionActual();
      return arrancar(x.intencion, x, base);
    }
    if (x.intencion === 'mis' || x.intencion === 'faq') return arrancar(x.intencion, x);
    if (x.pregunta || t.split(/\s+/).length >= 3) {
      const r = responderPregunta(t);
      if (r) return responderDuda(r, preguntaActual());
    }
    if (paso === 'confirmar') return responderConfirmar(d, motivo);
    return responder(paso, `${motivo}\n\n${preguntaActual()}`, d);
  };

  // ---- comandos que valen en cualquier momento ----
  if (t === '0' || /^(menu|menú|inicio|reiniciar|volver|volver al menu|volver al menú)$/i.test(t)) return responderMenu();
  if (paso !== 'descripcion') {
    if (x.intencion === 'cancelar_sol' && x.idSolicitud) return responder('menu', `${await cancelarSolicitud(quien, x.idSolicitud)}\n\n0. Volver al menú`, {});
    if (x.intencion === 'repetir' && x.idSolicitud) {
      const r = await repetirSolicitud(quien, x.idSolicitud);
      return responder('menu', `${r.texto}\n\n0. Volver al menú`, {}, r.solicitud ? [r.solicitud] : []);
    }
    if (x.intencion === 'cancelar_sol' || x.intencion === 'repetir') {
      return responder('menu', `${await textoMisSolicitudes(quien.contacto)}\n\nIndique el número, por ejemplo «${x.intencion === 'repetir' ? 'repetir' : 'cancelar'} 12».\n0. Volver al menú`, {});
    }
    if (x.abortar && paso !== 'menu') return responderMenu('otra', 'De acuerdo, lo dejamos ahí.');
    if (x.intencion === 'ayuda' && !elegir(t, 99)) return arrancar('ayuda');
  }

  // ---- el dato que faltaba: «corregir 12», «corregir 12: 4.4.12» o, sin más, el número del paso ----
  const corrige = paso !== 'descripcion' && t.match(/^corregir(?: la)?(?: solicitud)?\s*#?\s*(\d{1,7})(?![\d.])/i);
  const suelto = !corrige && paso === 'menu' && !x.intencion && (x.numeros.length || x.predNum) && !x.lote && !x.material && !x.rmd && !x.sueltos.length;
  if (corrige || suelto) {
    const s = corrige ? (await sb(`chatbot_solicitudes?id=eq.${enc(corrige[1])}&contacto=eq.${enc(quien.contacto)}&select=*`))[0]
      : ((await sb(`chatbot_solicitudes?contacto=eq.${enc(quien.contacto)}&estado=eq.corregir&select=*&order=id.desc&limit=1`)) || []).find((y) => (y.cambios || []).some((c) => c.error));
    if (s && s.estado === 'corregir') return retomar(s, corrige ? entender(t.slice(corrige[0].length)) : x);
    if (corrige) return responder('menu', `${s ? `La solicitud #${s.id} no necesita correcciones (${etiquetaEstado(s)}).` : `No encuentro la solicitud #${corrige[1]} entre las suyas.`}\n\n0. Volver al menú`, {});
  }

  // ---- lo que le escribe al analista sobre una solicitud que ya tiene ----
  const alAnalista = async (id, dicho) => {
    const r = await escribirAlAnalista(quien, id, dicho);
    return responder('menu', `${r.error || `Se lo envié al analista (solicitud #${id}). Le responderá por aquí.`}\n\n0. Volver al menú`, {}, [r.solicitud]);
  };
  if (paso === 'escribir') return x.abortar && t.length < 30 ? responderMenu('otra', 'De acuerdo, lo dejamos ahí.') : alAnalista(d.contesta, t);
  const escribe = paso !== 'descripcion' && t.match(RE_ESCRIBIR);
  if (escribe) return escribe[2] ? alAnalista(Number(escribe[1]), escribe[2]) : responder('escribir', `¿Qué le digo al analista sobre la solicitud #${escribe[1]}?\n\n0. Volver al menú`, { contesta: Number(escribe[1]) });
  if (paso === 'contestar') {
    const n = elegir(t, 2);
    if (n === 1 || (!n && x.si && !x.no)) return alAnalista(d.contesta, d.textoLibre);
    // No era para el analista: se atiende lo que escribió y no se le vuelve a preguntar por esa solicitud.
    aparte = d.contesta;
    await guardar(quien.contacto, { paso: 'menu', d: {}, ctx, aparte });
    return atender(quien, n === 2 || (x.no && t.length < 30) ? d.textoLibre : t);
  }

  // ---- texto libre de la consulta para el analista ----
  if (paso === 'descripcion') {
    if (x.abortar && t.length < 30) return responderMenu('otra', 'De acuerdo, lo dejamos ahí.');
    if (t.length < 10) return responder(paso, `Por favor, deme un poco más de detalle.\n\n${PREGUNTA.descripcion(d)}`);
    let o = { ...d, descripcion: t.slice(0, 2000), tema: d.tema ?? temaDe(x.corregido), contenido: esContenido(x.corregido) };
    if (!tieneUbicacion(o)) {
      const c = x.lote || x.material || x.rmd ? { op: x.lote, material: x.material, rmd: x.rmd } : x.sueltos.length ? await clasificar(x.sueltos) : {};
      o = absorber(o, { ...x, lote: c.op, material: c.material, rmd: c.rmd }, { soloUbicacion: true });
    }
    return avanzar(o);
  }

  // ---- saludos, agradecimientos y despedidas ----
  const sinPedido = !x.intencion && !x.numeros.length && !x.lote && !x.material && !x.rmd && !x.sueltos.length && !x.etapa;
  if (x.gracias && sinPedido) return responder('menu', 'Con mucho gusto. Si necesita algo más, aquí estoy.\n\n0. Volver al menú', {});
  if (x.despedida && sinPedido) return responder('menu', 'Hasta luego, que tenga un buen día.', {});
  const presenta = /^(hola |buen[oa]s? \w+ )?(soy|le saluda|le escribe|habla) /.test(x.corregido) && (!x.intencion || x.intencion === 'flujo') && !x.numeros.length && !x.lote && !x.material && !x.rmd && !x.sueltos.length;
  if ((x.saludo && sinPedido) || presenta || !t) return responderMenu('saludo');
  if (x.abortar && sinPedido) return responderMenu('otra', 'No hay ningún pedido a medias.');

  const k = (n) => elegir(t, n);
  // Un mensaje que solo acota lo que se está viendo («solo envase», «los suspendidos», «planta Lima», «y el de acondicionado»).
  const acotado = { etapas: L.etapasDeTexto(t), planta: plantaDe(t) || plantaSola(t), situacion: situacionDe(x.corregido) };
  acotado.solo = Boolean((acotado.etapas.length || acotado.planta || acotado.situacion) && (!x.intencion || CON_CC.includes(x.intencion)) && !x.cc && !x.numeros.length
    && !(x.lote || x.material || x.rmd || x.sueltos.length) && (plantaSola(t) || !pareceNombre(nombreConsulta(t))));

  switch (paso) {
    case 'menu': {
      const n = k(OPCIONES_MENU.length);
      if (n) return arrancar(OPCIONES_MENU[n - 1][0]);
      // El analista le contestó y la dejó abierta: lo que escribe sin pedir nada concreto puede ser para el analista.
      const s = x.intencion ? null : (await misSolicitudes(quien.contacto, 8)).find((y) => y.respuesta_analista && ['nueva', 'revisar'].includes(y.estado) && y.id !== aparte);
      if (s) return responder('contestar', lista(`¿Es para el analista, sobre su solicitud #${s.id} (${s.resumen})?`, ['Sí, enviárselo', 'No, es otra cosa']), { contesta: s.id, textoLibre: t });
      return libre();
    }
    case 'faq': {
      const n = k(FAQ_MENU.length);
      if (n) return responder('faq', `${FAQ_MENU[n - 1].r}\n\nSi tiene otra pregunta, escriba su número (1-${FAQ_MENU.length}) o escríbala con sus palabras.\n0. Volver al menú`);
      return libre();
    }
    case 'buscar': {
      if (x.intencion && x.puntaje >= 5 && !CON_CC.includes(x.intencion)) return libre();
      if (x.cc) return responderCc(x.cc);
      if (x.lote || x.material || x.rmd || x.sueltos.length) return libre();
      const f = await filtroDelMensaje();
      if (f) return explorarFiltro(f);
      const nombre = nombreConsulta(t);
      return /[a-z0-9ñ]{3,}/.test(nombre) ? explorarTexto(nombre, { etapas: L.etapasDeTexto(t), planta: plantaDe(t) }) : noEncaja();
    }
    case 'explorar': {
      const l = d.l || [], n = k(l.length + ((d.lp || []).length >= 2 ? 1 : 0));
      if (n && n <= l.length) return verFicha(l[n - 1], { volver: d.origen });
      const delista = async (ids, filtro = () => true) => {
        const ix = await datos();
        return ids.map((x2) => ix && D.resumenFamilia(ix, x2)).filter((r) => r && r.visible && filtro(r));
      };
      if (n) return responderLote(await delista(d.lp));
      // «las plantillas de envase», «todas las plantillas»: de los RMD de la lista.
      const doc = ['plantilla', 'pdf'].includes(x.intencion) && !(x.lote || x.material || x.rmd || x.sueltos.length) && !pareceNombre(nombreConsulta(t));
      if (doc && l.length) {
        const etapas = L.etapasDeTexto(t);
        const fams = await delista(l, (r) => !etapas.length || etapas.includes(r.etapa));
        if (fams.length) return responderLote(fams, { lectura: x.intencion });
      }
      // «solo envase», «los suspendidos», «planta Lima»: la misma lista, acotada.
      const { etapas, planta, situacion } = acotado, or = d.origen || {};
      // «qué falta autorizar en Lima» pregunta por todo SAP, no por la lista que se está viendo.
      const general = acotado.solo && situacion && RE_GENERAL.test(x.corregido) && !/^(y|solo|de es[ot]\w*|entre es[ot]\w*)\b/.test(plano(t)) ? await filtroDelMensaje() : null;
      if (general) return explorarFiltro(general);
      if (acotado.solo) {
        if (or.tipo === 'ordenes') return responderOrdenes({ ...or, etapas });
        if (or.tipo === 'nombre' || or.tipo === 'filtro') {
          return explorarFiltro({ ...or, texto: or.tipo === 'nombre' ? or.q : or.texto, etapas: etapas.length ? etapas : or.etapas || [], planta: planta || or.planta || '', situacion: situacion || or.situacion || '' });
        }
        const S = D.SITUACIONES[situacion];
        const fams = await delista(l, (r) => (!etapas.length || etapas.includes(r.etapa)) && (!planta || r.planta === planta) && (!S || S.de(r)));
        if (fams.length) return responderLista(fams, { titulo: `${cuentasTexto(D.cuentasDe(fams), fams.length)}.` });
        const que = [S && S.texto, etapas.length && `de ${unir(etapas)}`, planta && `de la planta ${planta}`].filter(Boolean).join(' ');
        return responder(paso, `En esta lista no hay RMD ${que}.\n\n${preguntaActual()}`, d);
      }
      return libre();
    }
    case 'lote': {
      const ops = (d.lote || {}).ops || [];
      const n = k(ops.length);
      if (n) return pedirLote(ops[n - 1][0]);
      if (x.si && ops.length) return pedirLote(ops[0][0]);
      return (await editarLote()) || (x.intencion && x.puntaje >= 5 && x.intencion !== 'plantilla' ? libre() : noEncaja());
    }
    case 'plantillaEnCurso': {
      const n = k(2);
      if (n === 1 || x.si) return avanzar({ ...d, enCursoOk: true });
      if (n === 2) return pasarConsulta(d);
      return noEncaja();
    }
    case 'sinVersion': {
      const falta = motivoSinVersion(d) === 'necesitaLote', n = k(falta || d.nOtros > 1 ? 2 : 1);
      if (falta && n === 1) return responder('opNumero', PREGUNTA.opNumero, { ...d, fam: undefined, resuelto: undefined });
      if (n === (falta ? 2 : 1)) return pasarConsulta(d);
      if (n === 2) return explorarTexto(D.nombreBase(d.fam.desc));
      return ubicacionOEncaja();
    }
    case 'porBorrador': {
      const n = k(2);
      if (n === 1 || x.si) return avanzar({ ...FLUJOS.plantilla[0], op: d.op || '', material: d.material, rmd: d.rmd || '', etapa: d.etapa || '', fam: d.fam, resuelto: d.resuelto });
      if (n === 2 || /\banalista\b/.test(x.corregido)) return avanzar({ ...d, contenido: false });
      return ubicacionOEncaja();
    }
    case 'corregirDato': {
      const i = d.corr.findIndex((c) => c.error), ops = d.corr[i].opciones || [], n = k(ops.length);
      if (n) return ponerDato(d, i, [ops[n - 1].num]);
      return (x.numeros.length || x.predNum) && (!x.intencion || x.puntaje < 5) ? ponerDato(d, i, numerosDato(x)) : noEncaja();
    }
    case 'faqAccion': {
      if (k(1) || x.si) return arrancar(d.accion);
      return libre();
    }
    case 'ubicar': {
      const claves = d.opcUbicar || opcionesUbicar(d, ctx).map((o) => o[0]);
      const n = k(claves.length);
      const clave = n ? claves[n - 1] : (ctx && (RE_MISMO.test(x.corregido) || x.si) ? 'ctx' : null);
      if (clave === 'ctx' && ctx) return avanzar({ ...d, ...ubicDeCtx(ctx), etapa: d.etapa || ctx.etapa });
      if (clave === 'lote') return responder('opNumero', PREGUNTA.opNumero, { ...d, material: undefined });
      if (clave === 'material') return responder('material', PREGUNTA.material, { ...d, op: '' });
      return ubicacionLibre();
    }
    case 'opNumero': {
      const v = x.lote || (x.sueltos[0]) || (t.match(/([A-Za-z0-9-]{3,15})\s*$/) || [])[1];
      if (v && LOTE.test(v) && /\d/.test(v) && !(x.intencion && x.puntaje >= 5 && !x.lote)) {
        return avanzar(absorber({ ...d, op: v.toUpperCase(), rmd: '' }, { ...x, lote: '', sueltos: [] }));
      }
      return ubicacionLibre();
    }
    case 'material': {
      if (x.material || x.lote || x.rmd) return avanzar(absorber(d, x));
      if (MATERIAL.test(t) && /\d/.test(t)) return avanzar({ ...d, op: '', rmd: '', material: t.toUpperCase() });
      if (/[a-zñ]{3,}/i.test(t) && !(x.intencion && x.puntaje >= 5)) return buscarYElegir(t);
      return noEncaja();
    }
    case 'elegirProducto': {
      const opciones = d.opcProd || [];
      const todas = (d.lp || []).length >= 2;
      const n = k(opciones.length + (todas ? 1 : 0));
      if (n > opciones.length) {
        const ix = await datos();
        return responderLote(d.lp.map((x2) => ix && D.resumenFamilia(ix, x2)).filter((r) => r && r.visible), { lectura: d.lectura || 'plantilla' });
      }
      // «acondicionado», «los de Lima»: entre los que se muestran (si la lista salió de un nombre, se vuelve a buscar más abajo).
      const deEtapas = L.etapasDeTexto(t);
      const quedan = n || x.intencion || d.buscado || !(deEtapas.length || acotado.planta) ? []
        : opciones.filter((f) => (!deEtapas.length || deEtapas.includes(f.etapa)) && (!acotado.planta || f.planta === acotado.planta));
      if (quedan.length > 1 && quedan.length < opciones.length) {
        const ix = await datos(), fams = quedan.map((f) => ix && D.resumenFamilia(ix, f.linaje)).filter(Boolean);
        if (fams.length) return elegirEnLista({ familias: fams, total: fams.length }, { ...d, opcProd: undefined }, '');
      }
      if (n || quedan.length === 1) {
        const f = n ? opciones[n - 1] : quedan[0];
        const o = { ...d, fam: f, rmd: f.rmd, etapa: f.etapa, opcProd: undefined };
        if (!o.op) o.material = o.material || f.material;
        o.resuelto = claveUbic(o);
        if (!o.flujo) return responder('queNecesita', queNecesitaTexto(o), o);
        return avanzar(o);
      }
      if (!x.intencion) {
        // «acondicionado», «los de Lima», «x 100»: la misma lista, con menos opciones.
        const b = d.buscado || {}, dicho = L.etapasDeTexto(t), etapas = dicho.length ? dicho : b.etapas || [], planta = acotado.planta || b.planta || '';
        const nombre = `${b.nombre} ${nombreConsulta(t)}`.trim(), r = b.nombre ? await buscarPorNombre(nombre, etapas, planta) : null;
        if (r && r.exacto && r.total && (r.sinEtapa || r.sinPlanta)) {
          return responder(paso, `${nombre.toUpperCase()} no tiene RMD ${r.sinPlanta ? `en la planta ${planta}` : `de ${unir(etapas)}`}.\n\n${preguntaActual()}`, d);
        }
        if (r && r.exacto && r.total && r.total < b.total) return elegirEnLista(r, { ...d, opcProd: undefined }, nombre, '', { etapas, planta });
        if (!k(99) && /[a-zñ]{3,}/i.test(t)) return buscarYElegir(t);
      }
      return noEncaja();
    }
    case 'etapa': {
      const opc = d.opcEtapas || ETAPAS;
      const n = k(opc.length);
      const e = n ? opc[n - 1] : x.etapa || etapaDe(t);
      if (!e) return ubicacionOEncaja();
      return avanzar(absorber({ ...d, etapa: e }, { ...x, etapa: '' }));
    }
    case 'numeros': {
      if (!x.numeros.length) {
        if (/^\d{1,3}$/.test(t)) return responder(paso, `Necesito el número completo como aparece en el registro (por ejemplo 4.4.${t}), no solo el orden.\n\n${PREGUNTA.numeros}`);
        const p = plano(t);
        if (/\b(no (lo |la |los |me )?(se|tengo|conozco|acuerdo|recuerdo|figura|aparece)|cual es|donde (lo|esta))\b/.test(p)) {
          return responder(paso, 'El número está al inicio de cada paso en el registro (por ejemplo 4.4.11) y también en el PDF del master. Si no lo encuentra, escriba el nombre del dato o del paso y lo busco en el RMD.');
        }
        const actual = d.accion === 'configurar_decimal' ? 'decimales' : 'habilitar';
        const nombre = x.parametros.length ? x.parametros : t.split(/\s*[,;]\s*|\s+y\s+/i).map((w) => w.replace(/^(el|la|los|las|paso|pasos|item|items|de|del)\s+/i, '').trim().toLowerCase()).filter((w) => /[a-zñ]{3,}/i.test(w)).slice(0, 6);
        if (nombre.length && !(x.lote || x.material || x.rmd || x.sueltos.length || x.pregunta) && (!x.intencion || x.intencion === actual) && t.split(/\s+/).length <= 14) {
          return avanzar(absorber({ ...d, nums: [], nombres: nombre }, { ...x, numeros: [], parametros: nombre }));
        }
        return ubicacionOEncaja();
      }
      return avanzar(absorber(d, x));
    }
    case 'que': {
      const n = k(QUE.length);
      const que = n ? QUE[n - 1][0] : x.que;
      if (!que) return noEncaja();
      return avanzar(absorber({ ...d, que, predNum: que === 'pred' ? (x.predNum || d.predNum || '') : '' }, { ...x, que: '' }));
    }
    case 'predNum': {
      const n = x.predNum || x.numeros[0] || numerosDe(t)[0];
      if (!n) return noEncaja();
      return avanzar({ ...d, que: 'pred', predNum: n });
    }
    case 'decimales': {
      const n = k(DECIMALES.length);
      const dec = n ? DECIMALES[n - 1] : x.decimal ?? (/\b(sin|ningun|cero)\b/.test(x.corregido) ? 0 : null);
      if (dec === null || dec === undefined || Number.isNaN(dec)) return noEncaja();
      return avanzar({ ...d, decimal: dec });
    }
    case 'confirmar': return confirmar();
    case 'otroCambio': {
      const n = k(2);
      const accion = n === 1 ? 'habilitar' : n === 2 ? 'configurar_decimal' : x.intencion === 'decimales' ? 'configurar_decimal' : x.intencion === 'habilitar' ? 'habilitar' : null;
      const varios = n ? [] : partirCambios(t);
      if (varios.length) return avanzar(conGrupos(d, varios));
      if (!accion) {
        // Solo el número de otro paso: el mismo cambio, también en ese.
        const gs = d.grupos || [], ultimo = gs.at(-1);
        if (!x.numeros.length || !ultimo || porNombre(ultimo)) return noEncaja();
        return avanzar({ ...d, ...ultimo, grupos: gs.slice(0, -1), nums: [...new Set([...ultimo.nums, ...x.numeros])] });
      }
      return avanzar(absorber({ ...d, accion }, { ...x, lote: '', material: '', rmd: '', etapa: '' }));
    }
    case 'opConsulta': {
      const n = k(3);
      if (n === 1) return responder('opNumero', PREGUNTA.opNumero, { ...d, material: undefined });
      if (n === 2) return responder('material', PREGUNTA.material, { ...d, op: '' });
      if (n === 3) return avanzar({ ...d, op: '', material: '' });
      if (/^(no|((de|es de|para) )?(ninguno|ninguna|nadie)|((es|en|una duda|es una duda|algo) )?general)\b/.test(x.corregido)) return avanzar({ ...d, op: '', material: '' });
      return ubicacionLibre();
    }
    case 'trasEstado': {
      const acc = d.opcTras || ACCIONES_VARIOS;
      const n = k(acc.length);
      if (n) return hacerAccion(acc[n - 1][0], ubicacionActual());
      // «y el de envase»: el mismo producto, en otra etapa o planta.
      const base = D.nombreBase((d.fam || {}).desc);
      if (acotado.solo && (acotado.etapas.length || acotado.planta) && (!x.pregunta || /^(y|solo)\b/.test(plano(t))) && pareceNombre(base)) return explorarTexto(base, acotado);
      return libre(ubicacionActual());
    }
    case 'queNecesita': {
      const n = k(6);
      const base = ubicacionActual();
      const mapa = [null, 'estado', 'habilitar', 'decimales', 'plantilla', 'pdf', 'consulta'];
      if (n) return arrancar(mapa[n], {}, base);
      return libre(base);
    }
    case 'queEsNumero': {
      const n = k(3);
      const v = d.numDuda;
      const o = { ...d, numDuda: undefined };
      if (n === 1) return d.flujo ? avanzar({ ...o, op: v, material: undefined, rmd: '' }) : mostrarUbicado({ op: v });
      if (n === 2) return d.flujo ? avanzar({ ...o, material: v, op: '', rmd: '' }) : mostrarUbicado({ material: v });
      if (n === 3) return d.flujo ? avanzar({ ...o, rmd: v, op: '', material: undefined }) : mostrarUbicado({ rmd: v });
      return libre();
    }
    case 'pasarAnalista': {
      if (k(1) === 1 || x.si) {
        return registrarYCerrar({ flujo: 'consulta', tema: 4, ...ubicacionDe(d.entendido || {}), op: (d.entendido || {}).lote || '', descripcion: d.textoLibre });
      }
      return k(2) || x.no ? responderMenu() : libre();
    }
    default:
      return responderMenu();
  }

  // ---------------------------------------------------------------- manejo de texto libre

  function queNecesitaTexto(o) {
    return lista(`¿Qué necesita del ${donde(o)}?`, ['Ver su estado (al instante)', 'Habilitar un paso', 'Cambiar los decimales de un dato', 'Pedir la plantilla para Producción', 'Pedir el PDF del master', 'Consulta para el analista']);
  }

  function ubicacionDe(e) {
    return { material: e.material || undefined, rmd: e.rmd || '', etapa: e.etapa || '' };
  }

  async function buscarYElegir(texto) {
    const etapas = d.etapa ? [d.etapa] : L.etapasDeTexto(texto);
    const nombre = nombreDelMensaje(await datos(), texto) || nombreConsulta(texto) || plano(texto);
    const planta = plantaDe(texto);
    if (!d.flujo) return explorarTexto(nombre, { etapas, planta });
    const r = await buscarPorNombre(nombre, etapas, planta);
    if (!r) return responder(paso, 'Para buscar por el nombre del producto necesito los datos de SAP, que ahora no están disponibles. Escriba el código del material, por favor.\n\n0. Volver al menú', d);
    if (!r.total) return responder(paso, `No encontré productos con «${texto.slice(0, 60)}»${d.etapa ? ` en ${d.etapa}` : ''}. Pruebe con otra palabra del nombre o con el código del material.\n\n0. Volver al menú`, d);
    const notas = [...(r.exacto ? [] : [`No encontré «${nombre}» tal cual; lo más parecido es:`]), ];
    const { op, material, rmd, fam, resuelto, ...resto } = d;
    return elegirEnLista(r, { ...resto, op: '' }, r.exacto ? nombre : '', notas.join('\n'), r.sinEtapa || r.sinPlanta ? {} : { etapas, planta });
  }

  // Solo se dio dónde (un lote, un material, un RMD): su ficha al instante; sin datos de SAP, qué se necesita de él.
  async function mostrarUbicado(o0) {
    const rr = await resolver(o0);
    const o = rr.d;
    if (o.oculto && !tieneUbicacion(o)) return responderOculto(o, rr.notas);
    const inst = await estadoAlInstante(o);
    if (inst) return responderEstado(o, inst, rr.notas.filter((n) => !/^Ubiqué la /.test(n)).join('\n'));
    const pre = rr.notas.length ? `${rr.notas.join('\n')}\n\n` : '';
    return responder('queNecesita', `${pre}${queNecesitaTexto(o)}`, o);
  }

  // En un paso que pide la ubicación: lote, material, RMD o nombre del producto escritos de cualquier forma.
  async function ubicacionLibre() {
    if (otroPedido()) return noEncaja();
    if (x.lote || x.material || x.rmd) return avanzar(absorber(d, x));
    if (x.sueltos.length) {
      const c = await clasificar(x.sueltos);
      if (c.op || c.material || c.rmd) return avanzar(absorber(d, { ...x, lote: c.op, material: c.material, rmd: c.rmd }));
      const v = c.dudas[0];
      if (/^\d{6,8}$/.test(v) || /^[A-Z]{1,3}\d/.test(v)) return avanzar(absorber({ ...d, op: v, rmd: '' }, { ...x, sueltos: [] }));
      return responder('queEsNumero', PREGUNTA.queEsNumero(v), { ...d, numDuda: v });
    }
    if (/[a-zñ]{3,}/i.test(t) && !x.intencion && !x.pregunta) return buscarYElegir(t);
    return noEncaja();
  }

  // Si trae la ubicación (por ejemplo corrige el lote mientras se le pide la etapa), se toma; si no, no encaja.
  async function ubicacionOEncaja() {
    if (otroPedido()) return noEncaja();
    if (x.lote || x.material || x.rmd) return avanzar(absorber(d, x));
    return noEncaja();
  }

  async function confirmar() {
    const opc = d.flujo === 'cambio' ? ['si', 'otro', 'corregir'] : ['si', 'corregir'];
    const n = k(opc.length);
    const eleccion = n ? opc[n - 1] : null;
    if (eleccion === 'si' || (!n && x.si && !x.no)) return registrarYCerrar(d);
    if (eleccion === 'otro') {
      const grupos = gruposDe(d);
      return responder('otroCambio', PREGUNTA.otroCambio, { ...sinGrupo(d), grupos });
    }
    if (eleccion === 'corregir') {
      const o = { flujo: d.flujo, accion: d.accion, lectura: d.lectura };
      return avanzar(o, 'De acuerdo, empecemos de nuevo.');
    }
    // Correcciones escritas: «la etapa es envase», «era el lote 2100887», «también el 4.4.12», «mejor 3 decimales».
    if (d.flujo === 'cambio' && !x.lote && !x.material && !x.rmd) {
      // Otro cambio escrito aquí mismo: «también 2 decimales en el 4.4.13.1».
      const varios = partirCambios(t), g = varios.length ? null : grupoDe(t);
      const otro = conItems(g) && (g.accion !== d.accion || (RE_TAMBIEN.test(x.corregido) && definido(g) && !mismo(g, grupoActual(d))));
      if (varios.length || otro) return avanzar(conGrupos(d, varios.length ? varios : [g]), 'Agregado.');
    }
    const o = absorber(d, x);
    if (cambioAlgo(o, d)) {
      if (cambioUbicacion(o, d)) { delete o.fam; delete o.resuelto; }
      return avanzar(o, 'Corregido.');
    }
    if (x.no) return responderConfirmar(d, '¿Qué desea corregir? Escríbalo, por ejemplo «la etapa es envase» o «el paso es 4.4.12».', 'O confirme el pedido tal como está:');
    return noEncaja();
  }

  // Texto libre fuera de una pregunta concreta (menú, después de una respuesta): un pedido, una duda, un dato o el analista.
  async function libre(base = {}) {
    const conDatos = Boolean(x.lote || x.material || x.rmd || x.sueltos.length);
    if (x.cc && !x.numeros.length && (!x.intencion || CON_CC.includes(x.intencion))) return responderCc(x.cc);
    // Varios RMD en un mensaje: una lista o tabla pegada, o un producto en varias etapas o presentaciones.
    const esDoc = x.intencion === 'plantilla' || x.intencion === 'pdf';
    if (esDoc || (t.includes('\n') && (!x.intencion || CON_CC.includes(x.intencion)))) {
      const ix = await datos();
      const pedido = ix ? L.esPedidoLote(t, ix) : null;
      const r = pedido ? L.resolverPedido(ix, pedido) : null;
      if (r && esDoc) return responderLote(r.familias, { ...r, lectura: x.intencion });
      if (r && r.familias.length) {
        const faltan = [...r.noEncontrados.map((y) => y.texto), ...r.ocultos];
        return responderLista(r.familias, {
          titulo: `${cuentasTexto(D.cuentasDe(r.familias), r.familias.length)}.`, notas: [...r.notas, ...(faltan.length ? [`No encontré: ${faltan.join('; ')}.`] : [])],
        });
      }
    }
    if (!conDatos && !x.numeros.length && (!x.intencion || CON_CC.includes(x.intencion))) {
      const f = await filtroDelMensaje();
      if (f) return explorarFiltro(f);
    }
    if (x.intencion === 'ordenes' || (x.intencion === 'explorar' && !conDatos)) return arrancar(x.intencion, x);
    if (x.intencion && FLUJOS[x.intencion] !== undefined && (x.puntaje >= 4 || !x.pregunta)) {
      // Una duda escrita como pregunta, sin datos de un RMD («¿qué pasos no llevan predecesor?»): se responde.
      if (x.pregunta && !conDatos && !x.numeros.length && !(x.intencion === 'estado' && await hayProducto(t))) {
        const r = responderPregunta(t);
        if (r && r.puntaje >= 6) return responderDuda(r);
      }
      return arrancar(x.intencion, x, conDatos ? {} : base);
    }
    if (x.intencion === 'mis' || x.intencion === 'faq' || x.intencion === 'ayuda') return arrancar(x.intencion, x);
    // El nombre de un producto que existe: todos sus RMD.
    const nombre = nombreDelMensaje(await datos(), t), etapas = L.etapasDeTexto(t), planta = plantaDe(t);
    const b = !conDatos && pareceNombre(nombre) ? await buscarPorNombre(nombre, etapas, planta) : null;
    const esProducto = Boolean(b && b.total && b.exacto);
    if (excel && !x.pregunta && !esProducto && !conDatos && !x.numeros.length) return /\bordenes\b/.test(plano(t)) ? responderOrdenes({ etapas, texto: '' }) : responderTodo();
    if (esProducto && !x.pregunta && t.split(/\s+/).length <= 14) return explorarTexto(nombre, { etapas, planta });
    // «¿por qué está suspendida la amoxicilina en suspensión?»: de ese producto, no lo que significa suspendido.
    if (esProducto && x.pregunta && situacionDe(x.corregido)) return explorarTexto(nombre, { etapas, planta });
    const r = responderPregunta(t);
    if (r && (x.pregunta || r.puntaje >= 6)) return responderDuda(r);
    if (esProducto && x.pregunta) return explorarTexto(nombre, { etapas, planta });
    if (conDatos) {
      let o = absorber({}, x, { soloUbicacion: true });
      if (!x.lote && !x.material && !x.rmd) {
        const c = await clasificar(x.sueltos);
        if (!c.op && !c.material && !c.rmd) return responder('queEsNumero', PREGUNTA.queEsNumero(c.dudas[0]), { ...o, numDuda: c.dudas[0] });
        o = absorber(o, { lote: c.op, material: c.material, rmd: c.rmd, etapa: x.etapa }, { soloUbicacion: true });
      }
      return mostrarUbicado(o);
    }
    // Un nombre parecido al de un producto.
    if (b && b.total && nombre.split(' ').length <= 5) return explorarTexto(nombre, { etapas, planta });
    // Un mensaje largo que no se entendió: se ofrece pasarlo al analista tal cual.
    if (t.length >= 25 && t.split(/\s+/).length >= 5) {
      return responder('pasarAnalista', PREGUNTA.pasarAnalista, { textoLibre: t.slice(0, 2000), entendido: { lote: x.lote, material: x.material, rmd: x.rmd, etapa: x.etapa } });
    }
    const busco = b && pareceNombre(nombre) && nombre.split(' ').length <= 4;
    return responderMenu('menu', busco ? `No encontré «${nombre}» entre los RMD de SAP ni reconocí otro pedido.` : 'Disculpe, no le entendí.');
  }
}
