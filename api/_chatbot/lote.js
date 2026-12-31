// Pedidos de varios RMD a la vez, como llegan por correo: un producto con su material por etapa («Fabrica: 5000…»,
// «Envase: 5000…», «Aco: 6000…»), una tabla pegada («5000… ENV NOMBRE»), una lista de nombres o «todas sus
// presentaciones en ENV y ACO». Se parte por líneas (o por comas en una sola línea) y cada parte se busca en los datos de
// SAP. Solo lectura.
import { plano } from './texto.js';
import * as D from './datos.js';

export const LOTE_MAX = 20; // RMD por pedido (cada uno es una solicitud para el ejecutor)

const RE_VINETA = /^\s*(?:[-•*·▪●►➢✓]|\d{1,2}\s*[.)-](?!\d))\s*/;
const RE_NUMERO = /(?<![\d.])\d{7,10}(?![\d.])/g;
const RE_ALFANUM = /(?<![\w-])(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[A-Za-z0-9-]{5,10}(?![\w-])/g;
const RE_SALUDO = /^(hola|buen[oa]s?( dias| tardes| noches)?|saludos|estimad[oa]s?|(muchas )?gracias|atte\.?|atentamente|cordialmente|quedo atent[oa])\b/;
const RE_PROSA = /\b(solicit\w*|requier\w*|necesit\w*|envi(ar|o|e|en|enme|arme)|favor|adjunt\w*|siguientes?|actualizar|actualizacion|quisiera|podrian|pueden?|plantillas?|borrador(es)?)\b/;
const RE_PREFIJO = /^.*?\b(plantillas?|borrador(?:es)?|pdf|estado|ficha)\b\s*(?:para produccion\b\s*)?(?:(?:de|del|para)\b\s*)?(?:(?:los|las|el|la)\b\s*)?(?:(?:rmd|rmds|material|materiales|producto|productos|lotes?|ordenes)\b\s*)?/i;
// Palabras que no son parte del nombre del producto.
const RE_RELLENO = /\b(plantillas?|borrador(es)?|rmds?|para|produccion|de|del|la|las|el|los|en|y|e|o|por|favor|codigos?|materiales|material|productos?|sap|lotes?|todas?|todos|sus(?= (?:presentacion|etapa|rmd|version|plantilla|orden|lote|material|cod))|presentaciones|presentacion|etapas?)\b/g;

const ETAPA_DE_PALABRA = [[/^fab/, 'FABRICACION'], [/^env(ase|asado|asar)?$/, 'ENVASE'], [/^rec(ub\w*)?$/, 'RECUBRIMIENTO'], [/^insp?(eccion\w*)?$/, 'INSPECCION'], [/^aco(nd\w*)?$/, 'ACONDICIONADO']];
export const etapaDePalabra = (w) => (ETAPA_DE_PALABRA.find(([re]) => re.test(w)) || [])[1] || '';
const PAL_ETAPA = '(?:fab\\w*|env(?:ase|asado|asar)?|rec(?:ub\\w*)?|insp?(?:eccion\\w*)?|aco(?:nd\\w*)?)';
const RE_ETAPAS_FINAL = new RegExp(`(?:\\ben\\b|\\bde\\b|\\bpara\\b|[-–(|·,])\\s*((?:(?:,|\\by\\b|\\be\\b|/)?\\s*(?:${PAL_ETAPA}|todas? (?:sus |las )?(?:etapas|presentaciones)(?: (?:en|de))?)\\b\\s*)+)\\)?\\s*[.:?!]*$`);

// Sin coma ni «en»: solo palabras que no forman parte del nombre de un producto («… TAB REC» no es Recubrimiento).
const RE_ETAPAS_SUELTAS = /\s((?:(?:,|\by\b|\be\b|\/)?\s*(?:fab(?:ricacion)?|env(?:ase|asado)?|recubrimiento|inspeccion|aco(?:nd(?:icionado|icionamiento)?)?)\b\s*)+)\)?\s*[.:?!]*$/;
const etapasAlFinal = (p) => p.match(RE_ETAPAS_FINAL) || p.match(RE_ETAPAS_SUELTAS);

const etapasEn = (texto) => {
  const out = [];
  for (const w of plano(texto).split(/[^a-z]+/)) { const e = w && etapaDePalabra(w); if (e && !out.includes(e)) out.push(e); }
  return out;
};

/**
 * Etapas de una línea: como etiqueta («Fabrica: 5000…»), junto al código («5000… ENV …») o al final («… en ENV y ACO»).
 * Una abreviatura en medio del nombre («TAB REC X 100») no cuenta.
 */
