// Controles de cambio de las Observaciones de una versión del RMD, con las mismas reglas que el userscript
// (bloque Pendientes): una línea cuenta como aplicada solo si EMPIEZA con el CC («26-379-CC/…»), o dice que ya se aplicó;
// «pendiente / falta / se suspende por <CC>» es pendiente y pesa más que aplicado en la misma versión; «no aplica» no cuenta.
// Solo se devuelven los códigos (nunca responsables ni descripciones).

const plano = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const limpio = (t) => String(t || '').replace(/\s+/g, ' ').trim();

// 26-379-CC · 26-379 -CC · 2026-379-CC · CC-26-379-CC · CC 26-379 · CC-26-379 · CC N.° 26-379
const RE_CC = /\b((?:20)?\d{2})\s*[-–]\s*(\d{2,4})\s*[-–]?\s*CC\b|\bC\.?\s?C\.?\s*(?:N\.?\s*[°º]?\s*|[-–]\s*)?((?:20)?\d{2})\s*[-–]\s*(\d{2,4})\b/gi;
const codigoCC = (a, n) => `${String(a).slice(-2)}-${String(n).padStart(3, '0')}-CC`;
// No conformidades / desviaciones: 24-1012-DES · NC 24-1012 · NC-24-2044-DES → «24-1012-DES»
const RE_NC = /\b(?:N\.?C|DES)\.?\s*[-–:]?\s*((?:20)?\d{2})\s*[-–]\s*(\d{3,4})(?:\s*[-–]\s*(?:DES|D))?\b|\b((?:20)?\d{2})\s*[-–]\s*(\d{3,4})\s*[-–]\s*(?:DES|D)\b/gi;

export function ccsDe(texto) {
  const out = [], t = String(texto || '');
  let m;
  RE_CC.lastIndex = 0; RE_NC.lastIndex = 0;
  while ((m = RE_CC.exec(t))) { const c = m[1] ? codigoCC(m[1], m[2]) : codigoCC(m[3], m[4]); if (!out.includes(c)) out.push(c); }
  while ((m = RE_NC.exec(t))) { const c = `${String(m[1] || m[3]).slice(-2)}-${m[2] || m[4]}-DES`; if (!out.includes(c)) out.push(c); }
  return out;
}

/** El código de un CC escrito como se escriba («26-503», «cc 26-503», «26-503-CC», «2026-503-cc») o null. */
export function codigoCcDe(texto) {
  const c = ccsDe(texto)[0];
  if (c) return c;
  const m = /\b(?:cc|control de cambios?)\s*(?:n\.?\s*[°º]?\s*)?((?:20)?\d{2})\s*[-–]\s*(\d{2,4})\b/i.exec(String(texto || ''));
  return m ? codigoCC(m[1], m[2]) : null;
}

const RE_SUSP = /\bSUSPEN(?:DE|DIDO|DIDA|DER|DIO|DEMOS)\b/;
const RE_SUSP_CC = /\bC\.?C\b|\bCONTROL(?:ES)?\s+DE\s+CAMBIOS?\b/;
const RE_SUSP_MOTIVO = /\bPOR\s+(?:LA\s+|UNA\s+)?NUEVA\s+VERSION\b/;
const RE_PEND = new RegExp([
  '\\bPENDIENTES?\\b', '\\bPEND\\b\\.?', '\\bPEN\\)', '\\bPOR\\s+(?:APLICAR|INCLUIR|ACTUALIZAR|IMPLEMENTAR|CORREGIR|AGREGAR|INGRESAR|CAMBIAR|REVISAR|DEFINIR|CONFIRMAR|VALIDAR)\\b',
  '\\bFALTA(?:N|RIA)?\\b', '\\bQUEDA(?:N)?\\s+PENDIENTE', '\\b(?:SIGUIENTE|PROXIMA|POSTERIOR)\\s+VERSION\\b', '\\bEN\\s+OTRA\\s+VERSION\\b', '\\bA\\s+LA\\s+ESPERA\\b', '\\bEN\\s+ESPERA\\b',
  '\\bNO\\s+SE\\s+(?:APLICO|INCLUYO|ACTUALIZO|CONSIDERO|IMPLEMENTO)\\b', '\\bSE\\s+APLICARA\\b', '\\bHASTA\\s+(?:QUE|LA\\s+APROBACION|APROBAR)\\b'].join('|'));
