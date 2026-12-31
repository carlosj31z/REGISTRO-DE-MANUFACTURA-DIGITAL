// Asistente guiado, sin IA de pago: entiende pedidos escritos con sus palabras y con errores de tipeo (entender.js),
// responde al instante con los datos de SAP que ya tiene Status RMD (datos.js) y resuelve dudas frecuentes (saber.js).
// Las opciones numeradas siguen valiendo (el chat web las muestra como botones). Trata de usted y sin emojis.
// Producción no da el código del RMD: lote (u orden), código o nombre del material, y la etapa; el paso, con su número
// del registro (4.4.11; 4.4.11.1 es un proceso menor).
// Cada conversación se guarda en chatbot_conversaciones.mensajes = { paso, d, ctx } (ctx = último RMD consultado).
import { sb, enc } from './supabase.js';
import { registrarSolicitud, misSolicitudes } from './solicitudes.js';
import { entender, numerosDe, esProcesoMenor, ETAPAS, etapaDe } from './entender.js';
import { responderPregunta, FAQ } from './saber.js';
import { enviarWhatsApp } from './avisos.js';
import * as D from './datos.js';

const HUELLA = 'guiado-5';
const VIDA_PASO_MS = 2 * 3600 * 1000; // una conversación a medias se olvida a las 2 h
const VIDA_CTX_MS = 10 * 3600 * 1000; // el último RMD consultado se recuerda un turno (10 h)
const LIMITE_HORA = Math.max(1, Number(process.env.CHATBOT_LIMITE_HORA) || 20);
// Opción n = n decimales (1 a 6); la 7 es «sin decimales». Así el número que se escribe coincide con la opción.
const DECIMALES = [1, 2, 3, 4, 5, 6, 0];

const TEMAS = [
  ['Error del portal', 'incidencia', 'normal'],
  ['OP o lote detenido', 'incidencia', 'alta'],
  ['Otro cambio en el RMD (pasos, textos, rangos, versión nueva…)', 'cambio', 'normal'],
  ['Otra consulta', 'consulta', 'normal'],
];

// Pedidos de solo lectura que el ejecutor atiende en SAP.
const LECTURAS = {
  plantilla: { accion: 'plantilla', tipo: 'documento', titulo: 'Plantilla para Producción' },
  pdf: { accion: 'pdf_master', tipo: 'documento', titulo: 'PDF del master' },
  estado: { accion: 'estado_rmd', tipo: 'estado', titulo: 'Estado del RMD' },
};

// «Habilitar un paso» puede ser tres cosas distintas.
const QUE = [
  ['cc', 'Que lo registre Producción (hoy le toca a Calidad en Operaciones: se quita la casilla Estado CC)'],
  ['pred', 'Que se pueda registrar antes (cambiar el paso del que depende)'],
  ['sin', 'Que no dependa de ningún paso (quitar el predecesor)'],
];

const OPCIONES_MENU = [
  ['habilitar', 'Habilitar un paso (que lo registre Producción o que se registre antes)'],
  ['decimales', 'Cambiar los decimales de un dato'],
  ['plantilla', 'Pedir la plantilla para Producción'],
  ['pdf', 'Pedir el PDF del master'],
  ['estado', 'Ver el estado de un RMD (versión vigente y flujo de aprobación)'],
  ['consulta', 'Consulta o problema para el analista'],
  ['mis', 'Ver mis solicitudes'],
  ['faq', 'Preguntas frecuentes'],
];
// Las preguntas frecuentes que se listan (las demás se responden si se escriben).
const FAQ_MENU = FAQ.slice(0, 10);

const AYUDA = [
  'Puedo hacer esto; escríbalo con sus palabras o elija una opción del menú:',
  '- Habilitar un paso: «habilitar para Producción el 4.4.11 y 4.4.11.1 del lote 2100886, fabricación» o «que el 4.4.20 se registre desde el 4.4.15, orden 2100032380».',
  '- Decimales: «el 4.5.3 con 2 decimales, material 6000003412, envase».',
  '- Estado y flujo de aprobación, al instante: «estado del material 6000003412» o «¿quién tiene el RMD 2202609013?».',
  '- Plantilla o PDF del master: «plantilla del lote L2611A, envase».',
  '- Sus solicitudes: «mis solicitudes», «cancelar 12», «repetir 12».',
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

function menu(quien, entrada = 'saludo') {
  const nombre = quien && quien.nombre ? `, ${String(quien.nombre).split(/\s+/)[0]}` : '';
  const inicio = entrada === 'saludo'
    ? `${saludoHora()}${nombre}. Le saluda el asistente de Documentación Técnica para los RMD. ¿En qué le puedo ayudar?`
    : entrada === 'otra' ? '¿Le puedo ayudar en algo más?' : '¿En qué le puedo ayudar?';
  return [inicio, ...OPCIONES_MENU.map((o, i) => `${i + 1}. ${o[1]}`), '',
    'También puede escribirme lo que necesita, por ejemplo: «habilitar para Producción el 4.4.11 del lote 2100886, fabricación» o «estado del material 6000003412».'].join('\n');
}

const lista = (titulo, opciones, cero = 'Volver al menú') => [titulo, ...opciones.map((o, i) => `${i + 1}. ${o}`), `0. ${cero}`].join('\n');
const elegir = (texto, n) => { const k = Number(String(texto).trim()); return /^\d{1,2}$/.test(String(texto).trim()) && k >= 1 && k <= n ? k : null; };
const unir = (ns) => (ns.length <= 1 ? ns.join('') : `${ns.slice(0, -1).join(', ')} y ${ns.at(-1)}`);
const partes = (n) => n.split('.').map(Number);
// a antes que b en el registro (solo se comparan pasos de la misma lista: mismos dos primeros números)
const anterior = (a, b) => { const x = partes(a), y = partes(b); return x[0] === y[0] && x[1] === y[1] ? x[2] < y[2] : true; };
const LOTE = /^[A-Za-z0-9-]{3,15}$/;
const MATERIAL = /^[A-Za-z0-9-]{4,18}$/;
const RE_MISMO = /\b(el|la|del|de la) mism[oa]\b|\bmism[oa] (lote|rmd|material|producto|orden)\b|\bes[ea] (lote|rmd|material|producto|orden)\b|\bde antes\b|\b(el|la) anterior\b/;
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
    vigente: r.vigente ? r.vigente.version : null, ultima: r.ultima ? r.ultima.version : null,
    ultimaEstado: r.ultima ? r.ultima.estado : '',
  };
}