export function etapasDeLinea(linea) {
  const p = plano(linea), out = [];
  const poner = (t) => { for (const e of etapasEn(t)) if (!out.includes(e)) out.push(e); };
  const ini = p.match(new RegExp(`^(${PAL_ETAPA})\\b\\s*[:.\\-–]?\\s*(?=\\d|$|:)`));
  if (ini) poner(ini[1]);
  for (const m of p.matchAll(new RegExp(`\\d{7,10}[\\s\\-–·|:,]+(${PAL_ETAPA})\\b`, 'g'))) poner(m[1]);
  for (const m of p.matchAll(new RegExp(`\\b(${PAL_ETAPA})[\\s\\-–·|:,]+\\d{7,10}`, 'g'))) poner(m[1]);
  const fin = etapasAlFinal(p);
  if (fin) poner(fin[1]);
  return out;
}

/** Etapas nombradas en un pedido escrito («plantillas de envase y acondicionado»): las palabras completas valen en cualquier parte. */
export function etapasDeTexto(texto) {
  const out = etapasDeLinea(texto);
  const re = /\b(fabricacion|envase|envasado|recubrimiento|inspeccion|acondicionado|acondicionamiento)\b/g;
  for (const m of plano(texto).matchAll(re)) { const e = etapaDePalabra(m[1]); if (e && !out.includes(e)) out.push(e); }
  return out;
}

/** El texto sin las etapas del final («producto prueba en ENV y ACO» → «producto prueba»). */
const sinEtapasFinal = (texto) => {
  const s = String(texto).normalize('NFC').replace(/\s+/g, ' ').trim(), p = plano(s), m = etapasAlFinal(p);
  return m && p.length === s.length ? s.slice(0, m.index).trim() : m ? p.slice(0, m.index).trim() : s;
};

