// Utilidades de texto del asistente: normalizar, corregir errores de tipeo frecuentes y comparar palabras con tolerancia.
// Sin dependencias ni IA: distancia de edición (Damerau-Levenshtein restringida) contra el vocabulario del dominio.

/** Minúsculas, sin tildes y con los espacios colapsados (la ñ se conserva). */
export function plano(t) {
  return String(t || '')
    .replace(/ñ/g, '\u0001').replace(/Ñ/g, '\u0001')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0001/g, 'ñ')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Distancia de edición con transposiciones, cortando apenas supera `max`. */
export function distancia(a, b, max = 2) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = a.length, m = b.length;
  let prev2 = null, prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = [i];
    let menor = cur[0];
    for (let j = 1; j <= m; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + costo);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < menor) menor = v;
    }
    if (menor > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[m];
}

// Cuántos errores se toleran según el largo de la palabra (sobre la forma fonética: b/v, s/z/c, ll/y y la h no cuentan).
export const tolerancia = (largo) => (largo <= 4 ? 0 : largo <= 8 ? 1 : 2);

/** Forma fonética para comparar: lo que en el español de Perú suena igual se escribe igual («avilitar» ~ «habilitar»). */
export function fonetico(w) {
  return w
    .replace(/ch/g, '\u0002').replace(/h/g, '').replace(/\u0002/g, 'ch')
    .replace(/v/g, 'b').replace(/z/g, 's').replace(/c(?=[ei])/g, 's').replace(/qu(?=[ei])/g, 'k').replace(/c(?!h)/g, 'k')
    .replace(/ll/g, 'y').replace(/(.)\1+/g, '$1');
}

// Vocabulario del dominio: lo que más se escribe al pedir algo sobre un RMD. Las palabras mal escritas se acercan a estas.
const VOCABULARIO = [
  'habilitar', 'habilitado', 'habilitacion', 'deshabilitar', 'predecesor', 'predecesores', 'depende', 'dependa', 'dependencia',
  'decimal', 'decimales', 'plantilla', 'plantillas', 'borrador', 'master', 'maestro', 'estado', 'estatus', 'status', 'version',
  'versiones', 'vigente', 'vigentes', 'autorizado', 'autorizada', 'autorizados', 'autorizadas', 'ingresado', 'ingresada', 'ingresados',
  'ingresadas', 'suspendido', 'suspendida', 'suspendidos', 'suspendidas', 'cancelado', 'cancelados', 'lote', 'lotes', 'ordenes',
  'orden', 'material', 'producto', 'fabricacion', 'envase', 'envasado', 'acondicionado', 'acondicionamiento', 'recubrimiento',
  'inspeccion', 'produccion', 'calidad', 'operaciones', 'casilla', 'registrar', 'registre', 'registro', 'bloqueado', 'bloqueada',
  'desbloquear', 'solicitud', 'solicitudes', 'consulta', 'problema', 'error', 'ayuda', 'gracias', 'buenos', 'buenas', 'tardes',
  'noches', 'dias', 'hola', 'flujo', 'aprobacion', 'autorizacion', 'autorizar', 'autorizaron', 'aprobar', 'aprobado', 'aprobados', 'rechazado', 'rechazados', 'devuelto', 'devueltos', 'jefe', 'gerente', 'descargar', 'enviar',
  'cancelar', 'repetir', 'quitar', 'cambiar', 'necesito', 'quisiera', 'paso', 'pasos', 'proceso', 'menor', 'procedimiento',
  'documento', 'preguntas', 'frecuentes', 'actualizar', 'linea', 'receta', 'formula', 'rango', 'cantidad', 'enlace',
];
// Palabras comunes que se parecen a las del dominio pero significan otra cosa: nunca se «corrigen».
const COMUNES = new Set([
  'que', 'para', 'como', 'esta', 'este', 'esto', 'pero', 'caso', 'todo', 'toda', 'hace', 'tiene', 'mismo', 'misma', 'otro', 'otra',
  'pase', 'pasa', 'paso', 'peso', 'pido', 'pide', 'sale', 'sola', 'solo', 'lado', 'lote', 'nota', 'nada', 'dato', 'datos', 'linea',
  'line', 'falta', 'favor', 'hora', 'horas', 'dia', 'dias', 'hoy', 'ayer', 'mañana', 'donde', 'cuando', 'quien', 'cual', 'cuales',
  'porque', 'tambien', 'ahora', 'luego', 'despues', 'antes', 'desde', 'hasta', 'entre', 'sobre', 'tengo', 'tenia', 'puedo', 'puede',
  'pueden', 'quiero', 'saber', 'sabe', 'ver', 'vea', 'mire', 'mira', 'dame', 'deme', 'manda', 'mande', 'envia', 'envie', 'mi', 'mis',
  'el', 'la', 'los', 'las', 'del', 'al', 'un', 'una', 'uno', 'dos', 'tres', 'cuatro', 'cero', 'por', 'con', 'sin', 'muy', 'mas', 'menos',
  'bien', 'mal', 'listo', 'lista', 'ok', 'si', 'no', 'era', 'eran', 'fue', 'son', 'sea', 'ser', 'hay', 'haya', 'van', 'vamos', 'estan',
  'nuevo', 'nueva', 'parte', 'partes', 'forma', 'tipo', 'tipos', 'caja', 'cajas', 'tabla', 'campo', 'valor', 'texto', 'final', 'inicio',
  'cerrar', 'abrir', 'usar', 'uso', 'lista', 'listas', 'veces', 'vez', 'pasar', 'pasaron', 'pasado', 'menor', 'mayor', 'carga',
  'pantalla', 'pantallas', 'pantallazo', 'noche', 'tarde', 'blanco', 'firma', 'firmar', 'cambie', 'cambien', 'cambio', 'cambios',
  'planta', 'plantas', 'tablet', 'tableta', 'sistema', 'pagina', 'boton', 'equipo', 'equipos', 'maquina', 'balanza', 'etiqueta',
  'orden', 'ordenes', 'turno', 'operario', 'analista', 'supervisor', 'muestra', 'muestras', 'peso', 'pesos', 'pesada', 'limpieza',
]);
const FONETICO = VOCABULARIO.map((p) => [p, fonetico(p)]);