const nombreRmd = (f) => `RMD ${f.rmd}${f.desc ? ` - ${f.desc}` : ''}`;
function versionTexto(f) {
  if (!f) return '';
  if (f.vigente) return `vigente v${f.vigente}`;
  return f.ultima ? `sin versión Autorizada; la última es la v${f.ultima} ${String(f.ultimaEstado || '').toLowerCase()}` : '';
}

/** Dónde está el RMD, en una línea («RMD 2202609013 - X, lote 2100886, FABRICACION»). */
function donde(d) {
  const etapa = d.etapa ? `, ${d.etapa}` : '';
  if (d.fam) return `${nombreRmd(d.fam)}${d.op ? `, lote ${d.op}` : ''}${etapa}`;
  return d.op ? `lote ${d.op}${etapa}` : d.material ? `material ${d.material}${etapa}` : d.rmd ? `RMD ${d.rmd}${etapa}` : 'sin RMD indicado';
}
const Donde = (d) => donde(d).replace(/^./, (c) => c.toUpperCase());

function ctxDe(d) {
  if (!tieneUbicacion(d) || !d.etapa) return null;
  return { op: d.op || '', material: d.material || '', rmd: d.rmd || '', etapa: d.etapa, fam: d.fam || null, opInfo: d.opInfo || null, resuelto: d.resuelto || '', t: Date.now() };
}
const ubicDeCtx = (c) => (c ? {
  op: c.op || '', material: c.material || undefined, rmd: c.rmd || '', etapa: c.etapa || '', fam: c.fam || null, opInfo: c.opInfo || undefined, resuelto: c.resuelto || undefined,
} : {});

// ---------------------------------------------------------------- cambios: grupos y resumen

const CAMPOS_GRUPO = ['accion', 'que', 'nums', 'predNum', 'decimal'];
const grupoActual = (d) => Object.fromEntries(CAMPOS_GRUPO.map((k) => [k, d[k]]));
const gruposDe = (d) => [...(d.grupos || []), ...(d.nums && d.nums.length ? [grupoActual(d)] : [])];

function lineaGrupo(g) {
  const pl = g.nums.length > 1, ns = unir(g.nums), quien = `${pl ? 'Pasos' : 'Paso'} ${ns}`;
  if (g.accion === 'configurar_decimal') return `${quien}: ${g.decimal} decimales`;
  if (g.que === 'cc') return `${quien}: que ${pl ? 'los' : 'lo'} registre Producción (se quita la casilla Estado CC)`;
  if (g.que === 'sin') return `${quien}: sin predecesor`;
  return `${quien}: que se ${pl ? 'puedan' : 'pueda'} registrar desde el paso ${g.predNum}`;
}

function tituloGrupo(g) {
  const ns = g.nums.join(', ');
  if (g.accion === 'configurar_decimal') return `Decimales ${ns}: ${g.decimal}`;
  if (g.que === 'cc') return `Habilitar para Producción ${ns}`;
  if (g.que === 'sin') return `Quitar predecesor ${ns}`;
  return `Habilitar ${ns} desde ${g.predNum}`;
}

function cambiosDe(g) {
  return g.nums.map((numero) => {
    if (g.accion === 'configurar_decimal') return { accion: 'configurar_decimal', numero, decimal: g.decimal };
    if (g.que === 'cc') return { accion: 'quitar_cc', numero };
    if (g.que === 'sin') return { accion: 'cambiar_predecesor', numero, sin_predecesor: true };
    return { accion: 'cambiar_predecesor', numero, predecesor_numero: g.predNum };
  });
}

function resumen(d) {
  const gs = gruposDe(d);
  const enVersion = d.fam && !d.op ? (d.fam.vigente ? ` (vigente v${d.fam.vigente})` : d.fam.ultima ? ` (v${d.fam.ultima}, sin versión Autorizada)` : '') : '';
  return [`${Donde(d)}${enVersion}`, ...gs.map((g) => `- ${lineaGrupo(g)}`)].join('\n');
}

// ---------------------------------------------------------------- conversación guardada

async function cargar(contacto) {
  const [c] = await sb(`chatbot_conversaciones?contacto=eq.${enc(contacto)}&select=*`);
  if (!c || c.huella !== HUELLA) return { paso: 'menu', d: {}, ctx: null };
  const m = c.mensajes && typeof c.mensajes === 'object' && !Array.isArray(c.mensajes) ? c.mensajes : {};
  const ctx = m.ctx && Date.now() - Number(m.ctx.t || 0) < VIDA_CTX_MS ? m.ctx : null;
  if (!m.paso || Date.now() - new Date(c.actualizado).getTime() > VIDA_PASO_MS) return { paso: 'menu', d: {}, ctx };
  return { paso: m.paso, d: m.d || {}, ctx };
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
  nueva: 'la revisa el analista', lista: 'en cola para SAP', ejecutando: 'atendiéndose en SAP', ejecutada: 'lista',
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
  const cancelables = filas.filter((s) => ['nueva', 'lista'].includes(s.estado)).map((s) => s.id);
  const repetibles = filas.filter((s) => ['documento', 'estado'].includes(s.tipo) && ['ejecutada', 'revisar', 'resuelta', 'cancelada', 'rechazada'].includes(s.estado)).map((s) => s.id);
  const pie = [];
  if (cancelables.length) pie.push(`Para cancelar una que aún no empieza, escriba «cancelar ${cancelables[0]}».`);
  if (repetibles.length) pie.push(`Para pedir de nuevo un documento o estado (por ejemplo si venció el enlace), escriba «repetir ${repetibles[0]}».`);
  return ['Sus últimas solicitudes:', ...lineas, ...(pie.length ? ['', ...pie] : [])].join('\n');
}

async function excedeLimite(quien) {
  const desde = new Date(Date.now() - 3600 * 1000).toISOString();
  const filas = await sb(`chatbot_solicitudes?contacto=eq.${enc(quien.contacto)}&creado=gte.${enc(desde)}&select=id`);
  return (filas || []).length >= LIMITE_HORA;
}

