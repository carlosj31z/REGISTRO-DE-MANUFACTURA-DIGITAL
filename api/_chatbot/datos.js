// Datos de SAP que ya tiene Status RMD (tabla rmd_dashboard_kv de Supabase), para responder al instante sin esperar al
// ejecutor: versiones y estado de cada RMD (con sus Observaciones), órdenes de producción con su lote y el flujo de
// aprobación de Producción. Llegan con «Enviar a Status RMD» desde el portal, y encima van los cambios que se leen de SAP mientras
// alguien usa el asistente (vivo.js). Solo lectura. Si no hay datos o no responde,
// el asistente sigue como antes (consulta en SAP con el ejecutor).
// Solo se muestran los RMD con una versión Autorizada, Ingresada o Suspendida: las solicitudes (aprobadas, rechazadas o
// por aprobar), los Cancelados y los Inactivos no salen en las listas.
import { sb } from './supabase.js';
import { FILA, PULSO, EN_VIVO_MS, descomprimir, ponerEncima, vigente } from './vivo.js';
import { plano, palabras, raiz, distancia } from './texto.js';
import { motivoSuspension, ccDeObservacion } from './observaciones.js';

const CLAVES = {
  preciso: 'val_rmd_preciso',
  detalle: 'val_rmd_autorizados_detalle',
  ops: 'val_op_sap',
  flujo: 'val_flujo_produccion',
};
const REVISAR_CADA_MS = 5 * 1000;
const ESPERA_REVISION_MS = 1500; // con datos en memoria: cuánto se espera lo nuevo antes de responder con lo que hay
const ESPERA_MAX_MS = 4000; // primera carga lenta: se responde sin datos y la carga sigue para el próximo mensaje
const PLANTAS = { P1: 'ATE', P2: 'LIMA', ATE: 'ATE', LIMA: 'LIMA' };
export const ETAPAS = ['FABRICACION', 'ENVASE', 'RECUBRIMIENTO', 'INSPECCION', 'ACONDICIONADO'];
const NO_CUENTAN = new Set(['CANCELADO', 'SOLICITUD RECHAZADA']);
const VISIBLES = new Set(['AUTORIZADO', 'INGRESADO', 'SUSPENDIDO']);

// Formas y envases: como se escriben al pedir («jarabe», «tabletas») y como están en SAP («JBE», «TAB»).
const ABREVIADAS = {
  tab: 'tabs tableta tabletas comprimido comprimidos', cap: 'caps capsula capsulas', sus: 'susp suspension', sol: 'solucion soluciones', iny: 'inyectable inyectables inyeccion',
  jbe: 'jarabe jarabes', crm: 'crema cremas', ung: 'unguento unguentos', ovu: 'ovulo ovulos', oft: 'oftalmico oftalmica oftalmicos oftalmicas', gts: 'gota gotas', pvo: 'polvo polvos',
  gra: 'granulado granulos', enj: 'enjuague', loc: 'locion lociones', emu: 'emulsion', sha: 'shampoo champu', spr: 'spray aerosol', sup: 'supositorio supositorios', liq: 'liquido liquida',
  fco: 'frasco frascos', cja: 'caja cajas', amp: 'ampolla ampollas', via: 'vial viales', bol: 'bolsa bolsas', sac: 'sachet sachets sob sobre sobres', tub: 'tubo tubos', pot: 'pote potes',
  bli: 'blister blisters', jer: 'jeringa jeringas', gtr: 'gotero goteros', nuc: 'nucleo nucleos', ped: 'pediatrico pediatrica', gen: 'generico generica',
};
const ABREVIA = new Map(Object.entries(ABREVIADAS).flatMap(([c, l]) => l.split(' ').map((w) => [w, c])));
const termino = (w) => ABREVIA.get(w) || (Object.hasOwn(ABREVIADAS, w) ? w : raiz(w));
/** Una forma o envase con un error de tipeo («jarave» → «jbe»), o ''. */
const formaParecida = (w) => { if (w.length >= 5) for (const [k, c] of ABREVIA) if (k.length >= 5 && distancia(k, w, 1) <= 1) return c; return ''; };
/** Las cifras aparte de su unidad o su envase: «500mg» → «500 mg», «CJAx100» → «cja x 100». */
const separarCifras = (t) => plano(t).replace(/([a-zñ])x(?=\d)/g, '$1 x ').replace(/(\d)(?=[a-zñ])/g, '$1 ').replace(/([a-zñ])(?=\d)/g, '$1 ');
/** Las palabras de un nombre. «SUS» es suspensión, salvo en «sus presentaciones». */
const palabrasDe = (t) => palabras(separarCifras(t).replace(/\bsus\b(?! (?:presentacion|etapa|rmd|version|plantilla|orden|lote|material|paso|cod))/g, 'suspension'));
/** Los términos con que se busca un nombre. SOF es solución oftálmica. */
const terminosDe = (t) => { const s = new Set(palabrasDe(t).map(termino)); if (s.has('sof')) { s.add('sol'); s.add('oft'); } return s; };

const sinTildes = (t) => String(t || '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const digitos = (t) => String(t || '').replace(/\D/g, '');
const RE_PARTICULA = /^(de|del|la|las|los|y)$/;
/** «JUAN DE LA CRUZ» → «Juan de la Cruz». */
const nombrePropio = (t) => String(t || '').trim().toLowerCase().split(/\s+/).map((w, i) => (i && RE_PARTICULA.test(w) ? w : w.replace(/^./, (c) => c.toUpperCase()))).join(' ');
/** Jefes o gerentes de una versión como los manda el portal («NOMBRE APELLIDOS, OTRO (redirigido)»): [{ nombre, nota }]. */
const personasDe = (t) => String(t || '').split(',').map((x) => {
  const nota = (x.match(/\((redirigido|inactivo)\)/i) || [])[1] || '';
  const nombre = nombrePropio(x.replace(/\([^)]*\)/g, ' ').replace(/\bKMORENOM\b/gi, 'VMORENO').replace(/\bKARLA\s+(?=VANESSA)/gi, ''));
  return nombre ? { nombre, nota: nota.toLowerCase() } : null;
}).filter(Boolean);
const nombrar = (ps) => ps.map((p) => `${p.nombre}${p.nota ? ` (${p.nota})` : ''}`).join(' y ');

/** Etapa del maestro llevada a las cinco de Producción («FABRICACIÓN» → FABRICACION). */
export function etapaNormal(t) {
  const e = sinTildes(t);
  return ETAPAS.find((x) => e === x || e.startsWith(x.slice(0, 5))) || e;
}

const vacia = () => ({ revisado: 0, fechas: {}, valores: {}, indice: null, promesa: null, esperaHasta: 0 });
let cache = vacia();

/** Vacía la memoria (para las pruebas). */
export function olvidarDatos() {
  cache = vacia();
}

async function refrescar(c) {
  const nombres = Object.values(CLAVES);
  const [filas, propias] = await Promise.all([
    sb(`rmd_dashboard_kv?select=key,updated_at&key=in.(${nombres.join(',')})`),
    sb(`chatbot_conversaciones?select=contacto,actualizado&contacto=in.(${FILA},${PULSO})`).catch(() => []),
  ]);
  const fechas = Object.fromEntries((filas || []).map((f) => [f.key, f.updated_at || '']));
  for (const f of propias || []) fechas[f.contacto] = f.actualizado || '';
  const cambiaron = [...nombres, FILA].filter((k) => fechas[k] && (fechas[k] !== c.fechas[k] || !(k in c.valores)));
  if (cambiaron.length) {
    const leidas = await Promise.all(cambiaron.map(async (k) => {
      if (k === FILA) {
        const [f] = await sb(`chatbot_conversaciones?select=mensajes&contacto=eq.${FILA}`);
        return [k, f && f.mensajes ? { generado: f.mensajes.generado, ...descomprimir(f.mensajes) } : null];
      }
      const [f] = await sb(`rmd_dashboard_kv?select=value,updated_at&key=eq.${k}`);
      return [k, f ? descomprimir(f.value) : null];
    }));
    for (const [k, v] of leidas) c.valores[k] = v;
  }
  if (cambiaron.length || !c.indice) c.indice = construirIndice(c.valores, fechas);
  c.fechas = fechas;
  ponerHora(c.indice, fechas[PULSO]);
  c.revisado = Date.now();
  return c.indice;
}

/** Cuándo se leyó SAP por última vez: la última lectura en vivo o, si no la hay, la última sincronización completa. */
function ponerHora(ix, pulso) {
  const p = ix.conVivo ? fechaDe(pulso) : null;
  ix.pulso = p ? p.getTime() : 0;
  if (p && (!ix.generado || p > ix.generado)) ix.generado = p;
}
export const enVivo = (ix) => Boolean(ix && ix.pulso && Date.now() - ix.pulso < EN_VIVO_MS);

/**
 * Índice de los datos (o null si no hay datos de SAP en Status RMD). Se revisa cada pocos segundos si algo cambió (dos consultas
 * livianas con las fechas) y solo se baja lo que cambió. Con datos en memoria esa revisión se espera un momento; sin datos,
 * como mucho ESPERA_MAX_MS por carga.
 */
export async function datosSap() {
  const util = (i) => (i && !i.vacio ? i : null);
  if (cache.indice && Date.now() - cache.revisado < REVISAR_CADA_MS) return util(cache.indice);
  if (!cache.promesa) {
    const c = cache;
    c.esperaHasta = Date.now() + (c.indice ? ESPERA_REVISION_MS : ESPERA_MAX_MS);
    c.promesa = refrescar(c).catch((e) => {
      console.error('datos de Status RMD', e.message);
      c.revisado = Date.now() - REVISAR_CADA_MS + 15000; // reintenta en 15 s
      return c.indice;
    }).finally(() => { c.promesa = null; });
  }
  const previo = cache.indice;
  let reloj;
  const plazo = new Promise((r) => { reloj = setTimeout(() => r(previo), Math.max(0, cache.esperaHasta - Date.now())); });
  const indice = await Promise.race([cache.promesa, plazo]);
  clearTimeout(reloj);
  return util(indice);
}

