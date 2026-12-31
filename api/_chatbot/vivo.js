// Masters del portal en vivo. El lector de RMD-MEJORAS (workflow «Masters en vivo») deja en Supabase las versiones que cambiaron en
// SAP desde el último «Enviar a Status RMD» y la hora de cada lectura; aquí se ponen encima de lo que ya tiene Status RMD y se
// avisa al lector cuando alguien abre el asistente. Usa tres filas de chatbot_conversaciones que no son conversaciones: es una
// tabla cerrada a la clave pública y sus cambios no hacen recalcular las pantallas de Status RMD.
import zlib from 'node:zlib';
import { sb } from './supabase.js';
import { avisarGithub } from './avisos.js';

export const FILA = 'sistema-masters', PULSO = 'sistema-masters-pulso', USO = 'sistema-masters-uso';
export const EN_VIVO_MS = 90 * 1000; // con una lectura de SAP más reciente que esto, está en vivo
const ANOTAR_CADA_MS = 40 * 1000; // el lector termina a los 4 min sin uso
const AVISAR_CADA_MS = 150 * 1000; // lo que tarda como mucho en arrancar y hacer su primera lectura

export function descomprimir(v) {
  if (v && typeof v === 'object' && typeof v.__gz === 'string') return JSON.parse(zlib.gunzipSync(Buffer.from(v.__gz, 'base64')).toString('utf8'));
  return v;
}

const claveFila = (f) => `${f[0] || ''}|${f[10] || ''}|${Number(f[2]) || 0}|${f[4] || ''}`;
const claveVivo = (x) => `${x.codigo}|${x.solicitud}|${x.version}|${x.etapa}`;

/**
 * Lo guardado en Status RMD con los cambios de SAP encima: { preciso, detalle, flujo } con sus mismos formatos. Sin cambios, o si son de
 * antes de la última sincronización completa, devuelve lo mismo que recibió.
 */
export function ponerEncima({ preciso, detalle, flujo }, vivo) {
  if (!vigente(preciso, vivo)) return { preciso, detalle, flujo };
  const nuevas = new Map(vivo.filas.map((x) => [claveVivo(x), x]));
  const linajes = new Map(), porCodigo = new Map(), quitadas = new Set(vivo.quitadas || []);
  for (const f of preciso.filas) { linajes.set(claveFila(f), f[1]); if (f[0]) porCodigo.set(`${f[0]}|${f[4]}`, f[1]); }
  // Una versión nueva va en el master de su versión anterior; sin ella, en el de su mismo código, o empieza uno propio.
  function linajeDe(x, vueltas = 0) {
    const k = claveVivo(x);
    if (linajes.has(k)) return linajes.get(k);
    const a = x.anterior && (linajes.get(x.anterior) || (nuevas.has(x.anterior) && vueltas < 50 && linajeDe(nuevas.get(x.anterior), vueltas + 1)));
    const l = a || (x.codigo && porCodigo.get(`${x.codigo}|${x.etapa}`)) || (x.principal && porCodigo.get(`${x.principal}|${x.etapa}`)) || (x.principal ? `M:${x.principal}|${x.etapa}` : x.codigo ? `M:${x.codigo}` : `SOL-${x.solicitud}`);
    linajes.set(k, l);
    return l;
  }
  const filas = preciso.filas.filter((f) => { const k = claveFila(f); return !nuevas.has(k) && !quitadas.has(k); });
  for (const x of vivo.filas) filas.push([x.codigo, linajeDe(x), x.version, x.estado, x.etapa, '', x.material, x.desc, x.recetas, x.fechaRegistro, x.solicitud]);
  const deDetalle = (d) => `${d.codigo || ''}|${d.solicitud || ''}|${Number(d.version) || 0}|${d.etapa || ''}`;
  const det = (Array.isArray(detalle) ? detalle : []).filter((d) => { if (!d) return false; const k = deDetalle(d); return !nuevas.has(k) && !quitadas.has(k); });
  for (const x of vivo.filas) {
    const planta = /ATE/i.test(x.planta) ? 'P1' : /LIMA/i.test(x.planta) ? 'P2' : x.planta;
    det.push({ codigo: x.codigo, solicitud: x.solicitud, version: x.version, etapa: x.etapa, estado: x.estado, descripcion: x.desc, codigoPorDefecto: x.material, planta,
      seccion: x.seccion, observacion: x.observacion, produccionEstado: x.produccionEstado, fechaRegistro: x.fechaRegistro, fechaAutorizacion: x.fechaAutorizacion });
  }
  const tocadas = new Set(vivo.filas.map((x) => `${x.codigo}|${x.version}`));
  const items = ((flujo && flujo.items) || []).filter((i) => Array.isArray(i) && !tocadas.has(`${i[0]}|${Number(i[2]) || 0}`));
  for (const x of vivo.filas) if (x.flujo) items.push(x.flujo);
  return { preciso: { ...preciso, filas }, detalle: det, flujo: { ...flujo, items } };
}

/** ¿Los cambios son posteriores a la última sincronización completa? */
export const vigente = (preciso, vivo) => Boolean(preciso && Array.isArray(preciso.filas) && vivo && Array.isArray(vivo.filas) && !(Date.parse(preciso.generado) > Date.parse(vivo.generado)));

let anotado = 0, despertado = 0;
/** Para las pruebas. */
export const olvidarUso = () => { anotado = despertado = 0; };
/** Se despertó al lector y aún no hace su primera lectura. */
export const despertando = () => Date.now() - despertado < AVISAR_CADA_MS;

/**
 * Alguien está usando el asistente: se anota (como mucho cada 40 s) y, si nadie está leyendo SAP, se despierta al lector.
 * pulso: hora de la última lectura (ms). Nunca falla hacia afuera.
 */
export async function anotarUso(pulso = 0) {
  const ahora = Date.now();
  if (ahora - anotado < ANOTAR_CADA_MS) return;
  anotado = ahora;
  try {
    const [u] = await sb(`chatbot_conversaciones?contacto=eq.${USO}&select=mensajes`);
    let avisado = Date.parse((u && u.mensajes && u.mensajes.avisado) || '') || 0;
    const avisar = ahora - pulso > EN_VIVO_MS && ahora - avisado > AVISAR_CADA_MS;
    if (avisar) avisado = ahora;
    // Primero se anota el uso: el lector lo comprueba al arrancar.
    await sb('chatbot_conversaciones', {
      method: 'POST', prefer: 'resolution=merge-duplicates',
      body: { contacto: USO, huella: 'masters', mensajes: { avisado: avisado ? new Date(avisado).toISOString() : '' }, actualizado: new Date(ahora).toISOString() },
    });
    despertado = avisar && !(await avisarGithub('masters-en-vivo')) ? 0 : avisado;
  } catch (e) { console.error('masters en vivo', e.message); }
}
