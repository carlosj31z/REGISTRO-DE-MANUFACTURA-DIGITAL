// Varios cambios en un mensaje: «habilitar para Producción el 4.4.11 y 2 decimales en el 4.4.13.1»,
// «4.4.10 predecesor 4.4.9, 4.4.12 predecesor 4.4.11». Cada parte con su acción y sus pasos es un cambio.
import { entender, numerosDe, parametrosDe } from './entender.js';

export const CAMPOS_GRUPO = ['accion', 'que', 'nums', 'nombres', 'predNum', 'decimal', 'unidad', 'paralelo'];

const RE_SEPARA = /\n+|;|\.\s+|,\s*|\s+(?:y|e|adem[aá]s|tambi[eé]n|as[ií] como)(?=\s)/gi;
// Después de «2 decimales en el 4.4.11»: «y 3 en el 4.4.15», «el 4.4.15 con 3».
const RE_CIFRA = /^\s*(?:y\s+|a\s+|con\s+|de\s+)?([0-6])\s+(?:en|al?|para)\b|\b(?:a|con|de)\s+([0-6])\s*$/i;

/** Lo que pide un trozo de texto, como grupo de cambio; null si no nombra una acción. */
export function grupoDe(texto, previo = null) {
  const x = entender(texto);
  const cifra = previo && previo.accion === 'configurar_decimal' && !x.que ? RE_CIFRA.exec(texto) : null;
  const nombres = cifra && !x.numeros.length ? parametrosDe(x.corregido) : [];
  if (cifra && (x.numeros.length || nombres.length)) return { accion: 'configurar_decimal', nums: x.numeros, nombres: nombres.length ? nombres : undefined, decimal: Number(cifra[1] ?? cifra[2]) };
  if (x.intencion === 'decimales') {
    return { accion: 'configurar_decimal', nums: x.numeros, nombres: x.numeros.length ? undefined : x.parametros, decimal: x.decimal, unidad: x.unidad || undefined };
  }
  if (x.intencion === 'habilitar' && !x.tipoDato) {
    return { accion: 'habilitar', que: x.que || (x.predNum ? 'pred' : ''), nums: x.numeros, predNum: x.predNum || '', paralelo: x.paralelo || undefined };
  }
  return null;
}
export const conItems = (g) => Boolean(g && ((g.nums && g.nums.length) || (g.nombres && g.nombres.length)));
export const definido = (g) => (g.accion === 'configurar_decimal' ? g.decimal != null : Boolean(g.que && (g.que !== 'pred' || g.predNum)));

/** Los trozos del mensaje: cada uno con una acción y sus pasos. */
function trozos(texto) {
  const partes = [];
  let ini = 0;
  for (const m of texto.matchAll(RE_SEPARA)) { partes.push([ini, m.index]); ini = m.index + m[0].length; }
  partes.push([ini, texto.length]);
  const salida = [];
  let act = null, delante = null; // delante: el número va antes de la acción («4.4.11 a 2 decimales»)
  for (const [a, b] of partes) {
    const t = texto.slice(a, b);
    if (!t.trim()) continue;
    const g = grupoDe(t, act && act.g), n = numerosDe(t).length > 0;
    const completo = act && act.g && act.items;
    // Una acción a medias («habilitar el 4.4.9 y 4.4.10 en paralelo…») sigue en el mismo trozo, salvo que cambie de acción.
    if (completo && (g ? definido(act.g) || g.accion !== act.g.accion : n && delante)) { salida.push(act); act = null; }
    if (!act) act = { a, b, g: null, items: false };
    act.b = b;
    if (g) {
      if (delante === null && conItems(g)) delante = n && /^\W*(?:(?:en|el|los|al?|pasos?|puntos?|items?|para)\s+)*\d{1,2}\.\d/i.test(t);
      act.g = act.g || g;
    }
    act.items = act.items || n || conItems(g);
  }
  if (act) salida.push(act);
  return salida.map((c) => texto.slice(c.a, c.b));
}

export const mismo = (a, b) => a.accion === b.accion && (a.que || '') === (b.que || '') && (a.predNum || '') === (b.predNum || '') && a.decimal === b.decimal && (a.unidad || '') === (b.unidad || '');
// Lo que se cambia de un paso: sus decimales, su predecesor o quién lo registra (lo último que se pide es lo que vale).
const campo = (g) => (g.accion === 'configurar_decimal' ? 'decimal' : g.que === 'cc' ? 'cc' : 'pred');

/** Junta los cambios iguales; si un paso se pide dos veces con valores distintos, vale el último. */
export function unirGrupos(grupos) {
  const salida = [];
  for (const g of grupos) {
    const nums = g.nums || [];
    for (const o of salida) if (nums.length && o.nums && campo(o) === campo(g) && !mismo(o, g)) o.nums = o.nums.filter((n) => !nums.includes(n));
    const igual = salida.find((o) => mismo(o, g) && nums.length && o.nums && o.nums.length);
    if (igual) igual.nums = [...new Set([...igual.nums, ...nums])]; else salida.push({ ...g });
  }
  return salida.filter(conItems);
}

/** Los cambios de un mensaje si son dos o más; vacío si es uno solo (o ninguno). */
export function partirCambios(texto) {
  const t = String(texto || '');
  if (numerosDe(t).length + parametrosDe(entender(t).corregido).length < 2) return [];
  const gs = [];
  for (const c of trozos(t)) {
    const g = grupoDe(c, gs.at(-1));
    if (!g) { if (numerosDe(c).length) return []; continue; }
    if (!conItems(g)) return [];
    gs.push(g);
  }
  const unidos = unirGrupos(gs);
  return unidos.length > 1 ? unidos : [];
}