function fechaDe(x) {
  if (x === null || x === undefined || x === '') return null;
  if (typeof x === 'number') return Number.isFinite(x) ? new Date(x) : null;
  const s = String(x).trim();
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], 17)); // solo el día: mediodía de Lima
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T17:00:00Z` : s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function construirIndice(crudos, fechas = {}) {
  const vivo = crudos[FILA], conVivo = vigente(crudos[CLAVES.preciso], vivo);
  const junto = ponerEncima({ preciso: crudos[CLAVES.preciso], detalle: crudos[CLAVES.detalle], flujo: crudos[CLAVES.flujo] }, vivo);
  const valores = { ...crudos, [CLAVES.preciso]: junto.preciso, [CLAVES.detalle]: junto.detalle, [CLAVES.flujo]: junto.flujo };
  const preciso = valores[CLAVES.preciso];
  const filasP = preciso && Array.isArray(preciso.filas) ? preciso.filas : [];
  const versiones = [];
  for (const f of filasP) {
    if (!Array.isArray(f)) continue;
    const [rmd, linaje, version, estado, etapa, , defecto, desc, recetas, fReg, sol] = f;
    const codigo = String(rmd || '').trim();
    versiones.push({
      rmd: codigo, linaje: String(linaje || codigo || (sol ? `SOL-${sol}` : '')), version: Number(version) || 0,
      estado: String(estado || '').trim(), estadoN: sinTildes(estado), etapa: etapaNormal(etapa), material: digitos(defecto),
      desc: String(desc || '').trim(), recetas: Array.isArray(recetas) ? recetas.map((r) => digitos(r && r[0])).filter(Boolean) : [],
      fechaRegistro: fechaDe(fReg), sol: String(sol || '').trim(),
    });
  }
  // Detalle del Exportado (planta, sección, fechas, Observaciones y estado del flujo de Producción) por código + versión + etapa.
  const detalle = new Map();
  const det = Array.isArray(valores[CLAVES.detalle]) ? valores[CLAVES.detalle] : [];
  for (const x of det) {
    if (!x || typeof x !== 'object') continue;
    const k = `${String(x.codigo || '').trim()}|${Number(x.version) || 0}|${etapaNormal(x.etapa)}`;
    detalle.set(k, {
      planta: PLANTAS[String(x.planta || '').trim().toUpperCase()] || String(x.planta || '').trim(),
      fechaAutorizacion: fechaDe(x.fechaAutorizacion), produccionEstado: String(x.produccionEstado || '').trim(),
      seccion: String(x.seccion || '').trim(), material: digitos(x.codigoPorDefecto), fechaRegistro: fechaDe(x.fechaRegistro),
      observacion: typeof x.observacion === 'string' ? x.observacion : '',
    });
    // Sin datos precisos (maestro viejo): el detalle también sirve para ubicar.
    if (!filasP.length && x.codigo) {
      versiones.push({
        rmd: String(x.codigo).trim(), linaje: String(x.codigo).trim(), version: Number(x.version) || 0, estado: String(x.estado || '').trim(),
        estadoN: sinTildes(x.estado), etapa: etapaNormal(x.etapa), material: digitos(x.codigoPorDefecto), desc: String(x.descripcion || '').trim(),
        recetas: [], fechaRegistro: fechaDe(x.fechaRegistro), sol: String(x.solicitud || '').trim(),
      });
    }
  }
  const porLinaje = new Map(), porCodigo = new Map(), porMaterial = new Map();
  const agregar = (m, k, v) => { if (!k) return; let s = m.get(k); if (!s) m.set(k, (s = new Set())); s.add(v); };
  for (const v of versiones) {
    if (!porLinaje.has(v.linaje)) porLinaje.set(v.linaje, []);
    porLinaje.get(v.linaje).push(v);
    agregar(porCodigo, v.rmd, v.linaje);
    agregar(porMaterial, v.material, v.linaje);
    for (const r of v.recetas) agregar(porMaterial, r, v.linaje);
  }
  // Órdenes de producción (las que inician desde la última sincronización y hasta 14 días después).
  const opsV = valores[CLAVES.ops];
  const ops = opsV && Array.isArray(opsV.ops) ? opsV.ops.map((o) => ({
    orden: String(o.orden || '').trim(), lote: String(o.lote || '').trim().toUpperCase(), material: digitos(o.material),
    desc: String(o.desc || '').trim(), rmd: String(o.rmd || '').trim(), inicio: fechaDe(o.inicio), centro: String(o.centro || '').trim(),
  })).filter((o) => o.orden) : [];
  const porOrden = new Map(), porLote = new Map(), opsPorMaterial = new Map(), opsPorRmd = new Map();
  const empujar = (m, k, o) => { if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(o); };
  for (const o of ops) {
    porOrden.set(o.orden, o);
    empujar(porLote, o.lote, o);
    empujar(opsPorMaterial, o.material, o);
    empujar(opsPorRmd, o.rmd, o);
  }
  // Flujo de aprobación de Producción de los Ingresados: [código, solicitud, versión, etapa, planta, estado (Producción
  // Estado del portal: ENVIADO, APROBADO, RECHAZADO…), jefe, gerente, envío al jefe, rechazado, rechazado por, motivo].
  const flujoV = valores[CLAVES.flujo];
  const flujo = new Map();
  for (const x of (flujoV && Array.isArray(flujoV.items) ? flujoV.items : [])) {
    if (!Array.isArray(x) || !String(x[0] || '').trim()) continue;
    const est = String(x[5] || '').trim();
    flujo.set(`${String(x[0]).trim()}|${Number(x[2]) || 0}`, {
      estado: est, devuelto: /DEVUEL|RECHAZ/i.test(est), jefes: personasDe(x[6]), gerentes: personasDe(x[7]),
      envioJefe: fechaDe(x[8]), fechaDevuelto: fechaDe(x[9]), devueltoPor: String(x[10] || '').trim().replace(/^KMORENOM$/i, 'VMORENO'),
      motivo: String(x[11] || '').trim(),
    });
  }
  const generado = (preciso && preciso.generado) || fechas[CLAVES.preciso] || fechas[CLAVES.detalle] || '';
  const ix = {
    vacio: versiones.length === 0, conVivo, pulso: 0, cambio: [fechas[CLAVES.preciso], fechas[CLAVES.ops], conVivo && vivo.generado].filter(Boolean).join('~'), versiones, porLinaje, porCodigo, porMaterial, detalle, porOrden, porLote, opsPorMaterial, opsPorRmd, flujo,
    buscador: [], generado: fechaDe(generado), opsDesde: fechaDe(opsV && opsV.desde), opsHasta: fechaDe(opsV && opsV.hasta), opsGenerado: fechaDe(opsV && opsV.generado),
    _res: new Map(), _porCc: null,
  };
  // Buscador por descripción: una entrada por master que se muestra (con una versión Autorizada, Ingresada o Suspendida),
  // con la descripción de su versión principal (la vigente, la que está en curso o la suspendida).
  for (const linaje of porLinaje.keys()) {
    const r = resumenFamilia(ix, linaje);
    if (!r || !r.visible || !r.rmd || !r.desc) continue;
    ix.buscador.push({ linaje, desc: r.desc, etapa: r.etapa, terminos: terminosDe(r.desc), plano: plano(r.desc), inicios: enPalabras(r.desc) });
  }
  return ix;
}

// ---------------------------------------------------------------- consultas

const familia = (ix, linaje) => ix.porLinaje.get(linaje) || [];
const delDetalle = (ix, v) => (v ? ix.detalle.get(`${v.rmd}|${v.version}|${v.etapa}`) || null : null);

/** Controles de cambio de una versión (de sus Observaciones), o null si no hay Observaciones. */
function ccDeVersion(ix, v) {
  const d = delDetalle(ix, v);
  return d && d.observacion ? ccDeObservacion(d.observacion) : null;
}

/** Órdenes próximas de un master: las que ya tienen ese RMD y las de sus materiales que aún no tienen otro. */
function opsDeFamilia(ix, r) {
  const vistas = new Set(), out = [];
  const poner = (o) => { if (!vistas.has(o.orden)) { vistas.add(o.orden); out.push(o); } };
  for (const o of ix.opsPorRmd.get(r.rmd) || []) poner(o);
  for (const m of r.materiales) for (const o of ix.opsPorMaterial.get(m) || []) if (!o.rmd || o.rmd === r.rmd) poner(o);
  return out.sort((a, b) => (a.inicio ? a.inicio.getTime() : Infinity) - (b.inicio ? b.inicio.getTime() : Infinity));
}

/**
 * Dónde va la versión Ingresada: 'ingresada' (aún no se envía), 'produccion' (la revisan el jefe o el gerente), 'aprobada' (por
 * Producción; falta que Documentación Técnica la autorice) o 'devuelta'. '' si no hay versión en curso.
 */
function pasoDelFlujo(r) {
  if (!r.ingresada) return '';
  const t = sinTildes(r.produccionEstado || (r.flujo && r.flujo.estado));
  if ((r.flujo && r.flujo.devuelto) || /DEVUEL|RECHAZ/.test(t)) return 'devuelta';
  if (/APROB/.test(t)) return 'aprobada';
  if (/ENVIAD|PRODUCCION|REVISION/.test(t)) return 'produccion';
  return 'ingresada';
}

/**
 * Resumen de un master tal como se ve en el portal: vigente (última Autorizada), versión en curso (Ingresada más nueva) con su
 * flujo de Producción, o la última Suspendida si no tiene ninguna de las dos. Solo cuentan los Autorizados, Ingresados y
 * Suspendidos (visible); las solicitudes, los Cancelados y los Inactivos no se muestran.
 */
export function resumenFamilia(ix, linaje) {
  if (ix._res && ix._res.has(linaje)) return ix._res.get(linaje);
  const vs = familia(ix, linaje).slice().sort((a, b) => b.version - a.version);
  if (!vs.length) return null;
  const conCodigo = vs.filter((v) => v.rmd);
  const visibles = conCodigo.filter((v) => VISIBLES.has(v.estadoN));
  const vigente = visibles.find((v) => v.estadoN === 'AUTORIZADO') || null;
  const ingresada = visibles.find((v) => v.estadoN === 'INGRESADO' && (!vigente || v.version > vigente.version)) || null;
  const reales = conCodigo.filter((v) => !NO_CUENTAN.has(v.estadoN) && !/^SOLICIT/.test(v.estadoN));
  const tope = reales[0] || null;
  const inactivo = Boolean(tope && tope.estadoN === 'INACTIVO');
  const suspendida = !vigente && !ingresada && !inactivo ? visibles.find((v) => v.estadoN === 'SUSPENDIDO') || null : null;
  const visible = Boolean(vigente || ingresada || suspendida);
  const ultima = ingresada || vigente || suspendida || tope || vs[0];
  const base = vigente || ingresada || suspendida || ultima;
  const d = delDetalle(ix, ultima) || delDetalle(ix, base) || {};
  const dv = delDetalle(ix, vigente);
  const di = delDetalle(ix, ingresada);
  const materiales = [...new Set([base, ingresada].filter(Boolean).flatMap((v) => [v.material, ...v.recetas]).filter(Boolean))];
  const r = {
    linaje, rmd: base.rmd || ultima.rmd || '', desc: base.desc || ultima.desc || '', etapa: base.etapa || ultima.etapa,
    material: base.material || ultima.material || '', materiales, planta: d.planta || (dv && dv.planta) || '', seccion: d.seccion || (dv && dv.seccion) || '',
    visible, inactivo, ultima, vigente, ingresada, suspendida,
    historial: visibles.map((v) => ({ version: v.version, estado: v.estadoN })),
    fechaAutorizacion: dv ? dv.fechaAutorizacion : null,
    fechaIngreso: ingresada ? ingresada.fechaRegistro || (di && di.fechaRegistro) || null : null,
    flujo: ingresada ? ix.flujo.get(`${ingresada.rmd}|${ingresada.version}`) || null : null,
    produccionEstado: di ? di.produccionEstado : '',
    soloCanceladas: !reales.length && !visibles.length,
  };
  r.paso = pasoDelFlujo(r);
  r.ops = visible ? opsDeFamilia(ix, r) : [];
  // Los controles de cambio se leen de las Observaciones solo cuando se piden (la ficha, la búsqueda por CC).
  const memo = {};
  const perezoso = (k, v) => ({ enumerable: true, get: () => (k in memo ? memo[k] : (memo[k] = ccDeVersion(ix, v)) ) });
  Object.defineProperties(r, {
    ccVigente: perezoso('v', vigente || suspendida), ccEnCurso: perezoso('c', ingresada),
    motivoSusp: { enumerable: true, get: () => ('m' in memo ? memo.m : (memo.m = suspendida ? motivoSuspension((delDetalle(ix, suspendida) || {}).observacion) : '')) },
  });
  r.chip = chipDe(r);
  if (ix._res) ix._res.set(linaje, r);
  return r;
}

/** Etiqueta y tono del master (lo primero que se lee): vigente, en aprobación, devuelta, ingresada o suspendido. */
export function chipDe(r) {
  const en = r.ingresada;
  if (!r.visible) return { etiqueta: r.inactivo ? 'Inactivo' : r.soloCanceladas ? 'Cancelado' : 'Sin versión', tono: 'tenue' };
  if (en) {
    const [que, tono] = { devuelta: ['devuelta', 'alerta'], produccion: ['en aprobación', 'curso'], aprobada: ['por autorizar', 'curso'] }[r.paso] || ['ingresada', 'curso'];
    return { etiqueta: `v${en.version} ${que}`, tono };
  }
  if (r.vigente) return { etiqueta: `Vigente v${r.vigente.version}`, tono: 'ok' };
  return { etiqueta: `Suspendido v${r.suspendida.version}`, tono: 'alerta' };
}

// Los másters de reacondicionado (REA…) agrupan muchos productos como recetas: no son el Acondicionado de cada uno.
const PATRON_REA = /^(REAC?(?=[\s\-(.,]|$)|REACONDICIONAD)/;
export const esRea = (f) => PATRON_REA.test(String((f && f.desc) || '').toUpperCase());
export const sinRea = (fams) => (fams.some((f) => !esRea(f)) ? fams.filter((f) => !esRea(f)) : fams);

const porEtapaYNombre = (a, b) => ETAPAS.indexOf(a.etapa) - ETAPAS.indexOf(b.etapa) || a.desc.localeCompare(b.desc) || String(a.planta).localeCompare(String(b.planta));

/**
 * Masters (linajes) de un código de RMD, de un material o de un lote/orden, filtrados por etapa si se da.
 * familias: los que se muestran (Autorizados, Ingresados, Suspendidos); ocultas: los demás (para explicar por qué no salen).
 */
export function ubicar(ix, { rmd, material, op, etapa } = {}) {
  const linajes = new Set();
  let ops = [];
  if (rmd) for (const l of ix.porCodigo.get(String(rmd).trim()) || []) linajes.add(l);
  if (op) {
    ops = opsDe(ix, op);
    for (const o of ops) {
      if (o.rmd && ix.porCodigo.get(o.rmd)) for (const l of ix.porCodigo.get(o.rmd)) linajes.add(l);
      else for (const l of ix.porMaterial.get(o.material) || []) linajes.add(l);
    }
  }
  if (material) for (const l of ix.porMaterial.get(digitos(material)) || []) linajes.add(l);
  let lista = [...linajes].map((l) => resumenFamilia(ix, l)).filter(Boolean);
  if (etapa) lista = lista.filter((r) => r.etapa === etapaNormal(etapa));
  // Primero lo vigente y lo más reciente.
  lista.sort((a, b) => Number(Boolean(b.vigente)) - Number(Boolean(a.vigente)) || (b.ultima.version - a.ultima.version));
  return { familias: lista.filter((r) => r.visible && r.rmd), ocultas: lista.filter((r) => !r.visible), ops };
}

/** Órdenes que coinciden con un lote o un número de orden. */
export function opsDe(ix, valor) {
  const v = String(valor || '').trim().toUpperCase();
  if (!v) return [];
  const o = ix.porOrden.get(v);
  return o ? [o] : ix.porLote.get(v) || [];
}

/** ¿Qué es este número suelto? Lo decide con los datos: un RMD, una orden o lote, o un material. */
export function clasificarNumero(ix, n) {
  const v = String(n || '').trim().toUpperCase();
  const tipos = [];
  if (ix.porCodigo.has(v)) tipos.push('rmd');
  if (ix.porOrden.has(v) || ix.porLote.has(v)) tipos.push('op');
  if (ix.porMaterial.has(digitos(v)) && /^\d+$/.test(v)) tipos.push('material');
  return tipos;
}

/** Etapas en las que un material tiene RMD que se muestran (para preguntar solo por esas). */
export function etapasDeMaterial(ix, material) {
  const s = new Set();
  for (const l of ix.porMaterial.get(digitos(material)) || []) { const r = resumenFamilia(ix, l); if (r && r.visible) s.add(r.etapa); }
  return ETAPAS.filter((e) => s.has(e));
}

/** Descripción del material (la de su RMD más reciente). */
export function descripcionMaterial(ix, material) {
  let mejor = null;
  for (const l of ix.porMaterial.get(digitos(material)) || []) {
    for (const v of familia(ix, l)) if (v.material === digitos(material) && (!mejor || v.version > mejor.version)) mejor = v;
  }
  return mejor ? mejor.desc : '';
}

/** «PARACETAMOL 500 MG/5 ML» → « paracetamol 500 mg 5 ml», para comparar por el inicio de cada palabra. */
const enPalabras = (t) => ` ${separarCifras(t).replace(/[^a-z0-9ñ.%]+/g, ' ').trim()}`;

/** Masters cuyas palabras empiezan como lo escrito («para 500», mientras se escribe): primero los que empiezan por ahí. */
function buscarInicios(ix, texto) {
  const q = enPalabras(texto).split(' ').filter(Boolean);
  if (!q.length || !q.some((w) => w.length >= 2)) return [];
  // «jar» mientras se escribe «jarabe»: también vale su abreviatura («JBE»).
  const formas = q.map((w) => [w, ...new Set(w.length >= 3 ? [...ABREVIA].filter(([k]) => k.startsWith(w)).map(([, c]) => c) : [])]);
  return ix.buscador.filter((e) => formas.every((f) => f.some((w) => e.inicios.includes(` ${w}`))))
    .map((e) => ({ linaje: e.linaje, primero: e.inicios.startsWith(` ${q[0]}`) })).sort((a, b) => Number(b.primero) - Number(a.primero));
}

/** Cuántos masters llevan cada término en su nombre. */
function vocabulario(ix) {
  if (!ix._voc) {
    ix._voc = new Map();
    for (const e of ix.buscador) for (const w of e.terminos) ix._voc.set(w, (ix._voc.get(w) || 0) + 1);
  }
  return ix._voc;
}

/** Busca masters por la descripción del producto («paracetamol 500 tab»): coincidencia de palabras con tolerancia a errores. */
export function buscarProducto(ix, texto, { etapa, limite = 60 } = {}) {
  const q = palabrasDe(texto).filter((w) => !/^(x|rmd|rmds|estado|plantilla|plantillas|pdf|master|del|producto|productos|version|ficha|ver|buscar|todos|todas|presentaciones|presentacion)$/.test(w));
  if (!q.length) return [];
  const voc = vocabulario(ix);
  const terminos = q.map((w) => { const x = termino(w); return voc.has(x) ? x : formaParecida(w) || x; });
  const salida = [];
  for (const e of ix.buscador) {
    if (etapa && e.etapa !== etapaNormal(etapa)) continue;
    let puntos = 0, todos = true, dentro = false;
    for (const [i, t] of terminos.entries()) {
      if (e.terminos.has(t)) { puntos += /^\d/.test(t) ? 3 : 2; continue; }
      if (t.length >= 4 && [...e.terminos].some((x) => x.length >= 4 && distancia(x, t, 1) <= 1)) { puntos += 1.5; continue; }
      if (q[i].length >= 3 && !/^\d/.test(q[i]) && e.plano.includes(q[i])) { puntos += 1; dentro = true; continue; }
      todos = false;
    }
    if (puntos > 0) salida.push({ linaje: e.linaje, desc: e.desc, etapa: e.etapa, puntos: puntos + (todos ? 3 : 0), todos, fuerte: todos && !dentro });
  }
  salida.sort((a, b) => b.puntos - a.puntos || a.desc.localeCompare(b.desc));
  // Si hay masters con todas las palabras completas, los que solo las contienen dentro de otra palabra no se muestran.
  const fuertes = salida.filter((s) => s.fuerte), mejores = salida.filter((s) => s.todos);
  return (fuertes.length ? fuertes : mejores.length ? mejores : salida.filter((s) => s.puntos >= Math.max(2, terminos.length))).slice(0, limite);
}

/**
 * Todo lo que hay en el portal de un producto (por su nombre): sus RMD Autorizados, Ingresados y Suspendidos agrupados por
 * etapa, con cuántos están vigentes, en actualización o suspendidos.
 */
// Palabras que están en nombres de productos pero en un mensaje suelen ser otra cosa.
const COMUNES_EN_NOMBRES = new Set(['agua', 'linea', 'caja', 'cajas', 'sala', 'dias', 'sobre', 'sobres', 'bolsa', 'tubo', 'frasco', 'frascos', 'etiqueta', 'inspeccion', 'fracciones', 'original', 'nueva', 'nuevo', 'formula', 'para', 'polvo', 'solucion', 'muestra', 'medica', 'liquido']);
const RE_UNIDO = /^(?:\d+|x|de|con|en|la|y|mg|mcg|g|gr|kg|ml|l|ui|cc|%)$/;
/**
 * El nombre de un producto dentro de un mensaje («que el 4.4.20 dependa del 4.4.15 en ambroxol jarabe» → «ambroxol jarabe»): el tramo de
 * palabras que están en los nombres del catálogo y que empieza por una poco común. '' si no hay ninguno.
 */
export function nombreEnTexto(ix, texto, fuera = null) {
  const voc = vocabulario(ix);
  const limpio = plano(texto).replace(/(?<![\w.])\d+(?:\.\d+){2,}(?![\w.])/g, ' | ').replace(/\b(?:a|con|de)?\s*\d\s+decimal\w*/g, ' | ').replace(/[\n;:]+/g, ' | ');
  const ws = separarCifras(limpio).split(/[^a-z0-9ñ%|]+/).filter(Boolean);
  const veces = (w) => voc.get(termino(w)) || 0, raro = Math.max(12, ix.buscador.length * 0.05);
  const deFuera = (w) => Boolean(fuera && fuera(w));
  let mejor = null;
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (w.length < 4 || /\d/.test(w) || COMUNES_EN_NOMBRES.has(w) || ABREVIA.has(w) || deFuera(w)) continue;
    const n = veces(w);
    if (!n || n > raro) continue;
    let a = i, b = i;
    while (a > 0 && ws[a - 1].length >= 3 && !/^\d/.test(ws[a - 1]) && !deFuera(ws[a - 1]) && veces(ws[a - 1])) a -= 1;
    while (b + 1 < ws.length && ws[b + 1] !== '|' && !deFuera(ws[b + 1]) && (veces(ws[b + 1]) || RE_UNIDO.test(ws[b + 1]))) b += 1;
    while (b > i && RE_UNIDO.test(ws[b]) && !/^\d+$/.test(ws[b]) && !veces(ws[b])) b -= 1;
    const tramo = ws.slice(a, b + 1), puntos = tramo.reduce((s, y) => s + (veces(y) ? Math.log(1 + ix.buscador.length / veces(y)) : 0), 0);
    if (!mejor || puntos > mejor.puntos) mejor = { puntos, tramo };
    i = b;
  }
  return mejor ? mejor.tramo.filter((w) => !/^(de|la|en|y)$/.test(w)).join(' ') : '';
}

export function explorar(ix, texto, { etapas = [], limite = 40 } = {}) {
  const hits = buscarProducto(ix, texto, { limite: 400 });
  const exacto = Boolean(hits.length && hits[0].todos); // todas las palabras están en el nombre
  let fams = hits.map((h) => resumenFamilia(ix, h.linaje)).filter((r) => r && r.visible && r.rmd);
  if (etapas.length) fams = fams.filter((r) => etapas.includes(r.etapa));
  const total = fams.length;
  const recorte = fams.slice(0, limite).sort(porEtapaYNombre);
  const grupos = ETAPAS.map((etapa) => ({ etapa, items: recorte.filter((r) => r.etapa === etapa) })).filter((g) => g.items.length);
  return { total, exacto, mas: Math.max(0, total - recorte.length), grupos, familias: recorte, cuentas: cuentasDe(fams) };
}

export function cuentasDe(fams) {
  const c = { vigentes: 0, enCurso: 0, suspendidos: 0 };
  for (const r of fams) {
    if (r.vigente) c.vigentes++;
    if (r.ingresada) c.enCurso++;
    if (!r.vigente && !r.ingresada) c.suspendidos++;
  }
  return c;
}

// ---------------------------------------------------------------- filtros, como los de la lista del portal

const recientes = (f) => (a, b) => (f(b) ? f(b).getTime() : 0) - (f(a) ? f(a).getTime() : 0);
const envio = (r) => (r.flujo ? r.flujo.envioJefe : null);
/**
 * Por qué se filtra: su nombre, el texto de los listados, quién entra, la fecha que cuenta y el orden (antiguos: primero lo que
 * lleva más tiempo esperando). alias: no es una situación propia, junta otras.
 */
export const SITUACIONES = {
  vigentes: { nombre: 'Autorizados', texto: 'con versión Autorizada', uno: 'con versión Autorizada', de: (r) => Boolean(r.vigente), fecha: (r) => r.fechaAutorizacion },
  curso: { nombre: 'Ingresados', texto: 'con una versión Ingresada', uno: 'con una versión Ingresada', de: (r) => Boolean(r.ingresada), fecha: (r) => r.fechaIngreso },
  aprobacion: { nombre: 'En aprobación', texto: 'en aprobación de Producción', uno: 'en aprobación de Producción', de: (r) => r.paso === 'produccion', fecha: envio, antiguos: true },
  autorizar: { nombre: 'Por autorizar', texto: 'aprobados por Producción y por autorizar', uno: 'aprobado por Producción y por autorizar', de: (r) => r.paso === 'aprobada', fecha: envio, antiguos: true },
  devueltos: { nombre: 'Devueltos', texto: 'devueltos por Producción', uno: 'devuelto por Producción', de: (r) => r.paso === 'devuelta', fecha: (r) => (r.flujo ? r.flujo.fechaDevuelto : null) },
  suspendidos: { nombre: 'Suspendidos', texto: 'Suspendidos', uno: 'Suspendido', de: (r) => Boolean(r.suspendida), fecha: () => null },
  flujo: { nombre: 'En el flujo', texto: 'en el flujo de aprobación', uno: 'en el flujo de aprobación', de: (r) => ['produccion', 'aprobada', 'devuelta'].includes(r.paso), fecha: envio, antiguos: true, alias: true },
};
const PROPIAS = Object.keys(SITUACIONES).filter((k) => !SITUACIONES[k].alias);

/** Fecha y hora de Lima en ISO (UTC-5 todo el año). Con miles de RMD por lista, toLocaleDateString es demasiado lento. */
const enLima = (d) => new Date(d.getTime() - 5 * 3600 * 1000).toISOString();
/** Día de Lima (AAAA-MM-DD) de una fecha. */
export const diaLima = (d) => (d ? enLima(d).slice(0, 10) : '');

const personasFlujo = (r) => (r.flujo ? [...r.flujo.jefes, ...r.flujo.gerentes].map((p) => p.nombre) : []);
/** Jefes y gerentes con versiones en su bandeja: [{ nombre, palabras }]. */
function revisores(ix) {
  if (!ix._revisores) {
    const m = new Map();
    for (const f of ix.flujo.values()) for (const p of [...f.jefes, ...f.gerentes]) if (!m.has(p.nombre)) m.set(p.nombre, { nombre: p.nombre, palabras: new Set(palabras(p.nombre).filter((w) => w.length >= 3)) });
    ix._revisores = [...m.values()];
  }
  return ix._revisores;
}

/**
 * El jefe o gerente nombrado en un mensaje («qué tiene pendiente Juan Pérez», «lo de Pérez»), o null. Con una sola palabra pueden
 * ser varios; no vale si esa palabra también es parte del nombre de un producto.
 * @returns {{nombres: string[], texto: string, palabras: string[]} | null}
 */
export function buscarRevisor(ix, texto) {
  const q = [...new Set(palabras(texto).filter((w) => w.length >= 3 && !/\d/.test(w)))];
  let mejores = [], puntos = 0;
  for (const p of revisores(ix)) {
    const c = q.filter((w) => p.palabras.has(w));
    if (!c.length || c.length < puntos) continue;
    if (c.length > puntos) { mejores = []; puntos = c.length; }
    mejores.push({ nombre: p.nombre, c });
  }
  if (!mejores.length) return null;
  if (puntos === 1) {
    if (!ix._terminos) ix._terminos = new Set(ix.buscador.flatMap((e) => [...e.terminos]));
    mejores = mejores.filter((m) => !ix._terminos.has(raiz(m.c[0])));
    if (!mejores.length) return null;
  }
  const usadas = [...new Set(mejores.flatMap((m) => m.c))];
  return { nombres: mejores.map((m) => m.nombre), texto: mejores.length === 1 ? mejores[0].nombre : nombrePropio(usadas.join(' ')), palabras: usadas };
}

/**
 * Los RMD que cumplen un filtro: situación (SITUACIONES), etapas, planta, nombre del producto, revisor (nombres de jefes o
 * gerentes) y días { desde, hasta } de la fecha de esa situación.
 */
export function filtrar(ix, { situacion = '', etapas = [], planta = '', texto = '', revisor = [], desde = '', hasta = '' } = {}) {
  const S = SITUACIONES[situacion] || null;
  const linajes = texto ? buscarProducto(ix, texto, { limite: 1000 }).filter((h) => h.todos).map((h) => h.linaje) : [...ix.porLinaje.keys()];
  const fams = [];
  for (const l of linajes) {
    const r = resumenFamilia(ix, l);
    if (!r || !r.visible || !r.rmd) continue;
    if (S && !S.de(r)) continue;
    if (etapas.length && !etapas.includes(r.etapa)) continue;
    if (planta && r.planta !== planta) continue;
    if (revisor.length && !personasFlujo(r).some((n) => revisor.includes(n))) continue;
    if (desde || hasta) {
      const dia = diaLima((S || SITUACIONES.vigentes).fecha(r));
      if (!dia || (desde && dia < desde) || (hasta && dia > hasta)) continue;
    }
    fams.push(r);
  }
  const f = S && S.fecha;
  fams.sort((a, b) => (f ? (S.antiguos ? -1 : 1) * recientes(f)(a, b) : 0) || porEtapaYNombre(a, b));
  return { total: fams.length, familias: fams, cuentas: cuentasDe(fams) };
}

/** Los RMD que se muestran, una sola vez por índice. */
function visibles(ix) {
  if (!ix._visibles) ix._visibles = [...ix.porLinaje.keys()].map((l) => resumenFamilia(ix, l)).filter((r) => r && r.visible && r.rmd);
  return ix._visibles;
}

const contar = (fams) => Object.fromEntries(PROPIAS.map((k) => [k, fams.filter(SITUACIONES[k].de).length]));

/** Lo que hay en el portal en este momento, en números. */
export function panorama(ix) {
  if (!ix._panorama) {
    const o = proximasOrdenes(ix, { limite: 1 });
    ix._panorama = { total: visibles(ix).length, ...contar(visibles(ix)), ordenes: o.total, ordenesSinVigente: o.sinVigente };
  }
  return { ...ix._panorama, frescura: textoFrescura(ix), generado: ix.generado ? ix.generado.toISOString() : null, enVivo: enVivo(ix) };
}

// ---------------------------------------------------------------- explorador del chat web

const NOMBRE_ETAPA = { FABRICACION: 'Fabricación', ENVASE: 'Envase', RECUBRIMIENTO: 'Recubrimiento', INSPECCION: 'Inspección', ACONDICIONADO: 'Acondicionado' };
export const nombreEtapa = (e) => NOMBRE_ETAPA[e] || nombrePropio(e);

/** Lo último que pasó con el RMD: { fecha, texto } o null. */
function movimiento(r) {
  if (r._mov === undefined) {
    const f = r.flujo || {}, en = r.ingresada ? `v${r.ingresada.version}` : '';
    const m = [
      r.paso === 'devuelta' && f.fechaDevuelto && [f.fechaDevuelto, `${en} devuelta`],
      ['produccion', 'aprobada'].includes(r.paso) && f.envioJefe && [f.envioJefe, `${en} enviada`],
      r.fechaIngreso && [r.fechaIngreso, `${en} ingresada`],
      r.fechaAutorizacion && [r.fechaAutorizacion, `v${r.vigente.version} autorizada`],
    ].filter(Boolean).sort((a, b) => b[0] - a[0])[0];
    r._mov = m ? { fecha: m[0], texto: `${m[1]} el ${fmtFecha(m[0])}` } : null;
  }
  return r._mov;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
/** Encabezado de una fecha en una lista («Hoy», «Ayer», «Esta semana», «Este mes», «Noviembre de 2026»). */
function tramo(fecha, ahora) {
  const dia = diaLima(fecha), hoy = diaLima(ahora);
  if (!dia) return 'Sin fecha';
  const dias = Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${dia}T12:00:00Z`)) / 86400000);
  if (dias <= 0) return 'Hoy';
  if (dias === 1) return 'Ayer';
  const desdeLunes = (new Date(`${hoy}T12:00:00Z`).getUTCDay() + 6) % 7;
  if (dias <= desdeLunes) return 'Esta semana';
  if (dia.slice(0, 7) === hoy.slice(0, 7)) return 'Este mes';
  return `${MESES[Number(dia.slice(5, 7)) - 1].replace(/^./, (c) => c.toUpperCase())} de ${dia.slice(0, 4)}`;
}