function ubicacionInput(d) {
  const u = { op_lote: d.op || undefined, etapa: d.etapa || undefined, material: d.material || undefined, rmd: d.rmd || undefined };
  // Sin lote ni material (se dio el código del RMD o se eligió por el nombre): el material del RMD, para ubicarlo en SAP.
  if (!d.op && !d.material && d.fam && d.fam.material) u.material = d.fam.material;
  if (d.fam && d.fam.desc) u.producto = d.fam.desc.slice(0, 200);
  if (d.fam && d.fam.planta) u.planta = d.fam.planta;
  return u;
}

async function registrar(quien, d) {
  if (await excedeLimite(quien)) {
    return { solicitud: null, texto: `Registró muchas solicitudes en la última hora (máximo ${LIMITE_HORA}). Espere unos minutos, por favor; si es urgente, escriba al analista de Documentación Técnica.\n\n0. Volver al menú` };
  }
  const u = ubicacionInput(d);
  let input;
  if (d.flujo === 'lectura') {
    const L = LECTURAS[d.lectura];
    input = { tipo: L.tipo, prioridad: 'normal', resumen: `${L.titulo} - ${donde(d)}`, ...u, detalle: `${L.titulo} del ${donde(d)}.`, cambios: [{ accion: L.accion }] };
  } else if (d.flujo === 'consulta') {
    const [titulo, tipo, prioridad] = TEMAS[(d.tema || 4) - 1];
    input = {
      tipo, prioridad: d.op ? 'alta' : prioridad, resumen: `${titulo}${tieneUbicacion(d) ? ` - ${donde(d)}` : ''}`,
      ...u, detalle: d.descripcion, cambios: [],
    };
  } else {
    const gs = gruposDe(d);
    input = {
      tipo: 'cambio', prioridad: d.op ? 'alta' : 'normal', resumen: gs.map(tituloGrupo).join(' · '),
      ...u, detalle: resumen(d), cambios: gs.flatMap(cambiosDe),
    };
  }
  const { solicitud } = await registrarSolicitud(input, quien, `Bot guiado: ${JSON.stringify({ ...d, opcFam: undefined, opcProd: undefined })}`);
  const rmdTxt = d.fam ? ` para el ${nombreRmd(d.fam)}` : '';
  let sigue;
  if (d.flujo === 'lectura' && solicitud.estado === 'lista') {
    sigue = d.lectura === 'estado'
      ? 'Lo consulto en SAP y le respondo por aquí; suele tomar entre 2 y 3 minutos.'
      : `Lo preparo desde SAP${d.fam ? ' y' : '. Primero ubico el RMD y le confirmo por aquí cuál es (descripción y versión); luego'} le envío el enlace de descarga. Suele tomar entre 2 y 4 minutos.`;
  } else if (d.flujo === 'lectura') {
    sigue = 'Documentación Técnica lo revisará y se lo enviará por aquí.';
  } else if (solicitud.estado === 'lista') {
    sigue = `Se aplicará en SAP (guardar y «Actualizar RMD en Línea»). ${d.fam ? 'Le aviso' : 'Primero ubico el RMD y le confirmo por aquí cuál es; luego le aviso'} el resultado. Suele tomar entre 3 y 5 minutos.`;
  } else if (solicitud.automatica) {
    sigue = 'El analista la aprobará y se aplicará sola en SAP. Le aviso por aquí.';
  } else {
    sigue = 'El analista de Documentación Técnica la revisará y le responderá por aquí.';
  }
  return { solicitud, texto: `Gracias. Registré su solicitud #${solicitud.id}${rmdTxt}. ${sigue}\n\n0. Volver al menú` };
}

