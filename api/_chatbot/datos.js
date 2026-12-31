// Datos de SAP que ya tiene Status RMD (tabla rmd_dashboard_kv de Supabase), para responder al instante sin esperar al
// ejecutor: versiones y estado de cada RMD (con sus Observaciones), órdenes de producción con su lote y el flujo de
// aprobación de Producción. Llegan con «Enviar a Status RMD» desde el portal. Solo lectura. Si no hay datos o no responde,
// el asistente sigue como antes (consulta en SAP con el ejecutor).
// Solo se muestran los RMD con una versión Autorizada, Ingresada o Suspendida: las solicitudes (aprobadas, rechazadas o
// por aprobar), los Cancelados y los Inactivos no salen en las listas.
import zlib from 'node:zlib';
import { sb } from './supabase.js';
import { plano, palabras, raiz, distancia } from './texto.js';
import { ccDeObservacion } from './observaciones.js';

const CLAVES = {
  preciso: 'val_rmd_preciso',
  detalle: 'val_rmd_autorizados_detalle',
  ops: 'val_op_sap',
  flujo: 'val_flujo_produccion',
};
const REVISAR_CADA_MS = 60 * 1000;
const ESPERA_MAX_MS = 4000; // primera carga lenta: se responde sin datos y la carga sigue para el próximo mensaje
const PLANTAS = { P1: 'ATE', P2: 'LIMA', ATE: 'ATE', LIMA: 'LIMA' };
export const ETAPAS = ['FABRICACION', 'ENVASE', 'RECUBRIMIENTO', 'INSPECCION', 'ACONDICIONADO'];
const NO_CUENTAN = new Set(['CANCELADO', 'SOLICITUD RECHAZADA']);
const VISIBLES = new Set(['AUTORIZADO', 'INGRESADO', 'SUSPENDIDO']);

