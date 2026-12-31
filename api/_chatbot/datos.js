// Datos de SAP que ya tiene Status RMD (tabla rmd_dashboard_kv de Supabase), para responder al instante sin esperar al
// ejecutor: versiones y estado de cada RMD, órdenes de producción con su lote y el flujo de aprobación de Producción.
// Llegan con «Enviar a Status RMD» desde el portal. Solo lectura. Si no hay datos o no responde, el asistente sigue como
// antes (consulta en SAP con el ejecutor).
import zlib from 'node:zlib';
import { sb } from './supabase.js';
import { plano, palabras, raiz, distancia } from './texto.js';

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
  // Detalle del Exportado (planta, fechas de autorización, estado del flujo de Producción) por código + versión + etapa.
  const detalle = new Map();
  const det = Array.isArray(valores[CLAVES.detalle]) ? valores[CLAVES.detalle] : [];
  for (const x of det) {
    if (!x || typeof x !== 'object') continue;
    const k = `${String(x.codigo || '').trim()}|${Number(x.version) || 0}|${etapaNormal(x.etapa)}`;
    detalle.set(k, {
      planta: PLANTAS[String(x.planta || '').trim().toUpperCase()] || String(x.planta || '').trim(),
      fechaAutorizacion: fechaDe(x.fechaAutorizacion), usuarioAutorizacion: String(x.usuarioAutorizacion || '').trim(),
      produccionEstado: String(x.produccionEstado || '').trim(), seccion: String(x.seccion || '').trim(),
      material: digitos(x.codigoPorDefecto),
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
  const porOrden = new Map(), porLote = new Map();
  for (const o of ops) {
    porOrden.set(o.orden, o);
    if (o.lote) { if (!porLote.has(o.lote)) porLote.set(o.lote, []); porLote.get(o.lote).push(o); }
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
  // Buscador por descripción: una entrada por master con la descripción de su última versión.
  const buscador = [];
  for (const [linaje, vs] of porLinaje) {
    const ult = vs.reduce((a, b) => (b.version > a.version ? b : a));
    if (!ult.desc) continue;
    const terminos = new Set(palabras(ult.desc).map(raiz));
    buscador.push({ linaje, desc: ult.desc, etapa: ult.etapa, terminos, plano: plano(ult.desc) });
  }
  const generado = (preciso && preciso.generado) || fechas[CLAVES.preciso] || fechas[CLAVES.detalle] || '';
  return {
    vacio: versiones.length === 0, versiones, porLinaje, porCodigo, porMaterial, detalle, porOrden, porLote, flujo, buscador,
    generado: fechaDe(generado), opsDesde: fechaDe(opsV && opsV.desde), opsGenerado: fechaDe(opsV && opsV.generado),
  };
}

// ---------------------------------------------------------------- consultas

const familia = (ix, linaje) => ix.porLinaje.get(linaje) || [];
const delDetalle = (ix, v) => ix.detalle.get(`${v.rmd}|${v.version}|${v.etapa}`) || null;

/** Resumen de un master: última versión, vigente (última Autorizada), lo que está en curso y su flujo de Producción. */
export function resumenFamilia(ix, linaje) {
  const vs = familia(ix, linaje).slice().sort((a, b) => b.version - a.version);
  if (!vs.length) return null;
  const validas = vs.filter((v) => !NO_CUENTAN.has(v.estadoN));
  const ultima = validas[0] || vs[0];
  const vigente = validas.find((v) => v.estadoN === 'AUTORIZADO') || null;
  const enCurso = validas.filter((v) => (!vigente || v.version > vigente.version) && /INGRESADO|SOLICIT/.test(v.estadoN));
  const ingresada = enCurso.find((v) => v.estadoN === 'INGRESADO') || null;
  const d = delDetalle(ix, ultima) || (vigente && delDetalle(ix, vigente)) || {};
  const dv = vigente ? delDetalle(ix, vigente) : null;
  const fl = ingresada ? ix.flujo.get(`${ingresada.rmd}|${ingresada.version}`) || null : null;
  const di = ingresada ? delDetalle(ix, ingresada) : null;
  return {
    linaje, rmd: ultima.rmd || (vigente && vigente.rmd) || '', desc: ultima.desc || (vigente && vigente.desc) || '', etapa: ultima.etapa,
    material: ultima.material || (vigente && vigente.material) || '', planta: d.planta || '', ultima, vigente, enCurso, ingresada,
    fechaAutorizacion: dv ? dv.fechaAutorizacion : null, flujo: fl, produccionEstado: di ? di.produccionEstado : '',
    soloCanceladas: !validas.length,
  };
}

/** Masters (linajes) de un código de RMD, de un material o de un lote/orden, filtrados por etapa si se da. */
export function ubicar(ix, { rmd, material, op, etapa } = {}) {
  let linajes = new Set(), ops = [];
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
  return { familias: lista, ops };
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

/** Etapas en las que un material tiene RMD (para preguntar solo por esas). */
export function etapasDeMaterial(ix, material) {
  const s = new Set();
  for (const l of ix.porMaterial.get(digitos(material)) || []) for (const v of familia(ix, l)) if (!NO_CUENTAN.has(v.estadoN)) s.add(v.etapa);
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
export function buscarProducto(ix, texto, { etapa, limite = 6 } = {}) {
  const q = palabras(texto).filter((w) => !/^(rmd|estado|plantilla|pdf|master|del|producto|version)$/.test(w));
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
    if (puntos > 0) salida.push({ linaje: e.linaje, desc: e.desc, etapa: e.etapa, puntos: puntos + (todos ? 3 : 0), todos });
  }
  salida.sort((a, b) => b.puntos - a.puntos || a.desc.localeCompare(b.desc));
  const mejores = salida.filter((s) => s.todos);
  return (mejores.length ? mejores : salida.filter((s) => s.puntos >= Math.max(2, terminos.length))).slice(0, limite);
}

// ---------------------------------------------------------------- textos

const fmtFecha = (d) => (d ? d.toLocaleDateString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
const fmtFechaHora = (d) => (d ? `${fmtFecha(d)} ${d.toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hour12: false })}` : '');
export { fmtFecha, fmtFechaHora };

function estadoCorto(v) {
  const e = v.estadoN;
  if (e === 'AUTORIZADO') return 'Autorizada';
  if (e === 'INGRESADO') return 'Ingresada';
  if (e === 'SUSPENDIDO') return 'Suspendida';
  if (e === 'INACTIVO') return 'Inactiva';
  if (e === 'SOLICITADO') return 'Solicitada (aún no se ingresa)';
  if (e === 'SOLICITUD APROBADA') return 'con la solicitud aprobada (por ingresar)';
  return v.estado || 'sin estado';
}

function textoFlujo(r) {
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

/** Líneas del estado de un master, listas para el chat (y su versión en tarjeta para el chat web). */
export function textoEstado(r) {
  const lugar = [r.etapa, r.planta && `Planta ${r.planta}`].filter(Boolean).join(' · ');
  const titulo = `RMD ${r.rmd || r.linaje}${r.desc ? ` - ${r.desc}` : ''}`;
  const filas = [];
  if (r.soloCanceladas) filas.push(['Estado', 'todas sus versiones están canceladas']);
  if (r.vigente) {
    filas.push(['Vigente', `v${r.vigente.version}${r.fechaAutorizacion ? `, autorizada el ${fmtFecha(r.fechaAutorizacion)}` : ''}`]);
  } else if (!r.soloCanceladas) {
    filas.push(['Vigente', 'no tiene una versión Autorizada']);
  }
  if (r.ultima && (!r.vigente || r.ultima.version !== r.vigente.version) && !r.soloCanceladas) {
    const fl = r.ingresada && r.ingresada.version === r.ultima.version ? textoFlujo(r) : '';
    filas.push(['Última', `v${r.ultima.version} ${estadoCorto(r.ultima)}${fl ? `; ${fl}` : ''}`]);
  }
  if (r.material) filas.push(['Material', r.material]);
  const texto = [titulo, lugar, ...filas.map(([k, v]) => `- ${k}: ${v}`)].filter(Boolean).join('\n');
  // Etiqueta y tono de la tarjeta del chat web: lo primero que se lee del RMD.
  const enCurso = r.ultima && (!r.vigente || r.ultima.version !== r.vigente.version) ? r.ultima : null;
  let etiqueta, tono;
  if (r.soloCanceladas) { etiqueta = 'Cancelado'; tono = 'tenue'; }
  else if (enCurso && r.flujo && r.flujo.devuelto) { etiqueta = `v${enCurso.version} devuelta`; tono = 'alerta'; }
  else if (enCurso && enCurso.estadoN === 'INGRESADO' && (r.flujo || /ENVIAD|APROB/i.test(r.produccionEstado || ''))) { etiqueta = `v${enCurso.version} en aprobación`; tono = 'curso'; }
  else if (enCurso && enCurso.estadoN === 'INGRESADO') { etiqueta = `v${enCurso.version} ingresada`; tono = 'curso'; }
  else if (r.vigente) { etiqueta = `Vigente v${r.vigente.version}`; tono = 'ok'; }
  else { etiqueta = 'Sin versión vigente'; tono = 'alerta'; }
  return { texto, tarjeta: { titulo, subtitulo: lugar, filas, etiqueta, tono } };
}

export function textoOp(o) {
  const partes = [`orden ${o.orden}`];
  if (o.lote && o.lote !== o.orden) partes.push(`lote ${o.lote}`);
  return `${partes.join(', ')}${o.desc ? ` de ${o.material ? `${o.material} - ` : ''}${o.desc}` : ''}${o.inicio ? ` (inicia el ${fmtFecha(o.inicio)})` : ''}`;
}

export function textoFrescura(ix) {
  if (!ix || !ix.generado) return '';
  const horas = (Date.now() - ix.generado.getTime()) / 3600000;
  const base = `Datos de SAP al ${fmtFechaHora(ix.generado)}`;
  return horas > 72 ? `${base}: tienen más de tres días, conviene consultarlo en SAP.` : `${base}.`;
}
