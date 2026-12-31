// Filtros escritos con palabras, como los de la lista del portal: «suspendidos de envase en ATE», «autorizados esta semana»,
// «qué falta autorizar», «qué devolvió Producción», «qué tiene pendiente Juan Pérez». Solo reconoce lo que se pide; los datos
// los da datos.js.
import { plano } from './texto.js';
import { diaLima } from './datos.js';

const SITUACION = [
  ['devueltos', /\b(devuelt|rechazad|devolvi)\w*/],
  ['autorizar', /\b(por|sin|para|pendientes? de|falta\w*(?: la)?|espera de) (autorizar|autorizacion)\b|\baprob(ad[oa]s?|o|aron) (por |en )?(el |la )?(produccion|jefe|gerente)\b/],
  ['aprobacion', /\b(en|flujo de|pendientes? de|falta\w*(?: la)?|por|sin) (aprobacion|aprobar|revision|revisar)\b/],
  ['flujo', /\bflujo\b/],
  ['suspendidos', /\bsuspendid\w*/],
  ['curso', /\bingresad\w*|\ben (curso|actualizacion|proceso de actualizacion)\b/],
  ['vigentes', /\b(autoriz(ad\w*|aron|o)|aprob(ad[oa]s|aron|o)|vigentes?)\b/],
];
// Un listado se pide en plural o con «qué RMD», «cuántos», «lista de»; en singular se pregunta por un RMD concreto.
const RE_LISTADO = /\b(devueltos|devueltas|rechazados|rechazadas|suspendidos|suspendidas|ingresados|ingresadas|autorizados|autorizadas|aprobados|aprobadas|vigentes)\b|\b(cuant[oa]s|cuales|list\w*|tod[oa]s|rmds|(?<!por )que (?:rmd|hay|se|devolvio|devolvieron|tiene|falta|esta|estan))\b|^rmd\b|^(?:l[oa]s (?:que estan )?)?(?:pendientes? (?:de|por)|por (?:autorizar|aprobar)|en (?:aprobacion|revision|curso|el flujo))\b/;
// Una duda sobre la palabra («¿qué significa suspendido?») no pide un listado.
const RE_DUDA = /\b(signific\w*|quiere decir|diferencia|por que|porque|que (?:es|son)|como)\b/;

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
const dos = (n) => String(n).padStart(2, '0');
const sumar = (dia, n) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ver = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const finDeMes = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();

/** Días de los que se habla: { desde, hasta, texto } o null. */
export function rangoDe(texto, ahora = new Date()) {
  const p = plano(texto).replace(/septiembre/g, 'setiembre');
  const hoy = diaLima(ahora), a = Number(hoy.slice(0, 4)), m = Number(hoy.slice(5, 7));
  const lunes = sumar(hoy, -((new Date(`${hoy}T12:00:00Z`).getUTCDay() + 6) % 7));
  if (/\bhoy\b/.test(p)) return { desde: hoy, hasta: hoy, texto: 'hoy' };
  if (/\bayer\b/.test(p)) return { desde: sumar(hoy, -1), hasta: sumar(hoy, -1), texto: 'ayer' };
  const n = p.match(/\bultimos (\d{1,3}) dias\b/);
  if (n) return { desde: sumar(hoy, 1 - Number(n[1])), hasta: hoy, texto: `en los últimos ${Number(n[1])} días` };
  if (/\besta semana\b/.test(p)) return { desde: lunes, hasta: hoy, texto: 'esta semana' };
  if (/\b(semana pasada|la semana anterior)\b/.test(p)) return { desde: sumar(lunes, -7), hasta: sumar(lunes, -1), texto: 'la semana pasada' };
  if (/\beste mes\b/.test(p)) return { desde: `${hoy.slice(0, 8)}01`, hasta: hoy, texto: 'este mes' };
  if (/\b(mes pasado|el mes anterior)\b/.test(p)) {
    const [aa, mm] = m === 1 ? [a - 1, 12] : [a, m - 1];
    return { desde: `${aa}-${dos(mm)}-01`, hasta: `${aa}-${dos(mm)}-${finDeMes(aa, mm)}`, texto: 'el mes pasado' };
  }
  const desde = p.match(/\b(?:desde|a partir de)(?: el)? (\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}|\d{2}))?\b/);
  if (desde) {
    const aa = desde[3] ? Number(desde[3].length === 2 ? `20${desde[3]}` : desde[3]) : Number(desde[2]) > m ? a - 1 : a;
    const d = `${aa}-${dos(desde[2])}-${dos(desde[1])}`;
    return { desde: d, hasta: hoy, texto: `desde el ${ver(d)}` };
  }
  const mes = MESES.findIndex((x) => new RegExp(`\\b(en|de|del mes de) ${x}\\b`).test(p)) + 1;
  if (mes) {
    const an = p.match(/\b(20\d{2})\b/), aa = an ? Number(an[1]) : mes > m ? a - 1 : a;
    return { desde: `${aa}-${dos(mes)}-01`, hasta: `${aa}-${dos(mes)}-${finDeMes(aa, mes)}`, texto: `en ${MESES[mes - 1]} de ${aa}` };
  }
  return null;
}

/** Situación que se pide («suspendidos», «en aprobación»), aunque no sea un listado. */
export const situacionDe = (c) => (SITUACION.find(([, re]) => re.test(c)) || [])[0] || '';

/**
 * El filtro que trae un mensaje ya corregido, o null si no pide un listado.
 * @param {{nombres: string[], texto: string} | null} revisor jefe o gerente nombrado en el mensaje (datos.buscarRevisor)
 */
export function filtroDe(corregido, original, revisor = null, ahora = new Date()) {
  if (RE_DUDA.test(plano(original))) return null;
  // «qué tiene pendiente Juan Pérez», «lo que está con el gerente Pérez»: lo que está en su bandeja.
  const conRevisor = Boolean(revisor && /\b(que|cual(es)?|cuant[oa]s|pendientes?|bandeja|tiene|list\w*|rmds?)\b/.test(corregido));
  let situacion = situacionDe(corregido);
  if (conRevisor && (!situacion || situacion === 'curso' || situacion === 'flujo')) situacion = 'aprobacion';
  if (!situacion || !(conRevisor || RE_LISTADO.test(corregido) || RE_LISTADO.test(plano(original)))) return null;
  const r = rangoDe(original, ahora);
  return {
    situacion, revisor: conRevisor ? revisor.nombres : [], quien: conRevisor ? revisor.texto : '',
    desde: r ? r.desde : '', hasta: r ? r.hasta : '', cuando: r ? r.texto : '',
  };
}