export const nombreDe = (l) => plano(sinEtapasFinal(l)).replace(RE_NUMERO, ' ')
  .replace(new RegExp(`(^|\\s)(fabricacion|envase|envasado|recubrimiento|inspeccion|acondicionado|acondicionamiento)(?=\\s|$|[:.,;?!)])`, 'g'), ' ')
  .replace(RE_RELLENO, ' ').replace(/[:;,()[\]\-–|·"«»¿?¡!]+/g, ' ').replace(/\s+/g, ' ').trim();

const codigosDe = (linea, ix) => {
  const out = [...linea.matchAll(RE_NUMERO)].map((m) => m[0]);
  if (ix) for (const m of linea.matchAll(RE_ALFANUM)) if (D.clasificarNumero(ix, m[0]).includes('op')) out.push(m[0].toUpperCase());
  return [...new Set(out)];
};

/**
 * Partes del pedido: { etapas (las que valen para todo), todas, items: [{ texto, codigos, etapas, nombre, titulo }], omitidos }.
 * Un renglón con solo el nombre, seguido de renglones con códigos, es el título de esos códigos.
 */
export function partirPedido(texto, ix = null) {
  const crudas = String(texto || '').split(/\r?\n/).map((l) => l.replace(RE_VINETA, '').trim()).filter(Boolean);
  let lineas = crudas, etapas = [];
  const todas = /\btodas? (sus |las )?presentaciones\b|\btodas? (sus |las )?etapas\b|\btodos sus rmd\b/.test(plano(texto));
  if (crudas.length === 1) {
    const cuerpo = crudas[0].replace(RE_PREFIJO, '') || crudas[0];
    etapas = etapasDeLinea(cuerpo);
    // Con un código, las etapas escritas en cualquier parte valen («envase y acondicionado del material 6000…»).
    if (!etapas.length && codigosDe(cuerpo, ix).length) etapas = etapasEn(cuerpo);
    const resto = sinEtapasFinal(cuerpo);
    const nombre = nombreDe(resto);
    // Un nombre que existe completo no se parte aunque lleve «Y» («ACIDO FOLICO Y HIERRO»).
    const entero = !codigosDe(resto, ix).length && ix && nombre && D.buscarProducto(ix, nombre, { limite: 5 }).some((h) => h.todos);
    lineas = entero ? [resto] : resto.split(/\s*[,;]\s*|\s+y\s+/i).map((p) => p.trim()).filter(Boolean);
  }
  const items = [];
  for (const l of lineas) {
    const p = plano(l);
    const codigos = codigosDe(l, ix);
    if (RE_SALUDO.test(p) && !codigos.length) continue;
    const etapasL = etapasDeLinea(l);
    const palabrasL = p.split(/\s+/).length;
    // Encabezado o frase del correo («Se solicita plantilla de RMD … en ACO y ENV:»): solo aporta las etapas.
    if (crudas.length > 1 && !codigos.length && (/:\s*$/.test(l) || (palabrasL >= 6 && RE_PROSA.test(p)))) {
      for (const e of etapasL) if (!etapas.includes(e)) etapas.push(e);
      continue;
    }
    const nombre = nombreDe(l);
    if (!codigos.length && (nombre.replace(/[^a-zñ]/g, '').length < 3 || palabrasL > 14)) continue;
    items.push({ texto: l.slice(0, 120), codigos, etapas: etapasL, nombre: codigos.length ? '' : nombre, igual: /\bigual (que|a)\b/.test(p), titulo: '' });
  }
  for (let i = 0; i < items.length - 1; i++) {
    if (items[i].codigos.length || !items[i].nombre || !items[i + 1].codigos.length) continue;
    items[i].esTitulo = true;
    for (let j = i + 1; j < items.length && items[j].codigos.length; j++) items[j].titulo = items[i].texto;
  }
  return { etapas, todas, items: items.filter((x) => !x.esTitulo && !x.igual), omitidos: items.filter((x) => x.igual).map((x) => x.texto) };
}

/** El pedido si trae varios RMD (dos o más partes, o un producto en varias etapas o presentaciones); si no, null. */
export function esPedidoLote(texto, ix = null) {
  const p = partirPedido(texto, ix);
  if (p.items.length >= 2) return p;
  const u = p.items[0];
  return u && (u.nombre || u.codigos.length) && (p.todas || u.etapas.length >= 2 || p.etapas.length >= 2) ? p : null;
}

const { sinRea } = D;

/** Por qué un master no se muestra. */
export function motivoOculto(r) {
  if (!r.rmd) return `${r.desc || 'Ese producto'} no tiene un RMD Autorizado, Ingresado ni Suspendido.`;
  const cual = `El RMD ${r.rmd}${r.desc ? ` (${r.desc})` : ''}`;
  if (r.inactivo) return `${cual} está Inactivo: el producto está descontinuado.`;
  if (r.soloCanceladas) return `${cual} solo tiene versiones Canceladas.`;
  return `${cual} no tiene una versión Autorizada, Ingresada ni Suspendida.`;
}

/** Cada parte del pedido, buscada en los datos de SAP: los masters (sin repetir) y lo que no se encontró o no se muestra. */
export function resolverPedido(ix, pedido) {
  const fams = new Map(), noEncontrados = [], ocultos = [], notas = [];
  const nombrar = (it, c) => (it.titulo ? `${c} (${it.titulo})` : it.texto.includes(c) && it.texto.length <= 70 ? it.texto : c);
  for (const it of pedido.items) {
    const etapas = it.etapas.length ? it.etapas : pedido.etapas;
    let hallados = [];
    if (it.codigos.length) {
      for (const c of it.codigos) {
        const tipos = D.clasificarNumero(ix, c);
        const u = tipos.includes('rmd') ? D.ubicar(ix, { rmd: c }) : tipos.includes('op') ? D.ubicar(ix, { op: c })
          : tipos.includes('material') ? D.ubicar(ix, { material: c }) : { familias: [], ocultas: [] };
        const todos = sinRea(u.familias);
        const enEtapa = etapas.length ? todos.filter((r) => etapas.includes(r.etapa)) : todos;
        if (todos.length && !enEtapa.length) notas.push(`${c} no tiene RMD de ${etapas.join(' ni ')}: es de ${[...new Set(todos.map((r) => r.etapa))].join(' y ')}.`);
        if (todos.length) hallados.push(...(enEtapa.length ? enEtapa : todos));
        else if (u.ocultas.length) ocultos.push(motivoOculto(u.ocultas[0]));
        else noEncontrados.push({ texto: nombrar(it, c), parecidos: [] });
      }
    } else {
      const hits = D.buscarProducto(ix, it.nombre, { limite: 400 });
      const exactos = hits.filter((h) => h.todos).map((h) => D.resumenFamilia(ix, h.linaje)).filter((r) => r && r.visible);
      const limpio = sinRea(exactos);
      hallados = etapas.length ? limpio.filter((r) => etapas.includes(r.etapa)) : limpio;
      if (!hallados.length) {
        const otras = [...new Set(limpio.map((r) => r.etapa))];
        noEncontrados.push({ texto: `${it.texto}${otras.length ? ` (en ${etapas.join(', ')}; tiene de ${otras.join(', ')})` : ''}`, parecidos: otras.length ? [] : hits.slice(0, 3).map((h) => h.desc) });
      }
    }
    // En el orden en que se pidieron; lo de un mismo renglón, por etapa.
    hallados.sort((a, b) => D.ETAPAS.indexOf(a.etapa) - D.ETAPAS.indexOf(b.etapa) || a.desc.localeCompare(b.desc));
    for (const r of hallados) if (!fams.has(r.linaje)) fams.set(r.linaje, r);
  }
  return { familias: [...fams.values()], noEncontrados, ocultos: [...new Set(ocultos)], notas: [...new Set(notas)] };
}

/**
 * Qué documentos se preparan. Para la plantilla, Documentación Técnica no la envía si el RMD ya tiene una versión
 * Ingresada (lo que se proponga sobre la vigente no se vería en esa versión). Un RMD Suspendido no tiene de dónde sacarla.
 */
export function clasificar(fams, lectura = 'plantilla') {
  const listas = [], enCurso = [], sinVersion = [];
  for (const r of fams) {
    if (r.vigente && (lectura !== 'plantilla' || !r.ingresada)) listas.push(r);
    else if (r.vigente || r.ingresada) (lectura === 'plantilla' ? enCurso : listas).push(r);
    else sinVersion.push(r);
  }
  return { listas, enCurso, sinVersion };
}