const RE_CC_ESCRITO = /^\s*(?:cc|nc|des|control de cambios?)?\s*[-:]?\s*(?:20)?(\d{2})\s*[-–]\s*(\d{1,4})/i;
const RE_CODIGO_ESCRITO = /^[A-Z]{0,3}\d[\dA-Z-]*$/;

/** Los RMD de lo que se escribe en el buscador: un control de cambio, códigos (o su inicio) o el nombre de un producto. */
function buscarTexto(ix, texto) {
  const v = String(texto || '').trim(), sueltos = v.toUpperCase().split(/[\s,;]+/).filter(Boolean);
  const cc = RE_CC_ESCRITO.exec(v);
  if (cc) {
    const inicio = `${cc[1]}-${cc[2]}`, m = new Map();
    const codigos = [...indiceCc(ix).keys()].filter((c) => c.startsWith(inicio)).sort((a, b) => a.length - b.length || a.localeCompare(b));
    for (const c of codigos.slice(0, 20)) for (const r of buscarCc(ix, c)) if (!m.has(r.linaje)) m.set(r.linaje, { r: resumenFamilia(ix, r.linaje), nota: `${c}: ${r.situacion.texto}` });
    return { fams: [...m.values()].map((x) => x.r), notas: new Map([...m].map(([l, x]) => [l, x.nota])), parecidos: false };
  }
  if (sueltos.length && sueltos.every((c) => RE_CODIGO_ESCRITO.test(c)) && (sueltos.length === 1 || sueltos.every((c) => c.length >= 5))) {
    const ls = new Set(), exacto = sueltos.length > 1;
    const va = (k, c) => (exacto ? k === c : k.startsWith(c));
    for (const c of sueltos) {
      for (const m of [ix.porCodigo, ix.porMaterial]) for (const [k, x] of m) if (va(k, c)) for (const l of x) ls.add(l);
      for (const o of ix.porOrden.values()) {
        if (!va(o.orden, c) && !va(o.lote, c)) continue;
        for (const l of (o.rmd && ix.porCodigo.get(o.rmd)) || ix.porMaterial.get(o.material) || []) ls.add(l);
      }
    }
    return { fams: [...ls].map((l) => resumenFamilia(ix, l)).filter((r) => r && r.visible && r.rmd), notas: null, parecidos: false };
  }
  const inicios = buscarInicios(ix, v);
  if (inicios.length) return { fams: inicios.map((h) => resumenFamilia(ix, h.linaje)), notas: null, parecidos: false };
  const hits = buscarProducto(ix, v, { limite: 3000 });
  const todos = Boolean(hits.length && hits[0].todos);
  return { fams: (todos ? hits.filter((h) => h.todos) : hits.slice(0, 60)).map((h) => resumenFamilia(ix, h.linaje)).filter((r) => r && r.visible && r.rmd), notas: null, parecidos: hits.length > 0 && !todos };
}

