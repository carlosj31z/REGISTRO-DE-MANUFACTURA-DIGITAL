// Comprensión de lo que escribe la persona, sin IA: corrige errores de tipeo del vocabulario del dominio, puntúa
// intenciones por palabras clave y saca los datos (lote u orden, material, RMD, etapa, pasos, decimales, predecesor).
import { corregir, plano } from './texto.js';
import { codigoCcDe } from './observaciones.js';

export const ETAPAS = ['FABRICACION', 'ENVASE', 'RECUBRIMIENTO', 'INSPECCION', 'ACONDICIONADO'];
const ABREV_ETAPA = {
  fab: 0, fabr: 0, fabricado: 0, env: 1, envasado: 1, rec: 2, recub: 2, recubierto: 2, ins: 3, insp: 3,
  aco: 4, acond: 4, acondicionamiento: 4,
};

// Números de paso como los ve Producción en el registro: 4.4.11 (paso) o 4.4.11.1 (proceso menor).
const RE_NUM_PASO = /(?<![\d.])(\d{1,2}(?:\.\d{1,3}){2,3})(?![\d])/g;
export const normalizarNumero = (n) => n.split('.').map((x) => String(Number(x))).join('.');
export const numerosDe = (texto) => [...new Set([...String(texto || '').matchAll(RE_NUM_PASO)].map((m) => normalizarNumero(m[1])))];
export const esProcesoMenor = (n) => n.split('.').length === 4;