async function cancelarSolicitud(quien, id) {
  const [s] = await sb(`chatbot_solicitudes?id=eq.${enc(id)}&contacto=eq.${enc(quien.contacto)}&select=id,estado,resumen`);
  if (!s) return `No encuentro la solicitud #${id} entre las suyas.`;
  if (s.estado === 'cancelada') return `La solicitud #${id} ya estaba cancelada.`;
  if (s.estado === 'ejecutando') return `La solicitud #${id} ya se está atendiendo en SAP y no se puede detener. Le aviso apenas termine.`;
  if (!['nueva', 'lista'].includes(s.estado)) return `La solicitud #${id} ya terminó (${etiquetaEstado(s)}); no hay nada que cancelar.`;
  const filas = await sb(`chatbot_solicitudes?id=eq.${enc(id)}&contacto=eq.${enc(quien.contacto)}&estado=in.(nueva,lista)`, {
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
  if (await excedeLimite(quien)) return { texto: `Registró muchas solicitudes en la última hora (máximo ${LIMITE_HORA}). Espere unos minutos, por favor.` };
  const input = {
    tipo: s.tipo, prioridad: s.prioridad, resumen: s.resumen, rmd: s.rmd, material: s.material, producto: s.producto, etapa: s.etapa,
    planta: s.planta, op_lote: s.op_lote, detalle: `Repite la solicitud #${id}. ${s.detalle || ''}`.trim(), cambios: s.cambios,
  };
  const { solicitud } = await registrarSolicitud(input, quien, `Repite #${id}`);
  const sigue = s.tipo === 'estado' ? 'Le respondo por aquí en 2 a 3 minutos.' : 'Le envío el enlace nuevo por aquí en 2 a 4 minutos.';
  return { texto: `Listo, la pedí de nuevo como solicitud #${solicitud.id} (${s.resumen}). ${sigue}`, solicitud };
}

// ---------------------------------------------------------------- datos de SAP (Status RMD)

const PATRON_REA = /^(REAC?(?=[\s\-(.,]|$)|REACONDICIONAD)/;
const esRea = (f) => PATRON_REA.test(String(f.desc || '').toUpperCase());
/** Quita los másters de reacondicionado (agrupan muchos productos) si hay otros, y los que solo tienen versiones canceladas. */
function depurar(fams) {
  let f = fams.filter(Boolean);
  if (f.some((x) => !x.soloCanceladas)) f = f.filter((x) => !x.soloCanceladas);
  if (f.some((x) => !esRea(x))) f = f.filter((x) => !esRea(x));
  return f;
}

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
  delete d.fam; delete d.opcFam; delete d.opcEtapas;
  const fijarFam = (r, { conRmd = true } = {}) => {
    d.fam = infoFamilia(r);
    if (conRmd && r.rmd) d.rmd = r.rmd;
    if (!d.etapa) d.etapa = r.etapa;
  };
  if (o.rmd && !o.op && !o.material) {
    const fams = depurar(D.ubicar(ix, { rmd: o.rmd }).familias);
    if (!fams.length) {
      notas.push(`No encuentro el RMD ${o.rmd} en los datos de SAP (${D.textoFrescura(ix).replace(/^Datos de SAP /, '').replace(/\.$/, '')}).`);
      d.rmd = '';
    } else if (fams.length === 1) {
      if (d.etapa && d.etapa !== fams[0].etapa) notas.push(`El RMD ${o.rmd} es de ${fams[0].etapa}; sigo con esa etapa.`);
      d.etapa = fams[0].etapa;
      fijarFam(fams[0]);
    } else {
      d.opcFam = fams.slice(0, 6).map(infoFamilia);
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
    }
  } else if (o.material) {
    const etapas = D.etapasDeMaterial(ix, o.material);
    const descs = new Set(depurar(D.ubicar(ix, { material: o.material }).familias).map((f) => f.desc));
    const desc = descs.size === 1 ? [...descs][0] : '';
    if (!etapas.length) {
      notas.push(`No encuentro el material ${o.material} en los datos de SAP (${D.textoFrescura(ix).replace(/^Datos de SAP /, '').replace(/\.$/, '')}); lo busco directamente en SAP.`);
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
      else if (fams.length > 1 && !(o.rmd && fams.some((f) => f.rmd === o.rmd))) d.opcFam = fams.slice(0, 6).map(infoFamilia);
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
  const tarjetas = fams.slice(0, 5).map((f) => {
    const t = D.textoEstado(f);
    if (enfoque === 'flujo' && !f.ingresada) t.tarjeta.filas.push(['Flujo', 'no tiene una versión en el flujo de aprobación']);
    return t;
  });
  const intro = o.opInfo ? `Lote ${o.opInfo.lote || o.op}: orden ${o.opInfo.orden}${o.opInfo.inicio ? `, inicia el ${D.fmtFecha(new Date(o.opInfo.inicio))}` : ''}.` : '';
  return { fams, tarjetas, intro, frescura: D.textoFrescura(ix), mas: fams.length > 5 ? fams.length - 5 : 0 };
}

/** Búsqueda por el nombre del producto. */
async function buscarPorNombre(texto, etapa) {
  const ix = await datos();
  if (!ix) return null;
  const r = D.buscarProducto(ix, texto, { etapa, limite: 6 });
  return r.map((x) => infoFamilia(D.resumenFamilia(ix, x.linaje))).filter(Boolean);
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
  numeros: 'Escriba el número del paso tal como aparece en el registro, por ejemplo 4.4.11. Si son varios, sepárelos con comas: 4.4.11, 4.4.11.1',
  que: (ns) => lista(`¿Qué necesita en ${ns.length > 1 ? 'esos pasos' : 'ese paso'} (${unir(ns)})?`, QUE.map((q) => q[1])),
  predNum: 'Escriba el número del paso desde el que debe poder registrarse, por ejemplo 4.4.5.',
  decimales: lista('¿Cuántos decimales necesita?', DECIMALES.map((n) => (n === 0 ? 'Sin decimales (0)' : n === 1 ? '1 decimal' : `${n} decimales`))),
  tema: lista('¿Qué tipo de consulta es?', TEMAS.map((t) => t[0])),
  opConsulta: lista('¿Sobre qué es la consulta?', ['Un lote u orden en proceso', 'Un producto (le doy el código del material)', 'No es sobre un RMD en particular']),
  descripcion: 'Cuénteme en un solo mensaje lo que necesita (qué paso, qué ocurre y qué espera).',
  otroCambio: lista('¿Qué otro cambio necesita en el mismo RMD?', ['Habilitar un paso', 'Cambiar los decimales de un dato'], 'Cancelar todo'),
  pasarAnalista: lista('No estoy seguro de haberle entendido. ¿Le paso su mensaje al analista de Documentación Técnica tal cual?', ['Sí, enviarlo al analista', 'No, ver el menú']),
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
    if (d.tema == null) return ['tema', PREGUNTA.tema];
    if (d.op === undefined && d.material === undefined && !d.rmd) return ['opConsulta', PREGUNTA.opConsulta];
    if (d.opcFam) return ['elegirFamilia', lista('Encontré varios RMD. ¿Cuál es?', d.opcFam.map(textoOpcionFamilia))];
    if (tieneUbicacion(d) && !d.etapa) return ['etapa', lista('¿De qué etapa es el RMD?', d.opcEtapas || ETAPAS)];
    return d.descripcion ? ['registrar', ''] : ['descripcion', PREGUNTA.descripcion];
  }
  if (!tieneUbicacion(d)) return ['ubicar', lista('¿Cómo ubico el RMD?', opcionesUbicar(d, ctx).map((o) => o[1]))];
  if (d.opcFam) return ['elegirFamilia', lista('Encontré varios RMD con esos datos. ¿Cuál es?', d.opcFam.map(textoOpcionFamilia))];
  if (!d.etapa) return ['etapa', lista('¿De qué etapa es el RMD?', d.opcEtapas || ETAPAS)];
  if (d.flujo === 'lectura') return ['registrar', ''];
  if (!d.nums || !d.nums.length) return ['numeros', PREGUNTA.numeros];
  if (d.accion === 'configurar_decimal') return d.decimal == null ? ['decimales', PREGUNTA.decimales] : ['confirmar', ''];
  if (!d.que) return ['que', PREGUNTA.que(d.nums)];
  if (d.que === 'pred' && !d.predNum) return ['predNum', PREGUNTA.predNum];
  return ['confirmar', ''];
}

function textoOpcionFamilia(f) {
  const v = f.vigente ? `vigente v${f.vigente}` : f.ultima ? `v${f.ultima} ${String(f.ultimaEstado || '').toLowerCase()}` : '';
  return `${nombreRmd(f)} (${[f.etapa, f.planta && `Planta ${f.planta}`, v].filter(Boolean).join(', ')})`;
}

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
  if (o.flujo === 'cambio') {
    if (x.numeros && x.numeros.length) {
      o.nums = RE_TAMBIEN.test(x.corregido || '') && o.nums ? [...new Set([...o.nums, ...x.numeros])] : x.numeros;
    }
    if (o.accion === 'habilitar') {
      if (x.que) o.que = x.que;
      if (x.predNum) { o.predNum = x.predNum; if (!x.que || x.que === 'pred') o.que = 'pred'; }
    }
    if (o.accion === 'configurar_decimal' && x.decimal != null) o.decimal = x.decimal;
  }
  return o;
}

const cambioUbicacion = (a, b) => claveUbic(a) !== claveUbic(b);
const cambioAlgo = (a, b) => JSON.stringify(a) !== JSON.stringify(b);

/**
 * Atiende un mensaje con el asistente guiado.
 * @returns {Promise<{texto:string, solicitudes:object[], bloques?:object[]}>}
 */
export async function atender(quien, texto) {
  const t = String(texto || '').trim();
  const est = await cargar(quien.contacto);
  const { paso } = est;
  let { d, ctx } = est;
  const x = entender(t);

  const responder = async (nuevoPaso, salida, datosNuevos = d, solicitudes = [], extra = {}) => {
    const c = extra.ctx !== undefined ? extra.ctx : ctx;
    await guardar(quien.contacto, { paso: nuevoPaso, d: datosNuevos, ctx: c });
    const r = { texto: salida, solicitudes: solicitudes.filter(Boolean) };
    if (extra.bloques) r.bloques = extra.bloques;
    return r;
  };

  // Registra y vuelve al menú, recordando el RMD.
  const registrarYCerrar = async (datosReg, pre = '') => {
    const r = await registrar(quien, datosReg);
    return responder('menu', `${pre ? `${pre}\n\n` : ''}${r.texto}`, {}, [r.solicitud], { ctx: ctxDe(datosReg) || ctx });
  };

  // Responde el estado al instante (con tarjetas) y deja opciones para seguir con ese RMD.
  const responderEstado = async (o, inst, pre = '') => {
    const unico = inst.fams.length === 1 ? inst.fams[0] : null;
    const base = unico ? { ...o, etapa: unico.etapa, fam: infoFamilia(unico), rmd: o.op ? o.rmd : unico.rmd, resuelto: undefined } : o;
    if (unico) base.resuelto = claveUbic(base);
    else if (!o.etapa) base.opcEtapas = inst.fams.map((f) => f.etapa).filter((e, i, a) => a.indexOf(e) === i);
    const opciones = ['Pedir su plantilla para Producción', 'Pedir su PDF del master', 'Habilitar un paso', 'Cambiar los decimales de un dato', 'Confirmarlo en SAP ahora (toma 2 a 3 minutos)'];
    const pie = [inst.mas ? `Hay ${inst.mas} RMD más; indique la etapa para ver uno en particular.` : '', inst.frescura].filter(Boolean).join(' ');
    const cola = lista(unico ? '¿Necesita algo más de este RMD? También puede escribirlo, por ejemplo «habilitar el 4.4.11 para Producción».' : '¿Necesita algo de alguno? Escríbalo con la etapa, por ejemplo «plantilla de envase».', opciones);
    const textoTarjetas = inst.tarjetas.map((tt) => tt.texto).join('\n\n');
    const cabeza = [pre, inst.intro].filter(Boolean).join('\n\n');
    const texto2 = [cabeza, textoTarjetas, pie, cola].filter(Boolean).join('\n\n');
    const bloques = [
      ...(cabeza ? [{ tipo: 'texto', texto: cabeza }] : []),
      ...inst.tarjetas.map((tt) => ({ tipo: 'tarjeta', ...tt.tarjeta })),
      ...(pie ? [{ tipo: 'nota', texto: pie }] : []),
      { tipo: 'texto', texto: cola },
    ];
    return responder('trasEstado', texto2, base, [], { bloques, ctx: unico ? ctxDe(base) || ctx : ctx });
  };

  // Avanza a la siguiente pregunta que falte; con todo, confirma (cambios), responde o registra (lecturas).
  const avanzar = async (datosIn, intro = '') => {
    const notas = intro ? [intro] : [];
    const v = validar(datosIn);
    if (v.nota) notas.push(v.nota);
    const r = await resolver(v.d);
    let o = r.d;
    notas.push(...r.notas);
    if (o.flujo === 'lectura' && o.lectura === 'estado' && tieneUbicacion(o) && !o.enSap && !o.opcFam) {
      const inst = await estadoAlInstante(o, { enfoque: o.enfoque });
      if (inst) return responderEstado(o, inst, notas.filter((n) => !/^Ubiqué la /.test(n)).join('\n'));
    }
    const [p, pregunta] = siguientePaso(o, ctx);
    const pre = notas.length ? `${notas.join('\n')}\n\n` : '';
    if (p === 'registrar') return registrarYCerrar(o, notas.join('\n'));
    if (p === 'confirmar') {
      const aviso = gruposDe(o).some((g) => g.que === 'sin')
        ? 'Quitar el predecesor es la excepción: Documentación Técnica lo revisará si el paso no es condicional o en paralelo.\n\n' : '';
      const sinAut = o.fam && !o.op && !o.fam.vigente
        ? `Este RMD no tiene una versión Autorizada: el cambio se hará en la v${o.fam.ultima} (${String(o.fam.ultimaEstado || '').toLowerCase()}).\n\n` : '';
      return responder('confirmar', `${pre}${aviso}${sinAut}Resumen:\n${resumen(o)}\n\n${confirmarTexto(o)}`, o);
    }
    if (p === 'ubicar') o.opcUbicar = opcionesUbicar(o, ctx).map((u) => u[0]);
    return responder(p, pre + pregunta, o);
  };

  const ubicacionActual = () => (tieneUbicacion(d)
    ? { op: d.op, material: d.material, rmd: d.rmd, etapa: d.etapa, fam: d.fam, opInfo: d.opInfo, opcEtapas: d.opcEtapas, resuelto: d.resuelto } : {});

  const arrancar = async (intencion, xx = {}, base = {}) => {
    if (intencion === 'mis') return responder('menu', `${await textoMisSolicitudes(quien.contacto)}\n\n0. Volver al menú`, {});
    if (intencion === 'faq') return responder('faq', `${lista('Preguntas frecuentes:', FAQ_MENU.map((f) => f.p))}\n\nTambién puede escribir su pregunta con sus palabras.`, {});
    if (intencion === 'ayuda') return responder('menu', AYUDA, {});
    const [d0, introBase] = FLUJOS[intencion] || FLUJOS.consulta;
    const traeUbic = Boolean(xx.lote || xx.material || xx.rmd || (xx.sueltos && xx.sueltos.length));
    let o = { ...d0, ...(traeUbic ? {} : base) };
    // El mismo RMD de antes: si lo dice («el mismo lote») o si acaba de ver su estado.
    if (!traeUbic && !tieneUbicacion(o) && ctx && (RE_MISMO.test(xx.corregido || '') || paso === 'trasEstado')) o = { ...o, ...ubicDeCtx(ctx) };
    if (xx.sueltos && xx.sueltos.length && !xx.lote && !xx.material && !xx.rmd) {
      const c = await clasificar(xx.sueltos);
      xx = { ...xx, lote: c.op, material: c.material, rmd: c.rmd };
      if (c.dudas.length && !c.op && !c.material && !c.rmd) {
        return responder('queEsNumero', PREGUNTA.queEsNumero(c.dudas[0]), { ...absorber(o, { ...xx, sueltos: [] }), numDuda: c.dudas[0] });
      }
    }
    o = absorber(o, xx);
    if (intencion === 'consulta') {
      // El tema por las palabras del mensaje; un mensaje largo ya es la descripción (no se vuelve a pedir).
      const c = xx.corregido || '';
      if (o.tema == null && /\b(detenid\w*|parad\w*|no (puedo|podemos) (iniciar|empezar|avanzar)|urgente)\b/.test(c)) o.tema = 2;
      else if (o.tema == null && /\b(error|no carga|falla\w*|fallo|se cuelga|no responde|no abre)\b/.test(c)) o.tema = 1;
      else if (o.tema == null && /\b(agregar|anadir|crear|falta|rango|texto|version nueva|nueva version)\b/.test(c)) o.tema = 3;
      if (!o.descripcion && t.length >= 25 && t.split(/\s+/).length >= 5) o.descripcion = t.slice(0, 2000);
    }
    return avanzar(o, introBase);
  };

  const preguntaActual = () => {
    const fijas = {
      material: PREGUNTA.material, opNumero: PREGUNTA.opNumero, numeros: PREGUNTA.numeros, predNum: PREGUNTA.predNum, decimales: PREGUNTA.decimales,
      tema: PREGUNTA.tema, opConsulta: PREGUNTA.opConsulta, descripcion: PREGUNTA.descripcion, otroCambio: PREGUNTA.otroCambio,
    };
    if (fijas[paso]) return fijas[paso];
    if (paso === 'que') return PREGUNTA.que(d.nums || []);
    if (paso === 'etapa') return lista('¿De qué etapa es el RMD?', d.opcEtapas || ETAPAS);
    if (paso === 'ubicar') return lista('¿Cómo ubico el RMD?', opcionesUbicar(d, ctx).map((o) => o[1]));
    if (paso === 'elegirFamilia') return lista('¿Cuál es el RMD?', (d.opcFam || []).map(textoOpcionFamilia));
    if (paso === 'queNecesita') return queNecesitaTexto(d);
    if (paso === 'faqAccion') return lista('', [(OPCIONES_MENU.find((o) => o[0] === d.accion) || OPCIONES_MENU[0])[1]]).replace(/^\n/, '');
    if (paso === 'confirmar') return `Resumen:\n${resumen(d)}\n\n${confirmarTexto(d)}`;
    if (paso === 'trasEstado') return lista('¿Necesita algo más de este RMD?', ['Pedir su plantilla para Producción', 'Pedir su PDF del master', 'Habilitar un paso', 'Cambiar los decimales de un dato', 'Confirmarlo en SAP ahora (toma 2 a 3 minutos)']);
    if (paso === 'faq') return lista('Preguntas frecuentes:', FAQ_MENU.map((f) => f.p));
    if (paso === 'queEsNumero') return PREGUNTA.queEsNumero(d.numDuda || '');
    if (paso === 'pasarAnalista') return PREGUNTA.pasarAnalista;
    if (paso === 'otroCambio') return PREGUNTA.otroCambio;
    if (paso === 'elegirProducto') return lista('¿Cuál de estos productos es?', (d.opcProd || []).map(textoOpcionFamilia), 'Ninguno, volver al menú');
    return menu(quien, 'menu');
  };

  // Respuesta a una pregunta escrita (preguntas frecuentes y glosario).
  const responderDuda = async (r, volverA = null) => {
    const ofrece = r.accion && FLUJOS[r.accion] ? OPCIONES_MENU.find((o) => o[0] === r.accion) : r.accion === 'mis' ? OPCIONES_MENU[6] : null;
    if (volverA) return responder(paso, `${r.respuesta}\n\n${volverA}`, d);
    const cola = ofrece ? lista('', [ofrece[1]]).replace(/^\n/, '') : '0. Volver al menú';
    return responder(ofrece ? 'faqAccion' : 'menu', `${r.respuesta}\n\n${cola}`, ofrece ? { accion: ofrece[0] } : {});
  };

  // Mensaje que no encaja con la pregunta del paso: un pedido nuevo, una duda o, si no, se repregunta.
  const noEncaja = async (motivo = 'Disculpe, no le entendí.') => {
    const flujoActual = d.lectura === 'estado' ? (d.enfoque === 'flujo' ? 'flujo' : 'estado') : d.lectura || (d.accion === 'configurar_decimal' ? 'decimales' : d.accion) || d.flujo;
    // Una duda escrita como pregunta y sin datos de un RMD («¿qué es la vigente?»): se responde y se sigue donde estaba.
    if (x.pregunta && !(x.lote || x.material || x.rmd || (x.sueltos && x.sueltos.length)) && !x.numeros.length) {
      const r = responderPregunta(t);
      if (r && r.puntaje >= 6) return responderDuda(r, preguntaActual());
    }
    if (x.intencion && x.puntaje >= 4 && x.intencion !== flujoActual && FLUJOS[x.intencion] !== undefined) {
      const base = x.lote || x.material || x.rmd || (x.sueltos && x.sueltos.length) ? {} : ubicacionActual();
      return arrancar(x.intencion, x, base);
    }
    if (x.intencion === 'mis' || x.intencion === 'faq') return arrancar(x.intencion, x);
    if (x.pregunta || t.split(/\s+/).length >= 3) {
      const r = responderPregunta(t);
      if (r) return responderDuda(r, preguntaActual());
    }
    return responder(paso, `${motivo}\n\n${preguntaActual()}`, d);
  };

  // ---- comandos que valen en cualquier momento ----
  if (t === '0' || /^(menu|menú|inicio|reiniciar|volver|volver al menu|volver al menú)$/i.test(t)) return responder('menu', menu(quien, 'menu'), {});
  if (paso !== 'descripcion') {
    if (x.intencion === 'cancelar_sol' && x.idSolicitud) return responder('menu', `${await cancelarSolicitud(quien, x.idSolicitud)}\n\n0. Volver al menú`, {});
    if (x.intencion === 'repetir' && x.idSolicitud) {
      const r = await repetirSolicitud(quien, x.idSolicitud);
      return responder('menu', `${r.texto}\n\n0. Volver al menú`, {}, r.solicitud ? [r.solicitud] : []);
    }
    if (x.intencion === 'cancelar_sol' || x.intencion === 'repetir') {
      return responder('menu', `${await textoMisSolicitudes(quien.contacto)}\n\nIndique el número, por ejemplo «${x.intencion === 'repetir' ? 'repetir' : 'cancelar'} 12».\n0. Volver al menú`, {});
    }
    if (x.abortar && paso !== 'menu') return responder('menu', `De acuerdo, lo dejamos ahí.\n\n${menu(quien, 'otra')}`, {});
    if (x.intencion === 'ayuda' && !elegir(t, 99)) return arrancar('ayuda');
  }

  // ---- texto libre de la consulta para el analista ----
  if (paso === 'descripcion') {
    if (t.length < 10) return responder(paso, `Por favor, deme un poco más de detalle.\n\n${PREGUNTA.descripcion}`);
    return registrarYCerrar({ ...d, descripcion: t.slice(0, 2000) });
  }

  // ---- saludos, agradecimientos y despedidas ----
  const sinPedido = !x.intencion && !x.numeros.length && !x.lote && !x.material && !x.rmd && !x.sueltos.length && !x.etapa;
  if (x.gracias && sinPedido) return responder('menu', 'Con mucho gusto. Si necesita algo más, aquí estoy.\n\n0. Volver al menú', {});
  if (x.despedida && sinPedido) return responder('menu', 'Hasta luego, que tenga un buen día.', {});
  if ((x.saludo && sinPedido) || !t) return responder('menu', menu(quien), {});

  const k = (n) => elegir(t, n);

  switch (paso) {
    case 'menu': {
      const n = k(OPCIONES_MENU.length);
      if (n) return arrancar(OPCIONES_MENU[n - 1][0]);
      return libre();
    }
    case 'faq': {
      const n = k(FAQ_MENU.length);
      if (n) return responder('faq', `${FAQ_MENU[n - 1].r}\n\nSi tiene otra pregunta, escriba su número (1-${FAQ_MENU.length}) o escríbala con sus palabras.\n0. Volver al menú`);
      return libre();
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
      return noEncaja();
    }
    case 'material': {
      if (x.material || x.lote || x.rmd) return avanzar(absorber(d, x));
      if (MATERIAL.test(t) && /\d/.test(t)) return avanzar({ ...d, op: '', rmd: '', material: t.toUpperCase() });
      if (/[a-zñ]{3,}/i.test(t) && !(x.intencion && x.puntaje >= 5)) return buscarYElegir(t);
      return noEncaja();
    }
    case 'elegirProducto':
    case 'elegirFamilia': {
      const opciones = (paso === 'elegirProducto' ? d.opcProd : d.opcFam) || [];
      const n = k(opciones.length);
      if (n) {
        const f = opciones[n - 1];
        const o = { ...d, fam: f, rmd: f.rmd, etapa: f.etapa, opcProd: undefined, opcFam: undefined };
        if (!o.op) o.material = o.material || f.material;
        o.resuelto = claveUbic(o);
        if (!o.flujo) return responder('queNecesita', queNecesitaTexto(o), o);
        return avanzar(o);
      }
      if (paso === 'elegirProducto' && /[a-zñ]{3,}/i.test(t) && !x.intencion) return buscarYElegir(t);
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
      if (!accion) return noEncaja();
      return avanzar(absorber({ ...d, accion }, { ...x, lote: '', material: '', rmd: '', etapa: '' }));
    }
    case 'tema': {
      const n = k(TEMAS.length);
      if (!n) return noEncaja();
      return avanzar({ ...d, tema: n });
    }
    case 'opConsulta': {
      const n = k(3);
      if (n === 1) return responder('opNumero', PREGUNTA.opNumero, { ...d, material: undefined });
      if (n === 2) return responder('material', PREGUNTA.material, { ...d, op: '' });
      if (n === 3) return avanzar({ ...d, op: '', material: '' });
      if (/^(no|ninguno|ninguna|general)\b/.test(x.corregido)) return avanzar({ ...d, op: '', material: '' });
      return ubicacionLibre();
    }
    case 'trasEstado': {
      const n = k(5);
      const base = ubicacionActual();
      if (n === 1) return arrancar('plantilla', {}, base);
      if (n === 2) return arrancar('pdf', {}, base);
      if (n === 3) return arrancar('habilitar', {}, base);
      if (n === 4) return arrancar('decimales', {}, base);
      if (n === 5) return avanzar({ ...d, flujo: 'lectura', lectura: 'estado', enSap: true });
      return libre(base);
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
      if (n === 1) return d.flujo ? avanzar({ ...o, op: v, material: undefined, rmd: '' }) : responder('queNecesita', queNecesitaTexto({ op: v }), { op: v });
      if (n === 2) return d.flujo ? avanzar({ ...o, material: v, op: '', rmd: '' }) : responder('queNecesita', queNecesitaTexto({ material: v }), { material: v });
      if (n === 3) return d.flujo ? avanzar({ ...o, rmd: v, op: '', material: undefined }) : responder('queNecesita', queNecesitaTexto({ rmd: v }), { rmd: v });
      return libre();
    }
    case 'pasarAnalista': {
      if (k(1) === 1 || x.si) {
        return registrarYCerrar({ flujo: 'consulta', tema: 4, ...ubicacionDe(d.entendido || {}), op: (d.entendido || {}).lote || '', descripcion: d.textoLibre });
      }
      return responder('menu', menu(quien, 'menu'), {});
    }
    default:
      return responder('menu', menu(quien, 'menu'), {});
  }

  // ---------------------------------------------------------------- manejo de texto libre

  function queNecesitaTexto(o) {
    return lista(`¿Qué necesita del ${donde(o)}?`, ['Ver su estado (al instante)', 'Habilitar un paso', 'Cambiar los decimales de un dato', 'Pedir la plantilla para Producción', 'Pedir el PDF del master', 'Consulta para el analista']);
  }

  function ubicacionDe(e) {
    return { material: e.material || undefined, rmd: e.rmd || '', etapa: e.etapa || '' };
  }

  async function buscarYElegir(texto) {
    const r = await buscarPorNombre(texto, d.etapa);
    if (r === null) return responder(paso, `Para buscar por el nombre del producto necesito los datos de SAP, que ahora no están disponibles. Escriba el código del material, por favor.\n\n0. Volver al menú`, d);
    if (!r.length) return responder(paso, `No encontré productos con «${texto.slice(0, 60)}»${d.etapa ? ` en ${d.etapa}` : ''}. Pruebe con otra palabra del nombre o con el código del material.\n\n0. Volver al menú`, d);
    if (r.length === 1) {
      const f = r[0];
      const o = { ...d, fam: f, rmd: f.rmd, etapa: f.etapa, material: f.material, op: '' };
      o.resuelto = claveUbic(o);
      if (!o.flujo) return responder('queNecesita', `Encontré el ${nombreRmd(f)} (${f.etapa}).\n\n${queNecesitaTexto(o)}`, o);
      return avanzar(o, `Encontré el ${nombreRmd(f)} (${f.etapa}).`);
    }
    return responder('elegirProducto', lista('¿Cuál de estos productos es?', r.map(textoOpcionFamilia), 'Ninguno, volver al menú'), { ...d, opcProd: r });
  }

  // En un paso que pide la ubicación: lote, material, RMD o nombre del producto escritos de cualquier forma.
  async function ubicacionLibre() {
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
      const o = { ...d, grupos };
      for (const c of CAMPOS_GRUPO) delete o[c];
      return responder('otroCambio', PREGUNTA.otroCambio, o);
    }
    if (eleccion === 'corregir') {
      const o = { flujo: d.flujo, accion: d.accion, lectura: d.lectura };
      return avanzar(o, 'De acuerdo, empecemos de nuevo.');
    }
    // Correcciones escritas: «la etapa es envase», «era el lote 2100887», «también el 4.4.12», «mejor 3 decimales».
    const o = absorber(d, x);
    if (cambioAlgo(o, d)) {
      if (cambioUbicacion(o, d)) { delete o.fam; delete o.resuelto; }
      return avanzar(o, 'Corregido.');
    }
    if (x.no) return responder(paso, `¿Qué desea corregir? Escríbalo, por ejemplo «la etapa es envase» o «el paso es 4.4.12».\n\nResumen:\n${resumen(d)}\n\n${confirmarTexto(d)}`, d);
    return noEncaja();
  }

  // Texto libre fuera de una pregunta concreta (menú, después de una respuesta): un pedido, una duda, un dato o el analista.
  async function libre(base = {}) {
    if (x.intencion && FLUJOS[x.intencion] !== undefined && (x.puntaje >= 4 || !x.pregunta)) {
      const sinUbic = !(x.lote || x.material || x.rmd || x.sueltos.length);
      // Una duda escrita como pregunta, sin datos de un RMD («¿qué pasos no llevan predecesor?»): se responde.
      if (x.pregunta && sinUbic && !x.numeros.length) {
        const r = responderPregunta(t);
        if (r && r.puntaje >= 6) return responderDuda(r);
      }
      return arrancar(x.intencion, x, sinUbic ? base : {});
    }
    if (x.intencion === 'mis' || x.intencion === 'faq' || x.intencion === 'ayuda') return arrancar(x.intencion, x);
    const r = responderPregunta(t);
    if (r && (x.pregunta || r.puntaje >= 6)) return responderDuda(r);
    // Solo datos (un lote, un material, un RMD): ¿qué necesita?
    if (x.lote || x.material || x.rmd || x.sueltos.length) {
      let o = absorber({}, x, { soloUbicacion: true });
      if (!x.lote && !x.material && !x.rmd) {
        const c = await clasificar(x.sueltos);
        if (!c.op && !c.material && !c.rmd) return responder('queEsNumero', PREGUNTA.queEsNumero(c.dudas[0]), { ...o, numDuda: c.dudas[0] });
        o = absorber(o, { lote: c.op, material: c.material, rmd: c.rmd, etapa: x.etapa }, { soloUbicacion: true });
      }
      const rr = await resolver(o);
      o = rr.d;
      const pre = rr.notas.length ? `${rr.notas.join('\n')}\n\n` : '';
      if (o.opcFam) return responder('elegirFamilia', `${pre}${lista('Encontré varios RMD. ¿Cuál es?', o.opcFam.map(textoOpcionFamilia))}`, o);
      return responder('queNecesita', `${pre}${queNecesitaTexto(o)}`, o);
    }
    // El nombre de un producto.
    if (/[a-zñ]{4,}/i.test(t) && t.split(/\s+/).length <= 6 && !x.pregunta) {
      const prod = await buscarPorNombre(t);
      if (prod && prod.length) {
        if (prod.length === 1) {
          const f = prod[0];
          const o = { fam: f, rmd: f.rmd, etapa: f.etapa, material: f.material };
          o.resuelto = claveUbic(o);
          return responder('queNecesita', `Encontré el ${nombreRmd(f)} (${f.etapa}).\n\n${queNecesitaTexto(o)}`, o);
        }
        return responder('elegirProducto', lista('Encontré estos productos. ¿Cuál es?', prod.map(textoOpcionFamilia), 'Ninguno, volver al menú'), { opcProd: prod });
      }
    }
    // Un mensaje largo que no se entendió: se ofrece pasarlo al analista tal cual.
    if (t.length >= 25 && t.split(/\s+/).length >= 5) {
      return responder('pasarAnalista', PREGUNTA.pasarAnalista, { textoLibre: t.slice(0, 2000), entendido: { lote: x.lote, material: x.material, rmd: x.rmd, etapa: x.etapa } });
    }
    return responder('menu', `Disculpe, no le entendí.\n\n${menu(quien, 'menu')}`, {});
  }
}