/** Agrupa filas consecutivas por su encabezado. */
function agrupar(filas) {
  const grupos = [];
  for (const { grupo, ...item } of filas) {
    if (!grupos.length || grupos.at(-1).titulo !== grupo) grupos.push({ titulo: grupo, items: [] });
    grupos.at(-1).items.push(item);
  }
  return grupos;
}

/** Los RMD que entran con esos filtros, en su orden, y lo que hace falta para contar los demás. */
function seleccionar(ix, { texto = '', situacion = '', etapas = [], planta = '' }) {
  const v = String(texto || '').trim(), S = SITUACIONES[situacion] || null;
  const b = v ? buscarTexto(ix, v) : { fams: visibles(ix), notas: null, parecidos: false };
  const enEtapa = (r) => !etapas.length || etapas.includes(r.etapa), enPlanta = (r) => !planta || r.planta === planta, enSituacion = (r) => !S || S.de(r);
  const deEtapaYPlanta = b.fams.filter((r) => enEtapa(r) && enPlanta(r)), fams = deEtapaYPlanta.filter(enSituacion);
  const porFecha = S ? S.fecha : (r) => { const m = movimiento(r); return m && m.fecha; };
  const conFecha = situacion !== 'suspendidos' && !v;
  if (conFecha) fams.sort((a, c) => (S && S.antiguos ? -1 : 1) * recientes(porFecha)(a, c) || porEtapaYNombre(a, c));
  else fams.sort((a, c) => Number(esRea(a)) - Number(esRea(c)) || porEtapaYNombre(a, c));
  return { S, b, fams, deEtapaYPlanta, enEtapa, enPlanta, enSituacion, porFecha, conFecha };
}