// «Habilitar para Producción» = quitar la casilla Estado CC (lo registra Producción y no Calidad en Operaciones).
export const RE_CC = /\d(?:\.\d{1,3})+(?:[\s,ye]+\d{1,2}(?:\.\d{1,3})+)*\s+(?:(?:que|se|debe\w*|tiene\w*|pas\w+)\s+)*(?:para|a) produccion\b|\bpas\w+ a produccion (?:(?:el|los|pasos?|puntos?|items?) )*\d{1,2}\.\d|habilit\w*\b(?:(?!\b(?:decimal|predecesor|depend|plantilla))[^;\n]){0,80}?\b(?:para|a) produccion\b|para que (lo |los )?(registre|llene|firme|anote) produccion|(casilla|check|estado) (de )?cc\b|quitar (el |la )?(check|casilla)|lo (registra|llena) calidad|le toca a calidad|solo (deja|puede) calidad|registr\w* produccion/;
export const RE_SIN_PRED = /sin predecesor|(quitar|retir\w*|elimin\w*|sac\w*) (el |los |de |del |su |sus )?predecesor\w*|\bno (?:debe |deberia |tiene que |tenga que )?depend(?:a|e|an|en|er)\b|sin depende|ningun predecesor/;
// «que no dependa del 4.4.9 sino del 4.4.5»: el que vale es el segundo.
const RE_SINO = /\bsino\b(?: que)?(?: \w+){0,3}?\s+(\d{1,2}(?:\.\d{1,3}){2})(?![\d.])/;
// «quitar el predecesor 4.4.15 del 4.4.20»: el pegado a la palabra es el que se retira.
const RE_PRED_RETIRADO = /\bpredecesor\w*\s+(\d{1,2}(?:\.\d{1,3}){2})(?![\d.])\s+(?:de(?:l)?|en(?: el)?|al|para)\b/;
// «desde el 4.4.5», «que dependa del 4.4.5», «considerar como predecesor la culminación del punto 4.4.9»
const RE_PRED = /(?:desde|despues de(?:l)?|luego de(?:l)?|depend(?:a|e|an|en|er) de(?:l)?|predecesor(?: en comun| comun)?(?: sea| a| al| el| la| en)?|a partir de(?:l)?|culminacion de(?:l)?|termino de(?:l)?|al (?:terminar|culminar|finalizar)(?: el)?)\s*(?:el |la )?(?:culminacion |termino |fin |final )?(?:de(?:l)? |de la )?(?:punto\s*|paso\s*|item\s*)?(\d{1,2}(?:\.\d{1,3}){2})(?![\d.])/;
// «el predecesor del 4.4.20 (que sea) el 4.4.15»: el primero es el paso que se cambia, no su predecesor.
const RE_PRED_DE = /predecesor\w*\s+(?:de(?:l)?|para)\s+(?:el |la |los |las )?(?:pasos?\s*|puntos?\s*|items?\s*)?(\d{1,2}(?:\.\d{1,3}){2,3})(?![\d.])/;
const RE_ANTES_PRED = /(?:\b(?:a|al|sea|por|es|con|el|como|desde)|[:=])\s*(?:(?:el|paso|punto|item)\s*)*$/;
// Dosis y presentaciones («500MG», «X 1000»): son parte del nombre del producto, no un código.
const RE_DOSIS = /^\d+(?:MG|MCG|G|GR|KG|ML|L|LT|UI|CC|CM|MM|M|H|HR|HRS|MIN|SEG|RPM|TAB|CAP|AMP|SOB)$/;
// Pasos en paralelo: que dependan del mismo paso anterior (no uno del otro).
const RE_PARALELO = /\b(en |el |los |pasos? )?paralel\w*|\bpredecesor\w* (en )?comun\b|\bal mismo tiempo\b|\bsimultane\w*/;
// Cambiar el tipo de dato («habilitar el paso a texto para ingresar…»): es contenido del RMD, va en la plantilla.
// «No se activa», «no me deja registrar»: falta saber la causa.
const RE_NO_ACTIVA = /\bno (?:me |nos )?se (?:me |nos )?(?:activ|habilit)\w*|\bno (?:me |nos )?(?:deja|permite|dejan) (?:registrar|anotar|llenar|firmar|ingresar|marcar)|\bno (?:puedo|podemos) (?:registrar|anotar|llenar|firmar|marcar)|\b(?:esta|sale|aparece) (?:bloquead|inactiv|deshabilitad)\w*/;
const RE_TIPO_DATO = /\b(a|como|tipo) (texto|numero|numerico|fecha|hora|lista)\b|\btipo de dato\b|\bcambiar (el )?tipo\b/;
// Lo que cambia el contenido del RMD y no se corrige en la versión en uso: rangos, textos, equipos, pasos nuevos.
export const RE_CONTENIDO = /\brangos?\b|\b(?:agreg|anad|cre|retir|elimin|quit|cambi|reemplaz|modific|correg|corrij|aument|incluy|inclu)\w* (?:(?:el|la|los|las|un|una|unos|otro|otra|este|ese|al|de|del|nuevo|nueva) )*(?:pasos?|textos?|equipos?|utensilios?|unidad(?:es)?|insumos?)\b|\bfalta (?:un |el |agregar )?(?:paso|equipo)\b|\btipo de dato\b/;
// Unidad del dato («con unidad de %»): va en la plantilla, no se cambia desde aquí.
const RE_UNIDAD = /\bunidad\w*\b[^.\n]{0,20}?(%|porcentaje|\b[a-z]{1,4}\b)|\bcon (el )?(%|porcentaje)|\ben (%|porcentaje)\b/;

// Una falla del portal contada con sus palabras («no aparece el botón», «se quedó cargando»): la ve el analista.
export const RE_FALLA = /\bno (?:me |nos |le |se )*(?:aparec\w*|sale|salen|carg\w*|abre|abren|muestr\w*|visualiz\w*|veo|vemos|ve|ven|funcion\w*|respond\w*|guard\w*|grab\w*|actualiz\w*|imprim\w*|reconoc\w*)\b|\bse (?:cerro|cierra|quedo|queda|colgo|cuelga|cae|cayo|trabo|traba|congel\w*)\b|\b(?:sale|aparece|da|marca|muestra) (?:un |el |este |me )*(?:error|mensaje|aviso)\b/;