/** La palabra del vocabulario más cercana (o la misma si no hay ninguna cerca). */
export function corregirPalabra(w) {
  if (w.length < 4 || /\d/.test(w) || COMUNES.has(w) || VOCABULARIO.includes(w)) return w;
  const max = tolerancia(w.length);
  const f = fonetico(w);
  let mejor = w, dMejor = max + 1;
  for (const [p, fp] of FONETICO) {
    // La primera letra casi nunca se equivoca: evita «pase» → «base» y parecidos.
    if (fp[0] !== f[0] || Math.abs(fp.length - f.length) > max) continue;
    const d = distancia(f, fp, max);
    if (d < dMejor || (d === dMejor && d <= max && distancia(w, p, 3) < distancia(w, mejor, 3))) { dMejor = d; mejor = p; }
  }
  return dMejor <= max ? mejor : w;
}

/** El texto plano con las palabras del dominio mal escritas ya corregidas («abilitar el pazo» → «habilitar el paso»). */
export function corregir(t) {
  const p = plano(t)
    .replace(/\babilit/g, 'habilit').replace(/\bavilit/g, 'habilit').replace(/\bhavilit/g, 'habilit')
    .replace(/\bpfd\b/g, 'pdf').replace(/\bpdf's?\b/g, 'pdf')
    .replace(/\bdesimal/g, 'decimal').replace(/\bdecimalez\b/g, 'decimales');
  return p.replace(/[a-zñ]+/g, (w) => corregirPalabra(w));
}

/** Palabras (sin tildes ni signos) para buscar en textos; quita las que no aportan. */
const VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'o', 'a', 'en', 'un', 'una', 'que', 'por', 'para', 'con', 'se', 'su',
  'sus', 'al', 'lo', 'es', 'me', 'mi', 'le', 'como', 'cual', 'cuales', 'cuando', 'donde', 'quien', 'porque', 'pero', 'si', 'no', 'ya',
  'hay', 'esta', 'este', 'esto', 'son', 'ser', 'debe', 'puede', 'tiene', 'hace', 'favor', 'quisiera', 'necesito', 'quiero', 'saber']);
export function palabras(t) {
  return plano(t).split(/[^a-z0-9ñ]+/).filter((w) => w && !VACIAS.has(w));
}

/** Raíz sencilla para comparar plurales y formas cercanas («decimales» ~ «decimal», «registra» ~ «registrar»). */
export function raiz(w) {
  if (w.length <= 4) return w;
  return w.replace(/(aciones|acion|amientos|amiento|mente|idades|idad|ables|able|istas|ista)$/, '')
    .replace(/(es|s)$/, '').replace(/(ar|er|ir|ado|ada|ido|ida|ando|iendo|a|o|e)$/, '') || w;
}