const RE_HECHO = /\b(?:SE\s+APLICO|APLICAD[OA]S?|SE\s+INCLUYO|INCLUID[OA]S?|SE\s+IMPLEMENTO|IMPLEMENTAD[OA]S?|LEVANTAD[OA]S?|SUBSANAD[OA]S?|RESUELT[OA]S?|ATENDID[OA]S?|CERRAD[OA]S?|YA\s+SE)\b/;
const RE_NO_APLICA = /\bNO\s+(?:SE\s+)?APLICA(?:N|RA|RAN)?\b|\bNO\s+CORRESPONDE\b|\bSIN\s+EFECTO\b|\bSE\s+DESCARTA\b|\bDESCARTAD[OA]\b|\bANULAD[OA]\b/;
const esPendiente = (p, ccs) => !RE_HECHO.test(p) && (RE_PEND.test(p) || (RE_SUSP.test(p) && (ccs.length > 0 || RE_SUSP_CC.test(p)) && !RE_SUSP_MOTIVO.test(p)));
// Delante del código puede ir la fecha e iniciales («20261022CJ», «20261022CJ-1-C1.0-…»), «CONTROL DE CAMBIO» o «CC-».
const PREFIJO_CC = /^\s*(?:\d{8}\s*[A-ZÑ]{2,3}(?:-[^\s]*)?[\s:-]*)?(?:CONTROL\s+DE\s+CAMBIO\s*[:-]?\s*|C\.?C\.?\s*[-:]\s*(?=\d))?/i;
const empiezaConCc = (linea) => {
  const m = /^\s*((?:20)?\d{2})\s*-\s*(\d{2,4})\s*-?\s*CC\b/i.exec(String(linea).replace(PREFIJO_CC, ''));
  return m ? codigoCC(m[1], m[2]) : null;
};

function lineas(texto) {
  // Lo que va antes del primer CC («pendiente 26-294-CC/…») sigue en su línea: así no se separa del CC.
  const CORTE = /(?=\b\d{2}\s*-\s*\d{2,4}\s*-\s*CC\s*\/)/i, ES_CC = /^\s*\d{2}\s*-\s*\d{2,4}\s*-\s*CC\s*\//i;
  return String(texto || '').split(/\r?\n/).flatMap((l) => {
    const ps = l.split(CORTE);
    if (ps.length > 1 && limpio(ps[0]) && !ES_CC.test(ps[0])) ps.splice(0, 2, ps[0] + ps[1]);
    return ps;
  }).map(limpio).filter(Boolean);
}

// Motivos de suspensión que se escriben en las Observaciones, del más preciso al más general.
const MOTIVOS = [
  [/\bNUEVA\s+VERSION\b|\bVERSION\s+(?:NUEVA|ACTUALIZADA|VIGENTE)\b/, 'por una nueva versión'],
  [/\bMIGRA(?:CION|DO|R)\b/, 'por migración'],
  [/\bAUDITORIA\b/, 'por una auditoría'],
  [/\bNO\s+CONFORMIDAD|\bN\.?C\b|\bDESVIACION/, 'por una no conformidad'],
  [/\bDESCONTINUAD|\bDAR\s+DE\s+BAJA\b|\bINACTIVO\b/, 'producto descontinuado'],
  [/\bCAMBIO\s+DE\s+(?:MATERIAL|RECETA|LISTA)|\bRECETA\b|\bLISTA\s+DE\s+MATERIALES\b/, 'por un cambio en su receta'],
  [/\bC\.?C\b|\bCONTROL(?:ES)?\s+DE\s+CAMBIOS?\b/, 'por un control de cambios'],
];

/** Por qué se suspendió, según sus Observaciones («por el 26-294-CC», «por migración»), o '' si no lo dicen. */
export function motivoSuspension(texto) {
  const ls = lineas(texto).map((l) => ({ l, p: plano(l) })).filter(({ p }) => RE_SUSP.test(p) || /\bDESCONTINUAD|\bDAR\s+DE\s+BAJA\b/.test(p));
  for (const { l, p } of ls) {
    const ccs = ccsDe(l);
    if (ccs.length) return `por ${ccs.length > 1 ? 'los' : /-DES$/.test(ccs[0]) ? 'la' : 'el'} ${ccs.length > 1 ? `${ccs.slice(0, -1).join(', ')} y ${ccs.at(-1)}` : ccs[0]}`;
    const m = MOTIVOS.find(([re]) => re.test(p));
    if (m) return m[1];
  }
  return '';
}

/** { aplicados, pendientes }: códigos de CC/DES de una versión (el pendiente gana si la misma versión dice las dos cosas). */
export function ccDeObservacion(texto) {
  const aplicados = new Set(), pendientes = new Set();
  if (!texto) return { aplicados: [], pendientes: [] };
  for (const l of lineas(texto)) {
    const p = plano(l), ccs = ccsDe(l);
    if (!ccs.length) continue;
    if (esPendiente(p, ccs)) { ccs.forEach((c) => pendientes.add(c)); continue; }
    if (RE_NO_APLICA.test(p)) continue;
    if (RE_HECHO.test(p)) { ccs.forEach((c) => aplicados.add(c)); continue; }
    const c = empiezaConCc(l);
    if (c) aplicados.add(c);
  }
  for (const c of pendientes) aplicados.delete(c);
  return { aplicados: [...aplicados], pendientes: [...pendientes] };
}