/**
 * Una página del explorador: lo que hay en el portal con esos filtros, y cuántos hay de cada situación, etapa y planta para
 * seguir acotando. Sin texto, lo más reciente primero (o lo que espera hace más, en aprobación).
 */
export function explorador(ix, { texto = '', situacion = '', etapas = [], planta = '', offset = 0, limite = 40, ahora = new Date() } = {}) {
  if (situacion === 'ordenes') return exploradorOrdenes(ix, { texto, etapas, offset, limite });
  const { S, b, fams, deEtapaYPlanta, enEtapa, enPlanta, enSituacion, porFecha, conFecha } = seleccionar(ix, { texto, situacion, etapas, planta });
  const pagina = fams.slice(offset, offset + limite).map((r) => {
    const m = movimiento(r);
    return {
      grupo: conFecha ? tramo(porFecha(r), ahora) : nombreEtapa(r.etapa), linaje: r.linaje, rmd: r.rmd, titulo: r.desc || `RMD ${r.rmd}`, etapa: r.etapa, planta: r.planta,
      detalle: (b.notas && b.notas.get(r.linaje)) || (S && DETALLE[situacion] ? DETALLE[situacion](r) : m ? m.texto : r.motivoSusp), etiqueta: r.chip.etiqueta, tono: r.chip.tono,
    };
  });
  const cuenta = (campo, lista) => { const c = {}; for (const r of lista) if (r[campo]) c[r[campo]] = (c[r[campo]] || 0) + 1; return c; };
  return {
    total: fams.length, mas: Math.max(0, fams.length - offset - pagina.length), grupos: agrupar(pagina), parecidos: b.parecidos,
    situaciones: { todos: deEtapaYPlanta.length, ...contar(deEtapaYPlanta) },
    etapas: cuenta('etapa', b.fams.filter((r) => enPlanta(r) && enSituacion(r))), plantas: cuenta('planta', b.fams.filter((r) => enEtapa(r) && enSituacion(r))),
    frescura: textoFrescura(ix),
  };
}