const sinTildes = (t) => String(t || '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const digitos = (t) => String(t || '').replace(/\D/g, '');

/** Etapa del maestro llevada a las cinco de Producción («FABRICACIÓN» → FABRICACION). */
export function etapaNormal(t) {
  const e = sinTildes(t);
  return ETAPAS.find((x) => e === x || e.startsWith(x.slice(0, 5))) || e;
}

function descomprimir(v) {
  if (v && typeof v === 'object' && typeof v.__gz === 'string') {
    return JSON.parse(zlib.gunzipSync(Buffer.from(v.__gz, 'base64')).toString('utf8'));
  }
  return v;
}

const vacia = () => ({ revisado: 0, fechas: {}, valores: {}, indice: null, promesa: null, esperaHasta: 0 });
let cache = vacia();

/** Vacía la memoria (para las pruebas). */
export function olvidarDatos() {
  cache = vacia();
}

async function refrescar(c) {
  const nombres = Object.values(CLAVES);
  const filas = await sb(`rmd_dashboard_kv?select=key,updated_at&key=in.(${nombres.join(',')})`);
  const fechas = Object.fromEntries((filas || []).map((f) => [f.key, f.updated_at || '']));
  const cambiaron = nombres.filter((k) => fechas[k] && (fechas[k] !== c.fechas[k] || !(k in c.valores)));
  if (cambiaron.length) {
    const leidas = await Promise.all(cambiaron.map(async (k) => {
      const [f] = await sb(`rmd_dashboard_kv?select=value,updated_at&key=eq.${k}`);
      return [k, f ? descomprimir(f.value) : null];
    }));
    for (const [k, v] of leidas) c.valores[k] = v;
    c.indice = construirIndice(c.valores, fechas);
  } else if (!c.indice) {
    c.indice = construirIndice(c.valores, fechas);
  }
  c.fechas = fechas;
  c.revisado = Date.now();
  return c.indice;
}

/**
 * Índice de los datos (o null si no hay datos de SAP en Status RMD). Se revisa como mucho una vez por minuto si algo
 * cambió (una consulta liviana con las fechas) y solo se baja lo que cambió. Con datos en memoria no se espera esa
 * revisión; sin datos se espera como mucho ESPERA_MAX_MS por carga.
 */
export async function datosSap() {
  const util = (i) => (i && !i.vacio ? i : null);
  if (cache.indice && Date.now() - cache.revisado < REVISAR_CADA_MS) return util(cache.indice);
  if (!cache.promesa) {
    const c = cache;
    c.esperaHasta = Date.now() + ESPERA_MAX_MS;
    c.promesa = refrescar(c).catch((e) => {
      console.error('datos de Status RMD', e.message);
      c.revisado = Date.now() - REVISAR_CADA_MS + 15000; // reintenta en 15 s
      return c.indice;
    }).finally(() => { c.promesa = null; });
  }
  if (cache.indice) return util(cache.indice);
  let reloj;
  const plazo = new Promise((r) => { reloj = setTimeout(() => r(null), Math.max(0, cache.esperaHasta - Date.now())); });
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

export function construirIndice(valores, fechas = {}) {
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
  // Flujo de aprobación de Producción de los Ingresados: [código, solicitud, versión, etapa, planta, estado, jefe, gerente,
  // envío al jefe, rechazado, rechazado por, motivo].
  const flujoV = valores[CLAVES.flujo];
  const flujo = new Map();
  for (const x of (flujoV && Array.isArray(flujoV.items) ? flujoV.items : [])) {
    if (!Array.isArray(x) || !String(x[0] || '').trim()) continue;
    const est = String(x[5] || '').trim();
    flujo.set(`${String(x[0]).trim()}|${Number(x[2]) || 0}`, {
      estado: est, devuelto: /DEVUEL|RECHAZ/i.test(est), jefe: String(x[6] || '').trim(), gerente: String(x[7] || '').trim(),
      envioJefe: fechaDe(x[8]), fechaDevuelto: fechaDe(x[9]), devueltoPor: String(x[10] || '').trim(), motivo: String(x[11] || '').trim(),
    });
  }
  const generado = (preciso && preciso.generado) || fechas[CLAVES.preciso] || fechas[CLAVES.detalle] || '';
  const ix = {
    vacio: versiones.length === 0, versiones, porLinaje, porCodigo, porMaterial, detalle, porOrden, porLote, opsPorMaterial, opsPorRmd, flujo,
    buscador: [], generado: fechaDe(generado), opsDesde: fechaDe(opsV && opsV.desde), opsGenerado: fechaDe(opsV && opsV.generado),
    _res: new Map(), _porCc: null,
  };
  // Buscador por descripción: una entrada por master que se muestra (con una versión Autorizada, Ingresada o Suspendida),
  // con la descripción de su versión principal (la vigente, la que está en curso o la suspendida).
  for (const linaje of porLinaje.keys()) {
    const r = resumenFamilia(ix, linaje);
    if (!r || !r.visible || !r.rmd || !r.desc) continue;
    ix.buscador.push({ linaje, desc: r.desc, etapa: r.etapa, terminos: new Set(palabras(r.desc).map(raiz)), plano: plano(r.desc) });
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
  r.ops = visible ? opsDeFamilia(ix, r) : [];
  // Los controles de cambio se leen de las Observaciones solo cuando se piden (la ficha, la búsqueda por CC).
  const memo = {};
  const perezoso = (k, v) => ({ enumerable: true, get: () => (k in memo ? memo[k] : (memo[k] = ccDeVersion(ix, v)) ) });
  Object.defineProperties(r, { ccVigente: perezoso('v', vigente || suspendida), ccEnCurso: perezoso('c', ingresada) });
  r.chip = chipDe(r);
  if (ix._res) ix._res.set(linaje, r);
  return r;
}

/** Etiqueta y tono del master (lo primero que se lee): vigente, en aprobación, devuelta, ingresada o suspendido. */
export function chipDe(r) {
  const en = r.ingresada;
  if (!r.visible) return { etiqueta: r.inactivo ? 'Inactivo' : r.soloCanceladas ? 'Cancelado' : 'Sin versión', tono: 'tenue' };
  if (en && r.flujo && r.flujo.devuelto) return { etiqueta: `v${en.version} devuelta`, tono: 'alerta' };
  if (en && (r.flujo || /ENVIAD|APROB/i.test(r.produccionEstado || ''))) return { etiqueta: `v${en.version} en aprobación`, tono: 'curso' };
  if (en) return { etiqueta: `v${en.version} ingresada`, tono: 'curso' };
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

/** Busca masters por la descripción del producto («paracetamol 500 tab»): coincidencia de palabras con tolerancia a errores. */
export function buscarProducto(ix, texto, { etapa, limite = 60 } = {}) {
  const q = palabras(texto).filter((w) => !/^(rmd|rmds|estado|plantilla|plantillas|pdf|master|del|producto|productos|version|ficha|ver|buscar|todos|todas|presentaciones|presentacion)$/.test(w));
  if (!q.length) return [];
  const terminos = q.map(raiz);
  const salida = [];
  for (const e of ix.buscador) {
    if (etapa && e.etapa !== etapaNormal(etapa)) continue;
    let puntos = 0, todos = true;
    for (const [i, t] of terminos.entries()) {
      if (e.terminos.has(t)) { puntos += /^\d/.test(t) ? 3 : 2; continue; }
      if (t.length >= 4 && [...e.terminos].some((x) => x.length >= 4 && distancia(x, t, 1) <= 1)) { puntos += 1.5; continue; }
      if (q[i].length >= 3 && e.plano.includes(q[i])) { puntos += 1; continue; }
      todos = false;
    }
    if (puntos > 0) salida.push({ linaje: e.linaje, desc: e.desc, etapa: e.etapa, puntos: puntos + (todos ? 3 : 0), todos, fuerte: todos && puntos >= 1.5 * terminos.length });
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

const enFlujo = (r) => Boolean(r.ingresada && ((r.flujo && !r.flujo.devuelto) || (!r.flujo && /ENVIAD|APROB/i.test(r.produccionEstado || ''))));
const devuelto = (r) => Boolean(r.ingresada && r.flujo && r.flujo.devuelto);
const recientes = (f) => (a, b) => (f(b) ? f(b).getTime() : 0) - (f(a) ? f(a).getTime() : 0);
/** Por qué se filtra: su texto, quién entra, la fecha que cuenta y el orden. */
export const SITUACIONES = {
  vigentes: { texto: 'con versión Autorizada', uno: 'con versión Autorizada', de: (r) => Boolean(r.vigente), fecha: (r) => r.fechaAutorizacion },
  curso: { texto: 'con una versión Ingresada', uno: 'con una versión Ingresada', de: (r) => Boolean(r.ingresada), fecha: (r) => r.fechaIngreso },
  aprobacion: { texto: 'en el flujo de aprobación', uno: 'en el flujo de aprobación', de: enFlujo, fecha: (r) => (r.flujo ? r.flujo.envioJefe : null), antiguos: true },
  devueltos: { texto: 'devueltos por Producción', uno: 'devuelto por Producción', de: devuelto, fecha: (r) => (r.flujo ? r.flujo.fechaDevuelto : null) },
  suspendidos: { texto: 'Suspendidos', uno: 'Suspendido', de: (r) => Boolean(r.suspendida), fecha: () => null },
};

/** Día de Lima (AAAA-MM-DD) de una fecha. */
export const diaLima = (d) => (d ? d.toLocaleDateString('en-CA', { timeZone: 'America/Lima' }) : '');

/** Jefes y gerentes que tienen (o tuvieron) una versión en su bandeja, para reconocer su usuario en un mensaje. */
export function revisores(ix) {
  if (!ix._revisores) {
    ix._revisores = new Set();
    for (const f of ix.flujo.values()) for (const u of [f.jefe, f.gerente]) if (u) ix._revisores.add(u.toUpperCase());
  }
  return ix._revisores;
}

/**
 * Los RMD que cumplen un filtro: situación (SITUACIONES), etapas, planta, nombre del producto, revisor (jefe o gerente) y
 * días { desde, hasta } de la fecha de esa situación.
 */
export function filtrar(ix, { situacion = '', etapas = [], planta = '', texto = '', revisor = '', desde = '', hasta = '' } = {}) {
  const S = SITUACIONES[situacion] || null;
  const linajes = texto ? buscarProducto(ix, texto, { limite: 1000 }).filter((h) => h.todos).map((h) => h.linaje) : [...ix.porLinaje.keys()];
  const fams = [];
  for (const l of linajes) {
    const r = resumenFamilia(ix, l);
    if (!r || !r.visible || !r.rmd) continue;
    if (S && !S.de(r)) continue;
    if (etapas.length && !etapas.includes(r.etapa)) continue;
    if (planta && r.planta !== planta) continue;
    if (revisor && !(r.flujo && (r.flujo.jefe.toUpperCase() === revisor || r.flujo.gerente.toUpperCase() === revisor))) continue;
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

/** Lo que hay en el portal en este momento, en números. */
export function panorama(ix) {
  if (!ix._panorama) {
    const c = Object.fromEntries(Object.keys(SITUACIONES).map((k) => [k, 0]));
    let total = 0;
    for (const l of ix.porLinaje.keys()) {
      const r = resumenFamilia(ix, l);
      if (!r || !r.visible || !r.rmd) continue;
      total += 1;
      for (const k of Object.keys(SITUACIONES)) if (SITUACIONES[k].de(r)) c[k] += 1;
    }
    const o = proximasOrdenes(ix, { limite: 1 });
    ix._panorama = { total, ...c, ordenes: o.total, ordenesSinVigente: o.sinVigente };
  }
  return { ...ix._panorama, frescura: textoFrescura(ix) };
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
  const hits = sinRea(buscarProducto(ix, v, { limite: 60 }).map((h) => resumenFamilia(ix, h.linaje)).filter((r) => r && r.visible));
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

const fmtFecha = (d) => (d ? d.toLocaleDateString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
const fmtFechaHora = (d) => (d ? `${fmtFecha(d)} ${d.toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hour12: false })}` : '');
export { fmtFecha, fmtFechaHora };

const NOMBRE_ESTADO = { AUTORIZADO: 'Autorizada', INGRESADO: 'Ingresada', SUSPENDIDO: 'Suspendida', INACTIVO: 'Inactiva' };

export function textoFlujo(r) {
  const f = r.flujo;
  if (!f) {
    if (/PEND/i.test(r.produccionEstado)) return 'aún no se envía a Producción para su aprobación';
    if (/APROB/i.test(r.produccionEstado)) return 'aprobada por Producción; falta la autorización de Documentación Técnica';
    if (/ENVIAD/i.test(r.produccionEstado)) return 'en el flujo de aprobación de Producción';
    return '';
  }
  if (f.devuelto) {
    return `Producción la devolvió${f.fechaDevuelto ? ` el ${fmtFecha(f.fechaDevuelto)}` : ''}${f.devueltoPor ? ` (${f.devueltoPor})` : ''}` +
      `${f.motivo ? `. Motivo: ${f.motivo.replace(/\s+/g, ' ').slice(0, 220)}` : ''}`;
  }
  const partes = [f.estado ? `en el flujo de aprobación (${f.estado})` : 'en el flujo de aprobación de Producción'];
  if (f.jefe) partes.push(`jefe ${f.jefe}${f.envioJefe ? `, enviada el ${fmtFecha(f.envioJefe)}` : ''}`);
  else if (f.envioJefe) partes.push(`enviada al jefe el ${fmtFecha(f.envioJefe)}`);
  if (f.gerente) partes.push(`gerente ${f.gerente}`);
  return partes.join('; ');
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
    else filas.push(['Vigente', `no tiene; la v${r.suspendida.version} está Suspendida`]);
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
  return { texto, tarjeta: { titulo, subtitulo: lugar, filas, etiqueta: r.chip.etiqueta, tono: r.chip.tono, rmd: r.rmd } };
}

// Lo que importa de cada RMD según por qué se filtró: cuándo se autorizó o ingresó, quién lo tiene, por qué volvió.
const DETALLE = {
  vigentes: (r) => (r.fechaAutorizacion ? `autorizado el ${fmtFecha(r.fechaAutorizacion)}` : ''),
  curso: (r) => (r.fechaIngreso ? `v${r.ingresada.version} ingresada el ${fmtFecha(r.fechaIngreso)}` : ''),
  aprobacion: (r) => { const f = r.flujo || {}; return [f.jefe && `jefe ${f.jefe}`, f.envioJefe && `enviada el ${fmtFecha(f.envioJefe)}`].filter(Boolean).join(', '); },
  devueltos: (r) => { const f = r.flujo || {}; return [f.fechaDevuelto && `el ${fmtFecha(f.fechaDevuelto)}`, f.devueltoPor && `por ${f.devueltoPor}`].filter(Boolean).join(' ') + (f.motivo ? `: ${f.motivo.replace(/\s+/g, ' ').slice(0, 90)}` : ''); },
};

/** Fila de una lista (explorar, búsqueda, filtro): título, detalle y etiqueta. */
export function filaLista(r, { situacion = '' } = {}) {
  const extra = DETALLE[situacion] ? DETALLE[situacion](r) : '';
  return {
    titulo: r.desc || `RMD ${r.rmd}`, rmd: r.rmd, etapa: r.etapa,
    detalle: [`RMD ${r.rmd}`, r.planta && `Planta ${r.planta}`, extra].filter(Boolean).join(' · '),
    etiqueta: r.chip.etiqueta, tono: r.chip.tono,
  };
}

export function textoFrescura(ix) {
  if (!ix || !ix.generado) return '';
  const horas = (Date.now() - ix.generado.getTime()) / 3600000;
  const base = `Datos de SAP al ${fmtFechaHora(ix.generado)}`;
  return horas > 72 ? `${base}: tienen más de tres días, conviene consultarlo en SAP.` : `${base}.`;
}