// Parámetros que se miden en el proceso: en un pedido de decimales sin número de paso, lo que se quiere cambiar.
const RE_PARAMETRO = /\b(peso|espesor|dureza|friabilidad|desintegracion|diametro|longitud|ancho|altura|volumen|densidad|viscosidad|ph|temperatura|humedad|presion|fuerza|torque|velocidad|tiempo|rendimiento|merma|contenido|concentracion|conductividad|turbidez|cantidad)\b(?:\s+(?:promedio|medi[oa]|net[oa]|brut[oa]|unitari[oa]|individual|teoric[oa]|real|total|parcial|inicial|final|minim[oa]|maxim[oa]|relativ[oa]|aparente|especific[oa]))?(?:\s+(?:de(?:l)?|de la)\s+(?!lote|material|rmd|orden|producto|paso|item|la etapa|etapa|envase|fabricacion|acondicionado|recubrimiento)[a-zñ]+)?/g;
export const parametrosDe = (c) => {
  const out = [];
  for (const m of c.matchAll(RE_PARAMETRO)) if (!out.includes(m[0])) out.push(m[0]);
  return out.slice(0, 6);
};

const PALABRA_NUM = { cero: 0, ningun: 0, ninguno: 0, sin: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 };

// [intención, peso, patrón sobre el texto corregido]. La intención es la de mayor puntaje.
const REGLAS = [
  ['cancelar_sol', 7, /\b(cancel\w*|anul\w*|retir\w*|elimin\w*)\b[^.]{0,25}\b(solicitud|pedido)\b|\b(cancel\w*|anul\w*)\b\s*(la |el )?#?\s*(?<![\d.])\d{1,6}(?![\d.])/],
  ['repetir', 7, /\b(repet\w*|reenvi\w*|volver a pedir|pedir de nuevo)\b[^.]{0,20}(\b(solicitud|pedido)\b|#\s*\d|(?<![\d.])\d{1,6}(?![\d.]))|\b(enlace|link)\b[^.]{0,25}\b(vencio|caduco|expiro|vencido|no (abre|funciona|sirve))/],
  ['habilitar', 5, /\bhabilit\w*/],
  ['habilitar', 4, /\bpredecesor\w*|\bdepend\w*/],
  ['habilitar', 5, RE_CC],
  ['habilitar', 5, /no (me |nos )?(deja|permite|dejan) (registrar|anotar|llenar|firmar|ingresar|marcar)|no (puedo|podemos) (registrar|anotar|llenar|firmar|marcar)/],
  ['habilitar', 3, /\bbloquead\w*|\bdesbloque\w*/],
  ['habilitar', 5, /\bno se (activa|habilita)\w*/],
  ['decimales', 7, /\bdecimal\w*/],
  ['decimales', 3, /\bredonde\w*/],
  ['plantilla', 7, /\bplantilla\w*|\bborrador\w*/],
  ['pdf', 7, /\bpdf\b/],
  ['pdf', 3, /\b(master|maestro)\b/],
  ['estado', 6, /\b(estado|estatus|status)\b(?!\s*(de\s*)?cc\b)/],
  ['estado', 5, /\b(ultima|ultimo) version\b|\bversion (vigente|actual)\b|\bvigente\b|\ben que version\b|\b(esta|sigue|ya esta|estara) (autorizad|ingresad|suspendid|cancelad|aprobad)\w*|\bque version\b/],
  ['estado', 2, /\bversion\w*\b/],
  ['flujo', 6, /\bflujo\b|\baprobacion\b|\bquien (lo |la )?(tiene|aprueba|revisa|firma|debe aprobar)\b|\ben (manos|bandeja) de\b/],
  ['flujo', 4, /\b(jefe|gerente)\b|\b(devuelt|rechaz)\w*/],
  ['mis', 7, /\bmis (solicitudes|pedidos)\b|\bmi (solicitud|pedido)\b|\bcomo va (mi|el|la)\b|\bseguimiento\b|\bque paso con (mi|el|la)\b/],
  ['consulta', 3, /\b(error|problema|falla|fallo|detenid\w*|parad\w*)\b/],
  ['consulta', 5, RE_FALLA],
  ['consulta', 3, /\b(analista|hablar con|comunicar(me)? con|una persona|llamar)\b/],
  ['consulta', 3, /\b(tengo|tenemos|quiero|quisiera|necesito)( hacer(le|les)?)?( una| unas| algunas)? (duda|consulta|pregunta)s?\b/],
  ['consulta', 4, RE_CONTENIDO],
  ['consulta', 2, /\b(agregar|anadir|crear|falta) (un |el |los )?paso\w*|\bcambiar (el )?texto\b|\brango\b|\bversion nueva\b|\bnueva version\b/],
  ['ayuda', 6, /^(ayuda|help|\?+|opciones)$|\bque (puedes|puede|sabes|sabe) hacer\b|\bcomo (funciona|te uso|lo uso|se usa)\b|\b(en )?que me (puedes|puede) ayudar\b/],
  ['explorar', 5, /\b(buscar|busca|busque|buscame|ficha|explorar|presentaciones|todos los rmd|que (rmd )?(hay|tiene|tienen) de)\b/],
  ['ordenes', 6, /\b(proximas?|siguientes?) (ordenes|op|ops|lotes)\b|\bque (se )?(viene|fabrica|produce|programa)\w*\b|\bordenes (de|del|programadas)\b/],
  ['ordenes', 6, /\bcuando (?:es|toca|hay(?! que)|sale\w*|inici\w*|empiez\w*|arranc\w*|entra\w*|se (?:va a |van a |vuelve a )?(?:fabric|produ|envas|acondicion|program|hac|hag|inspeccion|recubr|saca|saqu)\w*)\b(?!.*\b(?:autoriz|aprob|suspend|devuel|version)\w*)/],
  ['faq', 6, /\bpreguntas? frecuentes?\b/],
  // Una sola palabra, como quien toca una opción del menú.
  ['consulta', 6, /^(una |hacer una |otra )?(consulta|consultas|consultar|duda|analista)( (al|con el|para el|de) analista)?$/],
  ['mis', 6, /^(ver )?(las )?solicitudes$/],
  ['faq', 6, /^(preguntas|dudas)$/],
  ['ordenes', 6, /^(ver )?(las )?(ordenes|ops)( de produccion)?$/],
  ['explorar', 5, /^(ver |todos )?(los |el |un )?(rmds?|productos?|todos|todo)$/],
];

const RE_SALUDO = /^(hola|holi|buen[oa]s?( dias| tardes| noches)?|saludos|que tal|buen dia|alo|hey|ola|buenas)\b/;
const RE_GRACIAS = /^(muchas )?gracias\b|^ok,? gracias|^listo,? gracias|^perfecto,? gracias|^mil gracias|^gracias\b|\bmuy amable\b/;
const RE_DESPEDIDA = /^(chau|chao|adios|hasta luego|hasta pronto|nos vemos|bye)\b/;
const RE_SI = /^(si|sip|claro|ok|okey|okay|dale|correcto|confirmo|confirmado|de acuerdo|procede|proceda|hazlo|hagalo|perfecto|exacto|asi es|afirmativo|listo|vale|conforme|esta bien|todo bien)\b/;
const RE_NO = /^(no|nop|negativo|incorrecto|esta mal|para nada)\b/;
const RE_ABORTAR = /^(cancelar|cancela|cancelo|olvidalo|olvidelo|dejalo|dejelo|ya no|no importa|salir|terminar|detener|alto)( todo| eso| el pedido)?\b[.!]*$/;
const RE_CORRECCION = /^(no,?\s+)?(era|es|mejor|perdon|disculpe?|me equivoque|corrijo|corrige|cambia|cambie|cambiar|quise decir|en realidad)\b/;
const RE_PREGUNTA = /^\s*¿|\?\s*$|^(que|como|por que|porque|cuando|cuantos|cuantas|cual|cuales|donde|quien|se puede|puedo|es posible|para que)\b/;

export function etapaDe(texto) {
  const p = corregir(texto);
  const exacta = ETAPAS.findIndex((e) => new RegExp(`\\b${e.toLowerCase()}\\b`).test(p));
  if (exacta >= 0) return ETAPAS[exacta];
  const ab = (p.match(/\b(fab|fabr|fabricado|env|envasado|rec|recub|recubierto|ins|insp|aco|acond|acondicionamiento)\b\.?/) || [])[1];
  return ab ? ETAPAS[ABREV_ETAPA[ab]] : '';
}

const conDigito = (x) => (x && /\d/.test(x) ? x.toUpperCase() : '');

/**
 * Lo que se entendió de un mensaje.
 * @returns {{intencion: string|null, puntaje: number, segunda: string|null, lote: string, material: string, rmd: string,
 *   idSolicitud: number|null, sueltos: string[], etapa: string, numeros: string[], predNum: string, que: string,
 *   decimal: number|null, saludo: boolean, gracias: boolean, despedida: boolean, si: boolean, no: boolean, abortar: boolean,
 *   correccion: boolean, pregunta: boolean, corregido: string}}
 */
export function entender(texto) {
  const crudo = String(texto || '');
  const c = corregir(crudo);
  const p = plano(crudo);

  // ---- intención por puntaje ----
  const puntos = {};
  for (const [intencion, peso, re] of REGLAS) if (re.test(c)) puntos[intencion] = (puntos[intencion] || 0) + peso;
  const orden = Object.entries(puntos).sort((a, b) => b[1] - a[1]);
  let [intencion, puntaje] = orden[0] || [null, 0];
  const segunda = orden[1] ? orden[1][0] : null;

  // ---- datos ----
  const idSol = (c.match(/(?:solicitud|pedido)\s*(?:n(?:ro|umero)?\.?\s*)?#?\s*(\d{1,6})\b|#\s*(\d{1,6})\b|\b(?:cancel\w*|anul\w*|repet\w*|reenvi\w*)\s+(?:la |el )?(\d{1,6})\b/) || []);
  const idSolicitud = Number(idSol[1] || idSol[2] || idSol[3]) || null;
  let lote = conDigito((crudo.match(/\b(?:lote|orden|op|o\.p\.)\s*(?:de\s+producci[oó]n\s*)?(?:es\s+|era\s+|n(?:ro|°|º|umero)?\.?\s*)?[:#=]?\s*([A-Za-z0-9-]{3,15})\b/i) || [])[1]);
  const material = conDigito((crudo.match(/\b(?:material|c[oó]d(?:igo)?\.?\s+(?:de(?:l)?\s+)?(?:material|producto)|producto)\s*(?:es\s+|era\s+|n(?:ro|°|º)?\.?\s*)?[:#=]?\s*([A-Za-z0-9-]{4,18})\b/i) || [])[1]);
  let rmd = (crudo.match(/\brmd\s*(?:n(?:ro|°|º)?\.?\s*)?[:#]?\s*(\d{4,10})\b/i) || [])[1] || '';
  // Números sueltos: el código de un RMD (22…, 10 cifras) o de una orden (21… / 27…, 10 cifras) se reconocen por su forma;
  // los demás los clasifica el asistente con los datos de SAP (lote, material o RMD).
  const usados = new Set([lote, material, rmd].filter(Boolean));
  const sueltos = [];
  for (const m of crudo.matchAll(/(?<![\d.#])([A-Za-z]*\d[A-Za-z0-9-]{2,14})(?![\d.])/g)) {
    const v = m[1].toUpperCase();
    if (usados.has(v) || /^\d{1,2}(\.\d+)+$/.test(v) || idSolicitud === Number(v)) continue;
    if (/^\d{1,3}$/.test(v) || RE_DOSIS.test(v)) continue; // un número corto: orden de paso, decimales o número de solicitud
    if (/\bx\s*$/i.test(crudo.slice(0, m.index))) continue; // «X 1000»: la presentación
    if (!rmd && /^22\d{8}$/.test(v)) { rmd = v; continue; }
    if (!lote && /^2[17]\d{8}$/.test(v)) { lote = v; continue; }
    sueltos.push(v);
  }
  const numeros = numerosDe(crudo);
  const sino = c.match(RE_SINO);
  const sinPred = RE_SIN_PRED.test(c) && !sino;
  const antes = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); return x[0] === y[0] && x[1] === y[1] && x[2] < y[2]; };
  let predNum = '', excluido = '';
  const pd = c.match(RE_PRED_DE), pm = pd ? null : c.match(RE_PRED), pr = sinPred ? c.match(RE_PRED_RETIRADO) : null;
  if (sino) {
    predNum = normalizarNumero(sino[1]);
    if (pm && normalizarNumero(pm[1]) !== predNum) excluido = normalizarNumero(pm[1]);
  } else if (pr) {
    excluido = normalizarNumero(pr[1]);
  } else if (pd && !sinPred) {
    const paso = normalizarNumero(pd[1]);
    for (const m of c.slice(pd.index + pd[0].length).matchAll(/\d{1,2}(?:\.\d{1,3}){2}(?![\d.])/g)) {
      const v = normalizarNumero(m[0]);
      if (antes(v, paso) && RE_ANTES_PRED.test(c.slice(0, pd.index + pd[0].length + m.index))) predNum = v;
    }
  } else if (pm && !(sinPred && /^predecesor/.test(pm[0]))) {
    // «que no dependa del 4.4.9»: ese paso tampoco es el que se cambia.
    if (sinPred) excluido = normalizarNumero(pm[1]); else predNum = normalizarNumero(pm[1]);
  }
  const objetivo = predNum || excluido ? numeros.filter((n) => n !== predNum && n !== excluido) : numeros;
  let decimal = null;
  const dm = c.match(/\b(\d)\s*decimal\w*|\bdecimal\w*\s*(?:a|en|de|:|=)?\s*(\d)\b(?!\.\d)|\b(cero|ningun|ninguno|sin|un|uno|una|dos|tres|cuatro|cinco|seis)\s+decimal\w*/);
  if (dm) decimal = dm[1] !== undefined ? Number(dm[1]) : dm[2] !== undefined ? Number(dm[2]) : PALABRA_NUM[dm[3]];
  else if (/\b(enteros?|sin decimales?)\b/.test(c) && intencion === 'decimales') decimal = 0;
  else if (intencion === 'decimales') {
    const fin = c.match(/\b(?:a|con|en)\s+(\d)\b(?!\.?\d)/);
    if (fin) decimal = Number(fin[1]);
  }
  const paralelo = RE_PARALELO.test(c);
  const que = RE_CC.test(c) ? 'cc' : sinPred ? 'sin' : predNum || paralelo || pd ? 'pred' : '';
  if (!intencion && que) { intencion = 'habilitar'; puntaje = 4; }
  if (!intencion && decimal !== null && objetivo.length) { intencion = 'decimales'; puntaje = 4; }

  const unidad = (c.match(RE_UNIDAD) || [])[0] ? ((crudo.match(/%/) && '%') || (c.match(/\bunidad\w* (?:de |en |a )?([a-z%]{1,12})\b/) || [])[1] || 'otra') : '';
  return {
    intencion, puntaje, segunda, lote, material, rmd, idSolicitud, sueltos, etapa: etapaDe(crudo), numeros: objetivo, predNum, que, decimal,
    paralelo, noActiva: RE_NO_ACTIVA.test(c), tipoDato: RE_TIPO_DATO.test(c), unidad, cc: codigoCcDe(crudo), parametros: intencion === 'decimales' || RE_NO_ACTIVA.test(c) ? parametrosDe(c) : [],
    saludo: RE_SALUDO.test(p) || RE_SALUDO.test(c), gracias: RE_GRACIAS.test(c), despedida: RE_DESPEDIDA.test(c),
    si: RE_SI.test(p), no: RE_NO.test(p) && !RE_SI.test(p), abortar: RE_ABORTAR.test(p), correccion: RE_CORRECCION.test(p),
    pregunta: RE_PREGUNTA.test(crudo.trim()) || RE_PREGUNTA.test(p), corregido: c,
  };
}

/** ¿Trae algún dato para ubicar el RMD? */
export const traeUbicacion = (x) => Boolean(x.lote || x.material || x.rmd || (x.sueltos && x.sueltos.length));