const diaLargo = (d) => (d ? d.toLocaleDateString('es-PE', { timeZone: 'America/Lima', weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase()) : 'Sin fecha');

/** Las órdenes que vienen, por día, con el RMD de cada una. */
function exploradorOrdenes(ix, { texto = '', etapas = [], offset = 0, limite = 40 } = {}) {
  const v = String(texto || '').trim(), codigo = v && RE_CODIGO_ESCRITO.test(v.toUpperCase()) ? v.toUpperCase() : '';
  const r = proximasOrdenes(ix, { etapas, texto: codigo ? '' : v, limite: Infinity });
  const lista = codigo ? r.ordenes.filter((x) => [x.op.orden, x.op.lote, x.op.material].some((k) => k && k.startsWith(codigo))) : r.ordenes;
  const pagina = lista.slice(offset, offset + limite).map(({ op, fams, etapas: et }) => {
    const f = fams.find((x) => x.vigente) || fams.find((x) => x.ingresada) || fams[0] || null;
    const sin = !fams.some((x) => x.vigente);
    return {
      grupo: diaLargo(op.inicio), linaje: f ? f.linaje : '', rmd: f ? f.rmd : '', titulo: (f && f.desc) || op.desc || op.material, etapa: et.length === 1 ? et[0] : '', planta: { 1020: 'ATE', 1021: 'LIMA' }[op.centro] || '',
      detalle: `Orden ${op.orden}${op.lote && op.lote !== op.orden ? ` · lote ${op.lote}` : ''}`, orden: op.orden,
      etiqueta: sin ? (f && f.ingresada ? `v${f.ingresada.version} sin autorizar` : 'Sin RMD vigente') : 'RMD vigente', tono: sin ? 'alerta' : 'ok',
    };
  });
  return {
    total: lista.length, mas: Math.max(0, lista.length - offset - pagina.length), grupos: agrupar(pagina), parecidos: false,
    sinVigente: lista.filter((x) => !x.fams.some((f) => f.vigente)).length, situaciones: null, etapas: null, plantas: null, frescura: textoFrescura(ix),
  };
}

const FECHA = 'fecha';
// Columnas del Excel: [título, ancho, valor, tipo].
const COLUMNAS_RMD = [
  ['RMD', 13, (r) => r.rmd], ['Descripción', 48, (r) => r.desc], ['Etapa', 15, (r) => nombreEtapa(r.etapa)], ['Planta', 8, (r) => r.planta], ['Sección', 20, (r) => r.seccion],
  ['Material', 12, (r) => r.material], ['Estado', 18, (r) => r.chip.etiqueta], ['Versión vigente', 9, (r) => (r.vigente ? r.vigente.version : '')], ['Autorizada', 11, (r) => diaLima(r.fechaAutorizacion), FECHA],
  ['Versión en curso', 9, (r) => (r.ingresada ? r.ingresada.version : '')], ['Ingresada', 11, (r) => diaLima(r.fechaIngreso), FECHA], ['Enviada a Producción', 12, (r) => diaLima(envio(r)), FECHA],
  ['Jefe', 28, (r) => (r.flujo ? nombrar(r.flujo.jefes) : '')], ['Gerente', 28, (r) => (r.flujo ? nombrar(r.flujo.gerentes) : '')],
  ['Motivo (devuelta o suspendida)', 36, (r) => (r.paso === 'devuelta' && r.flujo ? String(r.flujo.motivo || '').replace(/\s+/g, ' ').slice(0, 600) : r.motivoSusp ? primeraMayuscula(r.motivoSusp) : '')],
  ['CC aplicados', 26, (r) => [...new Set([...(r.ccEnCurso ? r.ccEnCurso.aplicados : []), ...(r.ccVigente ? r.ccVigente.aplicados : [])])].join(', ')],
  ['CC pendientes', 18, (r) => ((r.ccEnCurso || r.ccVigente || {}).pendientes || []).join(', ')],
  ['Próxima orden', 13, (r) => (r.ops[0] ? r.ops[0].orden : '')], ['Lote', 11, (r) => (r.ops[0] ? r.ops[0].lote : '')], ['Inicio de la orden', 11, (r) => (r.ops[0] ? diaLima(r.ops[0].inicio) : ''), FECHA],
];
const COLUMNAS_ORDEN = [
  ['Inicio', 11, (x) => diaLima(x.op.inicio), FECHA], ['Orden', 13, (x) => x.op.orden], ['Lote', 11, (x) => x.op.lote], ['Material', 12, (x) => x.op.material],
  ['Producto', 48, (x) => x.op.desc || (x.f && x.f.desc) || ''], ['Planta', 8, (x) => ({ 1020: 'ATE', 1021: 'LIMA' })[x.op.centro] || (x.f && x.f.planta) || ''], ['Etapa', 15, (x) => (x.f ? nombreEtapa(x.f.etapa) : '')],
  ['RMD', 13, (x) => (x.f ? x.f.rmd : '')], ['Estado del RMD', 20, (x) => (x.f ? x.f.chip.etiqueta : 'Sin RMD')], ['Con RMD vigente', 10, (x) => (x.f && x.f.vigente ? 'Sí' : 'No')],
];

/**
 * Lo que muestra el explorador (o un listado del chat), completo y por columnas, para llevarlo a Excel. rmds: solo esos.
 * @returns {{titulo: string, columnas: {t: string, a: number, f?: true}[], filas: (string|number)[][], frescura: string}}
 */
export function exportar(ix, f = {}) {
  const S = SITUACIONES[f.situacion] || null, columnas = f.situacion === 'ordenes' ? COLUMNAS_ORDEN : COLUMNAS_RMD;
  let filas;
  if (f.situacion === 'ordenes') {
    const v = String(f.texto || '').trim(), codigo = v && RE_CODIGO_ESCRITO.test(v.toUpperCase()) ? v.toUpperCase() : '';
    filas = proximasOrdenes(ix, { etapas: f.etapas || [], texto: codigo ? '' : v, limite: Infinity }).ordenes
      .filter((x) => !codigo || [x.op.orden, x.op.lote, x.op.material].some((k) => k && k.startsWith(codigo)))
      .flatMap((x) => (x.fams.length ? x.fams.map((r) => ({ op: x.op, f: r })) : [{ op: x.op, f: null }]));
  } else if (f.rmds && f.rmds.length) {
    const s = new Set(f.rmds);
    filas = visibles(ix).filter((r) => s.has(r.rmd)).sort(porEtapaYNombre);
  } else if (f.cc) filas = buscarCc(ix, f.cc).map((r) => resumenFamilia(ix, r.linaje));
  else if (f.desde || f.hasta || (f.revisor && f.revisor.length)) filas = filtrar(ix, f).familias;
  else filas = seleccionar(ix, f).fams;
  const que = f.situacion === 'ordenes' ? 'Próximas órdenes' : f.rmds && f.rmds.length ? 'RMD elegidos' : S ? S.nombre : 'RMD';
  return {
    titulo: [que, ...(f.etapas || []).map(nombreEtapa), f.planta && `Planta ${f.planta}`, f.texto || f.cc].filter(Boolean).join(' - '),
    columnas: columnas.map(([t, a, , tipo]) => ({ t, a, ...(tipo ? { f: true } : {}) })), filas: filas.slice(0, 20000).map((r) => columnas.map((c) => c[2](r) ?? '')), frescura: textoFrescura(ix),
  };
}

/** Nombre del producto sin la dosis ni la presentación: para ver todos sus RMD. */
export const nombreBase = (desc) => {
  const w = plano(desc).replace(/[^a-z0-9ñ% ]+/g, ' ').split(' ').filter(Boolean);
  const i = w.findIndex((x) => /\d/.test(x) || /^(x|tab|cap|jbe|jbo|crm|ung|sol|sus|iny|amp|gel|pvo|sob|got|ovu|sup|grn|granel)$/.test(x));
  return (i > 0 ? w.slice(0, i) : w.slice(0, 2)).join(' ');
};

/** Fase de la nomenclatura (1.ª palabra de las Observaciones, «20261022XX-F2»), o ''. */
const faseDe = (obs) => { const m = /(?:^|-)F(\d{1,2})(?:-?(R))?$/i.exec((String(obs || '').split(/\r?\n/)[0].trim().split(/\s+/)[0]) || ''); return m ? `Fase ${m[1]}${m[2] ? 'R' : ''}` : ''; };

/** Los pasos por los que va la versión Ingresada hasta quedar Autorizada, para dibujarlos. estado: hecho, actual, falta o devuelta. */
function pasosFlujo(r) {
  if (!r.ingresada) return [];
  const f = r.flujo || { jefes: [], gerentes: [] }, p = r.paso;
  const quien = [f.jefes.length && `Jefe: ${nombrar(f.jefes)}`, f.gerentes.length && `Gerente: ${nombrar(f.gerentes)}`].filter(Boolean).join(' · ');
  return [
    { titulo: 'Ingresada', detalle: fmtFecha(r.fechaIngreso), estado: p === 'ingresada' ? 'actual' : 'hecho' },
    { titulo: 'Producción', detalle: [f.envioJefe && `Enviada el ${fmtFecha(f.envioJefe)}`, quien].filter(Boolean).join(' · '), estado: { ingresada: 'falta', produccion: 'actual', devuelta: 'devuelta' }[p] || 'hecho' },
    { titulo: 'Documentación Técnica', detalle: '', estado: p === 'aprobada' ? 'actual' : 'falta' },
    { titulo: 'Autorizada', detalle: '', estado: 'falta' },
  ];
}

/** Todo lo que se sabe de un RMD, por secciones, para la ficha del chat web. */
export function ficha(ix, linaje) {
  const r = resumenFamilia(ix, linaje);
  if (!r || !r.visible || !r.rmd) return null;
  const versiones = familia(ix, linaje).filter((v) => v.rmd && VISIBLES.has(v.estadoN)).sort((a, b) => b.version - a.version).map((v) => {
    const d = delDetalle(ix, v) || {}, cc = d.observacion ? ccDeObservacion(d.observacion) : { aplicados: [], pendientes: [] };
    const aut = d.fechaAutorizacion && v.estadoN !== 'INGRESADO' ? `autorizada el ${fmtFecha(d.fechaAutorizacion)}` : '';
    return {
      version: v.version, estado: NOMBRE_ESTADO[v.estadoN], motivo: v.estadoN === 'SUSPENDIDO' ? motivoSuspension(d.observacion) : '', fecha: aut || (v.fechaRegistro ? `ingresada el ${fmtFecha(v.fechaRegistro)}` : ''), fase: faseDe(d.observacion), aplicados: cc.aplicados, pendientes: cc.pendientes,
    };
  });
  const de = (v) => (v ? versiones.find((x) => x.version === v.version) || null : null);
  const base = nombreBase(r.desc), otras = /[a-zñ]{4,}/.test(base) ? explorar(ix, base, { limite: 400 }) : null;
  const fl = r.flujo || {};
  return {
    linaje, rmd: r.rmd, titulo: r.desc || `RMD ${r.rmd}`, etapa: r.etapa, planta: r.planta, seccion: r.seccion, etiqueta: r.chip.etiqueta, tono: r.chip.tono,
    vigente: de(r.vigente), suspendida: de(r.suspendida),
    curso: r.ingresada ? {
      ...de(r.ingresada), paso: r.paso, pasos: pasosFlujo(r), nota: primeraMayuscula(textoFlujo(r)),
      motivo: r.paso === 'devuelta' ? String(fl.motivo || '').replace(/\s+/g, ' ').slice(0, 600) : '',
    } : null,
    materiales: r.materiales.slice(0, 12).map((m) => ({ codigo: m, desc: descripcionMaterial(ix, m) })), masMateriales: Math.max(0, r.materiales.length - 12),
    ordenes: r.ops.slice(0, 8).map((o) => ({ orden: o.orden, lote: o.lote && o.lote !== o.orden ? o.lote : '', inicio: fmtFecha(o.inicio), desc: o.desc })), masOrdenes: Math.max(0, r.ops.length - 8),
    versiones: versiones.slice(0, 20), masVersiones: Math.max(0, versiones.length - 20),
    producto: base.toUpperCase(),
    otras: otras && otras.exacto ? otras.familias.filter((x) => x.linaje !== linaje).slice(0, 30).map((x) => ({ linaje: x.linaje, rmd: x.rmd, titulo: x.desc, etapa: x.etapa, planta: x.planta, etiqueta: x.chip.etiqueta, tono: x.chip.tono })) : [],
    frescura: textoFrescura(ix),
  };
}

/**
 * Sugerencias mientras se escribe: por el nombre del producto o por el inicio de un código de RMD, material, orden, lote o
 * control de cambio. envia = lo que se manda al asistente al elegirla.
 */
export function sugerir(ix, texto, limite = 8) {
  const v = String(texto || '').trim();
  if (v.length < 3) return [];
  const V = v.toUpperCase();
  const cc = V.match(/^(\d{2})\s*-\s*(\d{1,4})/);
  if (cc) {
    const inicio = `${cc[1]}-${cc[2]}`;
    return [...indiceCc(ix).keys()].filter((c) => c.startsWith(inicio)).sort().slice(0, limite)
      .map((c) => ({ titulo: c, detalle: 'Control de cambio', etiqueta: `${buscarCc(ix, c).length} RMD`, tono: 'tenue', envia: c }))
      .filter((s) => s.etiqueta !== '0 RMD');
  }
  const fila = (r, envia) => ({ ...filaLista(r), detalle: `${r.etapa} · RMD ${r.rmd}${r.planta ? ` · Planta ${r.planta}` : ''}`, envia: envia || `rmd ${r.rmd}` });
  if (/^[A-Z]{0,2}\d[\dA-Z-]*$/.test(V)) {
    const out = [], vistos = new Set();
    const poner = (l, envia) => { const r = resumenFamilia(ix, l); if (r && r.visible && r.rmd && !vistos.has(l) && out.length < limite) { vistos.add(l); out.push(fila(r, envia)); } };
    for (const [k, ls] of ix.porCodigo) if (out.length < limite && k.startsWith(V)) for (const l of ls) poner(l);
    for (const [k, ls] of ix.porMaterial) if (out.length < limite && k.startsWith(V)) for (const l of ls) poner(l);
    for (const o of ix.porOrden.values()) {
      if (out.length >= limite) break;
      if (o.orden.startsWith(V) || o.lote.startsWith(V)) {
        out.push({ titulo: o.desc || o.material, detalle: `Orden ${o.orden}${o.lote && o.lote !== o.orden ? ` · lote ${o.lote}` : ''}`, etiqueta: o.inicio ? fmtFecha(o.inicio) : 'Orden', tono: 'curso', envia: `orden ${o.orden}` });
      }
    }
    return out;
  }
  const inicios = buscarInicios(ix, v);
  const hits = sinRea((inicios.length ? inicios : buscarProducto(ix, v, { limite: 60 })).map((h) => resumenFamilia(ix, h.linaje)).filter((r) => r && r.visible));
  return hits.slice(0, limite).map((r) => fila(r));
}

/**
 * Órdenes que inician en los próximos días, con el RMD de cada una: qué se va a fabricar y si su RMD está listo.
 * @returns {{total: number, sinVigente: number, ordenes: {op: object, fams: object[], etapas: string[]}[]}}
 */
export function proximasOrdenes(ix, { etapas = [], texto = '', limite = 30 } = {}) {
  const linajes = texto ? new Set(buscarProducto(ix, texto, { limite: 400 }).map((h) => h.linaje)) : null;
  const todas = [];
  for (const op of ix.porOrden.values()) {
    const ls = op.rmd && ix.porCodigo.get(op.rmd) ? ix.porCodigo.get(op.rmd) : ix.porMaterial.get(op.material) || [];
    let fams = sinRea([...ls].map((l) => resumenFamilia(ix, l)).filter((r) => r && r.visible));
    if (etapas.length) fams = fams.filter((r) => etapas.includes(r.etapa));
    if ((etapas.length || linajes) && !fams.some((r) => !linajes || linajes.has(r.linaje))) continue;
    todas.push({ op, fams, etapas: ETAPAS.filter((e) => fams.some((r) => r.etapa === e)) });
  }
  todas.sort((a, b) => (a.op.inicio ? a.op.inicio.getTime() : Infinity) - (b.op.inicio ? b.op.inicio.getTime() : Infinity) || a.op.orden.localeCompare(b.op.orden));
  return { total: todas.length, sinVigente: todas.filter((x) => !x.fams.some((r) => r.vigente)).length, ordenes: todas.slice(0, limite) };
}

/** Controles de cambio nombrados en las Observaciones: código → versiones que lo nombran. */
function indiceCc(ix) {
  if (!ix._porCc) {
    const m = new Map();
    for (const vs of ix.porLinaje.values()) {
      for (const v of vs) {
        const d = delDetalle(ix, v);
        if (!d || !d.observacion || !/\d{2}\s*[-–]\s*\d{2,4}/.test(d.observacion)) continue;
        const cc = ccDeObservacion(d.observacion);
        for (const [tipo, lista] of [['aplicado', cc.aplicados], ['pendiente', cc.pendientes]]) {
          for (const c of lista) { if (!m.has(c)) m.set(c, []); m.get(c).push({ linaje: v.linaje, version: v.version, tipo }); }
        }
      }
    }
    ix._porCc = m;
  }
  return ix._porCc;
}

/** Los RMD que nombran un control de cambio en sus Observaciones: dónde está aplicado, dónde está pendiente y dónde va en curso. */
export function buscarCc(ix, codigo) {
  const porLinaje = new Map();
  for (const e of indiceCc(ix).get(codigo) || []) {
    if (!porLinaje.has(e.linaje)) porLinaje.set(e.linaje, []);
    porLinaje.get(e.linaje).push(e);
  }
  const salida = [];
  for (const [linaje, es] of porLinaje) {
    const r = resumenFamilia(ix, linaje);
    if (!r || !r.visible || !r.rmd) continue;
    const en = (v) => (v ? es.find((e) => e.version === v.version) : null);
    const vig = en(r.vigente), cur = en(r.ingresada);
    let situacion;
    if (cur && cur.tipo === 'aplicado') situacion = { clave: 'curso', texto: `se aplica en la v${r.ingresada.version} (en curso)` };
    else if (vig && vig.tipo === 'aplicado') situacion = { clave: 'aplicado', texto: `aplicado en la vigente v${r.vigente.version}` };
    else if (cur || vig) situacion = { clave: 'pendiente', texto: `pendiente en la v${(cur ? r.ingresada : r.vigente).version}` };
    else if (r.suspendida && en(r.suspendida)) situacion = { clave: en(r.suspendida).tipo, texto: `${en(r.suspendida).tipo} en la v${r.suspendida.version} (suspendida)` };
    else continue; // solo lo nombran versiones anteriores
    salida.push({ ...r, situacion });
  }
  return salida.sort(porEtapaYNombre);
}

// ---------------------------------------------------------------- textos

const fmtFecha = (d) => { const s = diaLima(d); return s && `${s.slice(8)}/${s.slice(5, 7)}/${s.slice(0, 4)}`; };
const fmtFechaHora = (d) => (d ? `${fmtFecha(d)} ${enLima(d).slice(11, 16)}` : '');
export { fmtFecha, fmtFechaHora };

const NOMBRE_ESTADO = { AUTORIZADO: 'Autorizada', INGRESADO: 'Ingresada', SUSPENDIDO: 'Suspendida', INACTIVO: 'Inactiva' };

const primeraMayuscula = (t) => String(t || '').replace(/^./, (c) => c.toUpperCase());

/** En qué va la versión Ingresada, en una frase ('' si no se sabe). */
export function textoFlujo(r) {
  const f = r.flujo || { jefes: [], gerentes: [] };
  const quien = [f.jefes.length && `jefe ${nombrar(f.jefes)}`, f.gerentes.length && `gerente ${nombrar(f.gerentes)}`].filter(Boolean).join(', ');
  switch (r.paso) {
    case 'devuelta':
      return `Producción la devolvió${f.fechaDevuelto ? ` el ${fmtFecha(f.fechaDevuelto)}` : ''}${f.devueltoPor ? ` (${f.devueltoPor})` : ''}${f.motivo ? `. Motivo: ${f.motivo.replace(/\s+/g, ' ').slice(0, 220)}` : ''}`;
    case 'aprobada': return `aprobada por Producción${quien ? ` (${quien})` : ''}; falta la autorización de Documentación Técnica`;
    case 'produccion': return `en aprobación de Producción${f.envioJefe ? ` desde el ${fmtFecha(f.envioJefe)}` : ''}${quien ? ` (${quien})` : ''}`;
    default: return /PEND/i.test(r.produccionEstado || '') ? 'aún no se envía a Producción para su aprobación' : '';
  }
}

export function textoOp(o) {
  const partes = [`orden ${o.orden}`];
  if (o.lote && o.lote !== o.orden) partes.push(`lote ${o.lote}`);
  return `${partes.join(', ')}${o.desc ? ` de ${o.material ? `${o.material} - ` : ''}${o.desc}` : ''}${o.inicio ? ` (inicia el ${fmtFecha(o.inicio)})` : ''}`;
}

const opCorta = (o) => `${o.orden}${o.lote && o.lote !== o.orden ? ` (lote ${o.lote})` : ''}${o.inicio ? `, inicia el ${fmtFecha(o.inicio)}` : ''}`;
const listaCc = (l) => (l.length <= 4 ? l.join(', ') : `${l.slice(0, 4).join(', ')} y ${l.length - 4} más`);

/** Ficha de un master, lista para el chat (y su versión en tarjeta para el chat web): lo mismo que se ve en el portal. */
export function textoEstado(r) {
  const lugar = [r.etapa, r.planta && `Planta ${r.planta}`, r.seccion].filter(Boolean).join(' · ');
  const titulo = `RMD ${r.rmd || r.linaje}${r.desc ? ` - ${r.desc}` : ''}`;
  const filas = [];
  if (!r.visible) {
    filas.push(['Estado', r.inactivo ? `Inactivo desde la v${r.ultima.version}: ya no se trabaja` : 'no tiene versiones Autorizadas, Ingresadas ni Suspendidas']);
  } else {
    if (r.vigente) filas.push(['Vigente', `v${r.vigente.version}${r.fechaAutorizacion ? `, autorizada el ${fmtFecha(r.fechaAutorizacion)}` : ''}`]);
    else if (r.ingresada) filas.push(['Vigente', 'aún no tiene una versión Autorizada']);
    else filas.push(['Vigente', `no tiene; la v${r.suspendida.version} está Suspendida${r.motivoSusp ? ` ${r.motivoSusp}`.replace(/^ producto/, ': producto') : ''}`]);
    if (r.ingresada) {
      const fl = textoFlujo(r);
      filas.push(['En curso', `v${r.ingresada.version} Ingresada${r.fechaIngreso ? ` el ${fmtFecha(r.fechaIngreso)}` : ''}${fl ? `; ${fl}` : ''}`]);
    }
    const cc = [];
    if (r.ccVigente && r.ccVigente.aplicados.length) cc.push(`${r.vigente ? 'vigente' : 'suspendida'}: ${listaCc(r.ccVigente.aplicados)}`);
    if (r.ccEnCurso && r.ccEnCurso.aplicados.length) cc.push(`en curso: ${listaCc(r.ccEnCurso.aplicados)}`);
    const pend = [...new Set([...(r.ccEnCurso ? r.ccEnCurso.pendientes : (r.ccVigente ? r.ccVigente.pendientes : []))])];
    if (pend.length) cc.push(`pendiente: ${listaCc(pend)}`);
    if (cc.length) filas.push(['Controles de cambio', cc.join(' · ')]);
    const otros = r.materiales.filter((m) => m !== r.material);
    if (r.material) filas.push(['Material', `${r.material}${otros.length ? ` (también ${otros.slice(0, 3).join(', ')}${otros.length > 3 ? ` y ${otros.length - 3} más` : ''})` : ''}`]);
    if (r.ops.length) filas.push(['Próximas órdenes', `${r.ops.slice(0, 2).map(opCorta).join('; ')}${r.ops.length > 2 ? ` y ${r.ops.length - 2} más` : ''}`]);
    if (r.historial.length > 1) {
      const h = r.historial.slice(0, 4).map((v) => `v${v.version} ${NOMBRE_ESTADO[v.estado] || v.estado}`);
      filas.push(['Versiones', `${h.join(' · ')}${r.historial.length > 4 ? ` (+${r.historial.length - 4})` : ''}`]);
    }
  }
  const texto = [titulo, lugar, ...filas.map(([k, v]) => `- ${k}: ${v}`)].filter(Boolean).join('\n');
  return { texto, tarjeta: { titulo, subtitulo: lugar, filas, etiqueta: r.chip.etiqueta, tono: r.chip.tono, rmd: r.rmd, linaje: r.visible ? r.linaje : '' } };
}

// Lo que importa de cada RMD según por qué se filtró: cuándo se autorizó o ingresó, quién lo tiene, por qué volvió.
const espera = (r) => { const f = r.flujo; return f ? [f.envioJefe && `desde el ${fmtFecha(f.envioJefe)}`, f.jefes.length && `jefe ${nombrar(f.jefes)}`, f.gerentes.length && `gerente ${nombrar(f.gerentes)}`].filter(Boolean).join(', ') : ''; };
const DETALLE = {
  vigentes: (r) => (r.fechaAutorizacion ? `v${r.vigente.version} autorizada el ${fmtFecha(r.fechaAutorizacion)}` : ''),
  curso: (r) => (r.fechaIngreso ? `v${r.ingresada.version} ingresada el ${fmtFecha(r.fechaIngreso)}` : ''),
  suspendidos: (r) => r.motivoSusp,
  aprobacion: espera,
  autorizar: espera,
  flujo: espera,
  devueltos: (r) => { const f = r.flujo || {}; return [f.fechaDevuelto && `el ${fmtFecha(f.fechaDevuelto)}`, f.devueltoPor && `por ${f.devueltoPor}`].filter(Boolean).join(' ') + (f.motivo ? `: ${f.motivo.replace(/\s+/g, ' ').slice(0, 90)}` : ''); },
};

/** Fila de una lista (explorar, búsqueda, filtro): título, detalle y etiqueta. */
export function filaLista(r, { situacion = '' } = {}) {
  const extra = DETALLE[situacion] ? DETALLE[situacion](r) : '';
  return {
    titulo: r.desc || `RMD ${r.rmd}`, rmd: r.rmd, etapa: r.etapa, linaje: r.linaje,
    detalle: [`RMD ${r.rmd}`, r.planta && `Planta ${r.planta}`, extra].filter(Boolean).join(' · '),
    etiqueta: r.chip.etiqueta, tono: r.chip.tono,
  };
}

export function textoFrescura(ix) {
  if (!ix || !ix.generado) return '';
  if (enVivo(ix)) return `En vivo desde SAP, al ${fmtFechaHora(ix.generado)}.`;
  const horas = (Date.now() - ix.generado.getTime()) / 3600000;
  const base = `Datos de SAP al ${fmtFechaHora(ix.generado)}`;
  return horas > 72 ? `${base}: tienen más de tres días, conviene consultarlo en SAP.` : `${base}.`;
}
