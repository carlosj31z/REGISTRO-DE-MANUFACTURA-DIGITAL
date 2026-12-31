// Prueba del asistente guiado (sin IA de pago), sin internet: Supabase, GitHub y WhatsApp simulados.
//   node herramientas/chatbot/probar_guiado.mjs
// A: sin datos de SAP en Status RMD (el ejecutor ubica el RMD).
// B: con pocos datos de prueba, uno de cada caso (ficha al instante, etapa y RMD ubicados, flujo, órdenes).
// C: con el maestro de demostración (listados, explorador, varias plantillas a la vez, varios cambios en un mensaje).
// D: API (seguimiento, explorador, ficha, Excel, cancelar, diagnóstico).
import estricto from 'node:assert/strict';
import { instalar, tablas, enviados, consultas } from './simulado.mjs';
import { kvDePrueba, kvDeDemostracion } from './datos_prueba.mjs';

// Todas las comprobaciones corren aunque alguna falle; al final se listan las que fallaron, con su línea.
const fallas = [];
let comprobadas = 0;
const assert = new Proxy(estricto, { get: (o, k) => (...a) => {
  comprobadas++;
  try { o[k](...a); } catch (e) {
    const linea = [...e.stack.matchAll(/probar_guiado\.mjs:(\d+)/g)].map((m) => Number(m[1])).find((n) => n > 30);
    const visto = typeof a[0] === 'string' ? a[0] : JSON.stringify(a[0]);
    fallas.push(`línea ${linea}: ${k} ${a[1] instanceof RegExp ? a[1] : JSON.stringify(a[1])}\n    se obtuvo: ${String(visto).replace(/\n/g, ' ⏎ ').slice(0, 700)}`);
  }
} });

delete process.env.CHATBOT_MOTOR; // por defecto: guiado
process.env.CHATBOT_CLAVE = 'clave-web';
process.env.CHATBOT_CLAVE_ANALISTA = 'analista';
process.env.CHATBOT_WHATSAPP_ANALISTA = '51999000111';
process.env.CHATBOT_LIMITE_HORA = '60';
process.env.WHATSAPP_TOKEN = 'tok'; process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
process.env.GITHUB_DISPATCH_TOKEN = 'gh';
process.env.GITHUB_EJECUTOR_REPO = 'carlosj31z/AUTOMATIZACION-DE-RMD'; // nombre viejo: se corrige solo
instalar();
const { default: chatbot } = await import('../../api/chatbot.js');
const { olvidarDatos } = await import('../../api/_chatbot/datos.js');
const { corregir } = await import('../../api/_chatbot/texto.js');

function llamar(body, headers = { 'x-clave': 'clave-web' }) {
  return new Promise((ok) => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(d) { ok({ status: this.statusCode, body: d }); return this; } };
    chatbot({ method: 'POST', body, headers }, res);
  });
}
// Una conversación nueva: devuelve la función para escribir en ella.
let nCharla = 0;
const charla = (headers) => {
  const contacto = `web:prueba-${String(++nCharla).padStart(4, '0')}`;
  const decir = async (texto) => (await llamar({ accion: 'mensaje', contacto, nombre: 'Ana', area: 'Produccion', texto }, headers)).body;
  decir.contacto = contacto;
  decir.seguidos = async (...textos) => { let r; for (const t of textos) r = await decir(t); return r; };
  return decir;
};
const sol = () => tablas.chatbot_solicitudes;
const ultima = () => sol().at(-1) || {};
const cuantas = () => sol().length;
const cambiosDe = (s) => JSON.stringify((s.cambios || []).map((c) => Object.values(c).join(' ')));
let r, decir;

// ============================================================ A. sin datos de SAP
assert.equal((await llamar({ accion: 'estado' })).body.motor, 'guiado');
decir = charla();
r = await decir('hola');
assert.match(r.texto, /Buen(os|as) .*Ana\. Le saluda el asistente/);
assert.match(r.texto, /1\. Buscar un producto o RMD[^\n]*\n2\. Pedir plantillas para Producción[^\n]*\n3\. Pedir el PDF del master[^\n]*\n4\. Habilitar un paso[^\n]*\n5\. Cambiar los decimales de un dato[^\n]*\n6\. Consultar al analista[^\n]*\n7\. Ver mis solicitudes[^\n]*\n8\. Preguntas frecuentes/);
assert.doesNotMatch(r.texto, /\p{Extended_Pictographic}/u, 'sin emojis');
assert.deepEqual(r.bloques.find((b) => b.tipo === 'menu').opciones.map((o) => o.clave), ['buscar', 'plantilla', 'pdf', 'habilitar', 'decimales', 'consulta', 'mis', 'faq']);

// Caso real: habilitar para Producción 4.4.11 y 4.4.11.1 del lote 2100886 (quitar la casilla Estado CC), con el menú
r = await decir('4'); assert.match(r.texto, /¿Cómo ubico el RMD\?\n1\. Con el número de lote \(o de la orden\)\n2\. Con el código del material o el nombre del producto/);
r = await decir('1'); assert.match(r.texto, /número de lote/);
r = await decir('ab'); assert.match(r.texto, /Disculpe, no le entendí.*número de lote/s);
r = await decir('2100886'); assert.match(r.texto, /¿De qué etapa es el RMD\?\n1\. FABRICACION\n2\. ENVASE\n3\. RECUBRIMIENTO\n4\. INSPECCION\n5\. ACONDICIONADO/);
r = await decir('fab'); assert.match(r.texto, /número del paso tal como aparece en el registro/);
r = await decir('11'); assert.match(r.texto, /número completo como aparece en el registro \(por ejemplo 4\.4\.11\)/);
r = await decir('4.4.11.- EL JEFE O SUPERVISOR VERIFICA, 4.4.11.1.- FECHA / HORA DE VERIFICACION');
assert.match(r.texto, /¿Qué necesita en esos pasos \(4\.4\.11 y 4\.4\.11\.1\)\?\n1\. Que lo registre Producción/);
r = await decir('2'); assert.match(r.texto, /4\.4\.11\.1 es un proceso menor y no tiene predecesor/);
r = await decir('1');
assert.match(r.texto, /Resumen:\nLote 2100886, FABRICACION\n- Pasos 4\.4\.11 y 4\.4\.11\.1: que los registre Producción \(se quita la casilla Estado CC\)/);
assert.match(r.texto, /1\. Confirmar\n2\. Agregar otro cambio a este mismo RMD\n3\. Corregir \(empezar de nuevo\)\n0\. Cancelar/);
r = await decir('1');
assert.match(r.texto, /Registré su solicitud #1\. Se aplicará en SAP/);
assert.equal(ultima().estado, 'lista'); assert.equal(ultima().automatica, true); assert.equal(ultima().prioridad, 'alta');
assert.equal(ultima().rmd, null); assert.equal(ultima().op_lote, '2100886'); assert.equal(ultima().etapa, 'FABRICACION');
assert.equal(ultima().resumen, 'Habilitar para Producción 4.4.11, 4.4.11.1');
assert.deepEqual(ultima().cambios, [{ accion: 'quitar_cc', numero: '4.4.11' }, { accion: 'quitar_cc', numero: '4.4.11.1' }]);
const gh = enviados.find((e) => e.a === 'github');
assert.ok(gh, 'despierta al ejecutor');
assert.match(gh?.url, /repos\/carlosj31z\/RMD-MEJORAS\/dispatches$/, 'nombre nuevo del repositorio del ejecutor');
assert.ok(enviados.some((e) => e.a === 'whatsapp' && /Paso 4\.4\.11 → quitar la casilla Estado CC/.test(e.cuerpo.text.body)));

// Decimales con el material: la opción n son n decimales. Ya hay un RMD de antes: se ofrece primero.
await decir('0'); r = await decir('5'); assert.match(r.texto, /¿Cómo ubico el RMD\?\n1\. El mismo de antes: lote 2100886, FABRICACION\n2\. Con el número de lote/);
r = await decir('3'); assert.match(r.texto, /código del material/);
r = await decir('3000123'); assert.match(r.texto, /etapa/);
r = await decir('2'); assert.match(r.texto, /número del paso/); // ENVASE
r = await decir('4.5.3'); assert.match(r.texto, /¿Cuántos decimales necesita\?\n1\. 1 decimal\n2\. 2 decimales\n3\. 3 decimales/);
assert.match(r.texto, /7\. Sin decimales \(0\)/);
r = await decir('2'); assert.match(r.texto, /Material 3000123, ENVASE\n- Paso 4\.5\.3: 2 decimales/);
await decir('1');
const sDecimales = ultima();
assert.equal(sDecimales.estado, 'lista'); assert.equal(sDecimales.op_lote, null); assert.equal(sDecimales.material, '3000123'); assert.equal(sDecimales.etapa, 'ENVASE');
assert.deepEqual(sDecimales.cambios, [{ accion: 'configurar_decimal', numero: '4.5.3', decimal: 2 }]);

// Consulta para el analista: un solo mensaje y, si no lo dice, de qué RMD. La descripción es texto libre (no se interpreta).
await decir('0'); r = await decir('6'); assert.match(r.texto, /en un solo mensaje su consulta/);
r = await decir('el boton de guardar no responde y necesito el pdf');
assert.match(r.texto, /¿De qué RMD se trata\?\n1\. De un lote u orden en proceso\n2\. De un producto[^\n]*\n3\. De ninguno en particular/);
r = await decir('3'); assert.match(r.texto, /Registré su solicitud #\d+\. El analista de Documentación Técnica la revisará/);
assert.equal(ultima().estado, 'nueva'); assert.equal(ultima().automatica, false);
assert.equal(ultima().detalle, 'el boton de guardar no responde y necesito el pdf');

r = await decir('7'); assert.match(r.texto, /Sus últimas solicitudes:\n#3 · [^\n]*la revisa el analista/); // ver mis solicitudes desde el menú
assert.match(r.texto, /escriba «cancelar 3»/);

// Plantilla y PDF del master (primero el material; con lote también se pide la etapa)
await decir('0'); r = await decir('2'); assert.match(r.texto, /plantilla para Producción.*\n\n¿Cómo ubico el RMD\?\n1\. El mismo de antes: material 3000123, ENVASE\n2\. Con el código del material/s);
r = await decir('3'); assert.match(r.texto, /número de lote/);
r = await decir('L2611A'); assert.match(r.texto, /etapa/);
r = await decir('1'); assert.match(r.texto, /Registré su solicitud #4.*enlace de descarga/s);
const sPlantilla = ultima();
assert.equal(sPlantilla.tipo, 'documento'); assert.equal(sPlantilla.estado, 'lista'); assert.deepEqual(sPlantilla.cambios, [{ accion: 'plantilla' }]); assert.equal(sPlantilla.etapa, 'FABRICACION');
await decir('0'); r = await decir.seguidos('3', '2'); assert.match(r.texto, /código del material/);
r = await decir('3000123'); r = await decir('5'); assert.match(r.texto, /enlace de descarga/);
assert.equal(ultima().etapa, 'ACONDICIONADO'); assert.equal(ultima().cambios[0].accion, 'pdf_master');

// Texto libre con saludo: solo pide lo que falta (la etapa)
r = await decir('Hola, buenas tardes. Necesito el PDF master del lote L2611B por favor');
assert.match(r.texto, /PDF del master.*etapa/s);
r = await decir('envase'); assert.match(r.texto, /Registré su solicitud #6/);
assert.equal(ultima().tipo, 'documento'); assert.equal(ultima().cambios[0].accion, 'pdf_master'); assert.equal(ultima().op_lote, 'L2611B'); assert.equal(ultima().etapa, 'ENVASE');
r = await decir('quisiera saber el estado del material 3000123 envase'); // sin datos de SAP lo consulta el ejecutor
assert.match(r.texto, /Registré su solicitud #7/); assert.equal(ultima().tipo, 'estado'); assert.equal(ultima().etapa, 'ENVASE');

// Pedido escrito completo, como lo dicen en planta: todo de una vez, solo confirma
decir = charla();
r = await decir('habilitar para PRODUCCION 4.4.11.- EL JEFE O SUPERVISOR... 4.4.11.1.- FECHA / HORA DE VERIFICACION del lote 2100886 fabricacion');
assert.match(r.texto, /Resumen:\nLote 2100886, FABRICACION\n- Pasos 4\.4\.11 y 4\.4\.11\.1: que los registre Producción/);
await decir('1'); assert.deepEqual(ultima().cambios.map((c) => c.accion), ['quitar_cc', 'quitar_cc']);
r = await decir('en el lote 2100886 fab el 4.4.12 para produccion'); // sin el verbo «habilitar»
assert.match(r.texto, /- Paso 4\.4\.12: que lo registre Producción/);

// Habilitar desde otro paso, con la orden en vez del lote; validaciones del predecesor
decir = charla();
r = await decir('me pueden habilitar un paso'); assert.match(r.texto, /Con gusto le ayudo a habilitar el paso/);
r = await decir('orden 2100032380'); assert.match(r.texto, /etapa/);
r = await decir.seguidos('1', '4.4.20', '2'); assert.match(r.texto, /desde el que debe poder registrarse/);
r = await decir('4.4.25'); assert.match(r.texto, /Debe ser un paso anterior al 4\.4\.20/);
r = await decir('4.4.15.1'); assert.match(r.texto, /proceso menor no puede ser predecesor/);
r = await decir('4.4.15'); assert.match(r.texto, /- Paso 4\.4\.20: que se pueda registrar desde el paso 4\.4\.15/);
await decir('1');
const sPredecesor = ultima();
assert.deepEqual(sPredecesor.cambios, [{ accion: 'cambiar_predecesor', numero: '4.4.20', predecesor_numero: '4.4.15' }]);
assert.equal(sPredecesor.op_lote, '2100032380'); assert.equal(sPredecesor.estado, 'lista');
r = await decir('gracias'); assert.match(r.texto, /Con mucho gusto/);

// Errores de tipeo y todo en una frase: «abilitar el pazo … fab»
r = await decir('abilitar el pazo 4.4.20 desde el 4.4.15 orden 2100032380 fab');
assert.match(r.texto, /Lote 2100032380, FABRICACION\n- Paso 4\.4\.20: que se pueda registrar desde el paso 4\.4\.15/);
r = await decir('si'); assert.match(r.texto, /Registré su solicitud #\d+/);
// Palabras comunes que se parecen a las del asistente no cambian el pedido («pantalla» no es «plantilla»)
assert.equal(corregir('la pantalla se quedo en blanco en la noche'), 'la pantalla se quedo en blanco en la noche');
assert.equal(corregir('avilitar el pazo, predesesor, berzion bijente'), 'habilitar el paso, predecesor, version vigente');

// Predecesores como los piden por correo
decir = charla();
r = await decir('considerar como predecesor la culminacion del punto 4.4.9 para los pasos 4.4.10 y 4.4.11, lote 2100886 fab');
assert.match(r.texto, /- Pasos 4\.4\.10 y 4\.4\.11: que se puedan registrar desde el paso 4\.4\.9/);
r = await decir.seguidos('0', 'habilitar en paralelo los pasos 4.4.9 y 4.4.10 con predecesor en comun 4.4.8, lote 2100886 fab');
assert.match(r.texto, /- Pasos 4\.4\.9 y 4\.4\.10: que se puedan registrar desde el paso 4\.4\.8/);
r = await decir.seguidos('0', 'quitar el predecesor del 4.4.20, lote 2100886 fab');
assert.match(r.texto, /- Paso 4\.4\.20: sin predecesor|- Paso 4\.4\.20: que no dependa de ningún paso/);
r = await decir.seguidos('0', 'que el 4.4.20 dependa del 4.4.18, lote 2100886 fab');
assert.match(r.texto, /- Paso 4\.4\.20: que se pueda registrar desde el paso 4\.4\.18/);
r = await decir.seguidos('0', '4.4.10 predecesor 4.4.9, 4.4.12 predecesor 4.4.11, lote 2100886 fab');
assert.match(r.texto, /Entendí 2 cambios[\s\S]*- Paso 4\.4\.10: [^\n]*4\.4\.9\n- Paso 4\.4\.12: [^\n]*4\.4\.11/);

// Decimales por el nombre del parámetro, como los pide Calidad en Proceso
r = await decir.seguidos('0', 'cambiar decimales del espesor a 1 con unidad de %, material 3000123 envase');
assert.match(r.texto, /Material 3000123, ENVASE\n- Dato «espesor»: 1 decimal\n- Unidad de medida \(%\): esa no se cambia por aquí/);
await decir('1'); assert.match(JSON.stringify(ultima().cambios) + ultima().detalle, /espesor/i);

// Correcciones escritas en el resumen
decir = charla();
r = await decir('desimales del 4.5.3 a 2, material 3000123 envase');
assert.match(r.texto, /Material 3000123, ENVASE\n- Paso 4\.5\.3: 2 decimales/);
r = await decir('no, mejor 3 decimales'); assert.match(r.texto, /Corregido\.[\s\S]*- Paso 4\.5\.3: 3 decimales/);
r = await decir('la etapa es acondicionado'); assert.match(r.texto, /Corregido\.[\s\S]*Material 3000123, ACONDICIONADO/);
r = await decir('también el 4.5.4'); assert.match(r.texto, /- Pasos 4\.5\.3 y 4\.5\.4: 3 decimales/);
r = await decir('no'); assert.match(r.texto, /¿Qué desea corregir\?/);
r = await decir('confirmo');
assert.match(r.texto, /Registré su solicitud #\d+/);
assert.deepEqual(ultima().cambios, [{ accion: 'configurar_decimal', numero: '4.5.3', decimal: 3 }, { accion: 'configurar_decimal', numero: '4.5.4', decimal: 3 }]);
assert.equal(ultima().etapa, 'ACONDICIONADO');

// Varios cambios en una sola solicitud (mismo RMD), paso a paso
decir = charla();
await decir('habilitar para produccion el 4.4.11 lote 2100886 fab');
r = await decir('2'); assert.match(r.texto, /¿Qué otro cambio necesita/);
r = await decir('3 decimales en el 4.5.3');
assert.match(r.texto, /Lote 2100886, FABRICACION\n- Paso 4\.4\.11: que lo registre Producción \(se quita la casilla Estado CC\)\n- Paso 4\.5\.3: 3 decimales/);
await decir('1');
assert.deepEqual(ultima().cambios, [{ accion: 'quitar_cc', numero: '4.4.11' }, { accion: 'configurar_decimal', numero: '4.5.3', decimal: 3 }]);
assert.equal(ultima().resumen, 'Habilitar para Producción 4.4.11 · Decimales 4.5.3: 3');

// Un proceso menor solo puede quitar la casilla: se entiende solo
r = await decir('habilitar el 4.4.11.1 lote 2100886 fab');
assert.match(r.texto, /4\.4\.11\.1 es un proceso menor: no tiene predecesor, así que lo que se puede hacer es quitar la casilla Estado CC/);
assert.match(r.texto, /- Paso 4\.4\.11\.1: que lo registre Producción/);
r = await decir('0'); assert.match(r.texto, /¿En qué le puedo ayudar\?/);

// El mismo RMD de antes: no hace falta repetir el lote
r = await decir('plantilla del mismo lote'); assert.match(r.texto, /Registré su solicitud #\d+/);
assert.equal(ultima().op_lote, '2100886'); assert.equal(ultima().etapa, 'FABRICACION'); assert.equal(ultima().cambios[0].accion, 'plantilla');

// Preguntas escritas, glosario y ayuda
decir = charla();
r = await decir('¿qué pasos no llevan predecesor?');
assert.match(r.texto, /^Rendimiento, Condiciones ambientales/); assert.match(r.texto, /1\. Habilitar un paso/);
r = await decir('1'); assert.match(r.texto, /Con gusto le ayudo a habilitar el paso/);
r = await decir('que es la vigente'); assert.match(r.texto, /última versión Autorizada[\s\S]*¿Cómo ubico el RMD\?/); // responde y sigue donde estaba
r = await decir('que significa estado cc'); assert.match(r.texto, /Calidad en Operaciones/);
await decir('0'); r = await decir('8'); assert.match(r.texto, /Preguntas frecuentes:\n1\. ¿Qué es «habilitar un paso»\?/);
r = await decir('3'); assert.match(r.texto, /Lo habitual es 3 en cantidades/);
r = await decir('ayuda'); assert.match(r.texto, /cancelar 12/);
r = await decir('¿cómo descargo un listado en excel?'); assert.match(r.texto, /«suspendidos de ATE en Excel»/);

// Una sola palabra, como quien toca una opción del menú
for (const [palabra, sale] of [['consulta', /en un solo mensaje su consulta/], ['solicitudes', /Por ahora no tiene solicitudes registradas/],
  ['preguntas', /Preguntas frecuentes:/], ['plantilla', /plantilla para Producción/], ['habilitar', /habilitar el paso/], ['decimales', /decimales/]]) {
  r = await charla()(palabra); assert.match(r.texto, sale, palabra);
}

// Mensaje largo que no se entiende: se ofrece pasarlo al analista tal cual
decir = charla();
r = await decir('blablabla'); assert.match(r.texto, /Disculpe, no le entendí|no reconocí/);
r = await decir('ayer en la noche la pantalla se quedo en blanco cuando quisimos firmar');
assert.match(r.texto, /¿De qué RMD se trata\?/);
let antes = cuantas();
r = await decir('de ninguno'); assert.match(r.texto, /Registré su solicitud/);
assert.equal(cuantas(), antes + 1); assert.equal(ultima().estado, 'nueva'); assert.match(ultima().detalle, /pantalla se quedo en blanco/);

// Una falla del portal va al analista aunque hable de firmar, guardar o un paso
decir = charla();
r = await decir('en el portal no aparece el botón para firmar el paso 4.5.2'); assert.match(r.texto, /¿De qué RMD se trata\?/);
r = await decir('lote 2100886 fab'); assert.match(r.texto, /El analista de Documentación Técnica la revisará/);
assert.equal(ultima().tipo, 'incidencia'); assert.equal(ultima().op_lote, '2100886');
r = await decir('la orden esta detenida porque no aparece el paso de tamizado en la tablet');
if (/¿De qué RMD/.test(r.texto)) r = await decir('no');
assert.match(r.texto, /Registré su solicitud/);
assert.equal(ultima().tipo, 'incidencia'); assert.equal(ultima().prioridad, 'alta'); assert.match(ultima().resumen, /detenid/i);

// A mitad de un pedido escribe otro completo: se atiende el nuevo
decir = charla();
await decir.seguidos('4', '1');
r = await decir('plantilla del material 3000123 envase'); assert.match(r.texto, /Registré su solicitud #\d+[\s\S]*enlace de descarga/);
assert.equal(ultima().cambios[0].accion, 'plantilla'); assert.equal(ultima().material, '3000123');

// Cancelar y repetir
decir = charla(); // las solicitudes son de quien las pidió
assert.match((await decir(`cancelar ${sDecimales.id}`)).texto, /No encuentro la solicitud/);
const dueno = async (texto) => (await llamar({ accion: 'mensaje', contacto: 'web:prueba-0001', nombre: 'Ana', texto })).body;
r = await dueno(`cancelar ${sDecimales.id}`); assert.match(r.texto, new RegExp(`cancelé la solicitud #${sDecimales.id}`));
assert.equal(sDecimales.estado, 'cancelada');
r = await dueno(`cancelar ${sDecimales.id}`); assert.match(r.texto, /ya estaba cancelada/);
sPlantilla.estado = 'ejecutando';
r = await dueno(`cancelar ${sPlantilla.id}`); assert.match(r.texto, /ya se está atendiendo en SAP/);
Object.assign(sPlantilla, { estado: 'ejecutada', resultado: 'Plantilla lista: https://ejemplo/plantilla.html' });
antes = cuantas();
r = await dueno(`repetir ${sPlantilla.id}`); assert.match(r.texto, /la pedí de nuevo como solicitud #\d+/);
assert.equal(cuantas(), antes + 1); assert.equal(ultima().op_lote, 'L2611A'); assert.deepEqual(ultima().cambios, [{ accion: 'plantilla' }]); assert.equal(ultima().estado, 'lista');
r = await dueno('el enlace ya vencio'); assert.match(r.texto, /Indique el número, por ejemplo «repetir 12»/);
r = await dueno('repetir 1'); assert.match(r.texto, /es un cambio o una consulta/);
r = await dueno('cancelar 999'); assert.match(r.texto, /No encuentro la solicitud #999/);

// Límite por hora
decir = charla();
for (let i = 0; i < 60; i++) sol().push({ id: 9000 + i, contacto: decir.contacto, creado: new Date(Date.now() - i * 1000).toISOString(), estado: 'ejecutada', tipo: 'documento', resumen: 'x' });
r = await decir('plantilla del material 3000123 envase'); assert.match(r.texto, /Registró muchas solicitudes en la última hora/);

// Sin clave del chat web: todo lo que el ejecutor sabe atender va directo
decir = charla({});
assert.ok((await decir('hola')).texto);
await decir.seguidos('4', '1', 'L2611D', '1', '4.4.12', '3', '1');
assert.equal(ultima().estado, 'lista'); assert.equal(ultima().op_lote, 'L2611D');
assert.deepEqual(ultima().cambios, [{ accion: 'cambiar_predecesor', numero: '4.4.12', sin_predecesor: true }]);
await decir.seguidos('0', '5', '3', '3000123', '2', '4.9.3', '3', '1');
assert.equal(ultima().estado, 'lista'); assert.equal(ultima().automatica, true); assert.deepEqual(ultima().cambios[0], { accion: 'configurar_decimal', numero: '4.9.3', decimal: 3 });
await decir.seguidos('0', '6', 'necesito ayuda con un paso que no se ve en la tablet', '3');
assert.equal(ultima().estado, 'nueva');

// ============================================================ B. con datos de SAP, uno de cada caso
const conDatos = (filas) => {
  tablas.rmd_dashboard_kv.length = 0; tablas.rmd_dashboard_kv.push(...filas); olvidarDatos();
};
conDatos(kvDePrueba());
const solSinDatos = cuantas();
const tarjetas = (x) => (x.bloques || []).filter((b) => b.tipo === 'tarjeta');

// Estado al instante, sin esperar al ejecutor: todas las etapas del material, sin el master de reacondicionado
decir = charla();
let t0 = Date.now();
r = await decir('estado del material 6000003412');
const msEstado = Date.now() - t0;
assert.equal(cuantas(), solSinDatos, 'el estado al instante no registra solicitud');
assert.match(r.texto, /RMD 2202609020 - PRODUCTO PRUEBA 500MG TAB X 100\nENVASE · Planta ATE\n- Vigente: v3, autorizada el 05\/12\/2026/);
assert.match(r.texto, /RMD 2202609021[\s\S]*- En curso: v3 Ingresada el 18\/12\/2026; Producción la devolvió el 22\/12\/2026 \(MEJEMPLOR\)\. Motivo: Falta el paso de verificación de lote/);
assert.doesNotMatch(r.texto, /REAC - GENERICO/);
assert.match(r.texto, /Datos de SAP al \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}\./);
assert.deepEqual(tarjetas(r).map((b) => [b.titulo, b.etiqueta, b.tono, b.rmd]), [
  ['RMD 2202609020 - PRODUCTO PRUEBA 500MG TAB X 100', 'Vigente v3', 'ok', '2202609020'], ['RMD 2202609021 - PRODUCTO PRUEBA 500MG TAB X 100', 'v3 devuelta', 'alerta', '2202609021']]);
// Plantilla de uno de ellos: se elige entre los RMD que hay, con su versión, o por su etapa
r = await decir('1');
assert.match(r.texto, /Material 6000003412 · 2 RMD: 2 con versión vigente y 1 con una versión en curso\. ¿De cuál es\?\n\nENVASE\n1\. [^\n]*Vigente v3\n[^\n]*2202609020[^\n]*\n\nACONDICIONADO\n2\. [^\n]*v3 devuelta\n[^\n]*2202609021/);
assert.equal(r.bloques.find((b) => b.tipo === 'lista').elegir, true);
r = await decir('envase'); assert.match(r.texto, /Registré su solicitud #\d+ para el RMD 2202609020 - PRODUCTO PRUEBA 500MG TAB X 100/);
assert.equal(ultima().rmd, '2202609020'); assert.equal(ultima().material, '6000003412'); assert.equal(ultima().etapa, 'ENVASE');
assert.equal(ultima().producto, 'PRODUCTO PRUEBA 500MG TAB X 100'); assert.equal(ultima().planta, 'ATE');

// Ficha completa: vigente, versión en curso con su flujo, controles de cambio, órdenes y versiones
decir = charla();
r = await decir('quien tiene el rmd 2202609013');
assert.match(r.texto, /FABRICACION · Planta LIMA · SOLIDOS/);
assert.match(r.texto, /- Vigente: v8, autorizada el 10\/12\/2026/);
assert.match(r.texto, /- En curso: v9 Ingresada el 26\/12\/2026; en aprobación de Producción desde el 28\/12\/2026 \(jefe Juan Carlos Prueba Quispe\)/);
assert.match(r.texto, /- Controles de cambio: vigente: 26-900-CC[^\n]*pendiente: 26-901-CC/);
assert.match(r.texto, /- Próximas órdenes: 2100032380 \(lote 2100886\), inicia el 02\/01\/2027/);
assert.match(r.texto, /- Versiones: v9 Ingresada · v8 Autorizada · v7 Suspendida/);
assert.equal(tarjetas(r)[0].etiqueta, 'v9 en aprobación');
// …y sigue con ese RMD sin repetirlo
r = await decir('3'); assert.match(r.texto, /número del paso/);
r = await decir.seguidos('4.4.20', '1');
assert.match(r.texto, /RMD 2202609013 - PRODUCTO PRUEBA 500MG TAB GRANEL, FABRICACION \(vigente v8\)\n- Paso 4\.4\.20: que lo registre Producción/);
r = await decir('1'); assert.match(r.texto, /para el RMD 2202609013/);
assert.equal(ultima().rmd, '2202609013'); assert.equal(ultima().material, '3000123'); assert.equal(ultima().etapa, 'FABRICACION'); assert.equal(ultima().op_lote, null);

// Lote: la orden y su RMD salen de los datos; la etapa ya no se pregunta. Con una versión en curso no se manda la plantilla sin preguntar.
decir = charla();
antes = cuantas();
r = await decir('plantilla del lote 2100886');
assert.match(r.texto, /Ubiqué la orden 2100032380, lote 2100886 de 3000123 - PRODUCTO PRUEBA 500MG TAB GRANEL \(inicia el 02\/01\/2027\)\./);
assert.match(r.texto, /tiene la v9 en curso[\s\S]*Documentación Técnica no envía la plantilla[\s\S]*1\. Pedir igual la plantilla de la vigente v8\n2\. Consultarlo con el analista/);
assert.equal(cuantas(), antes);
r = await decir('1'); assert.match(r.texto, /Registré su solicitud #\d+ para el RMD 2202609013/);
assert.equal(ultima().op_lote, '2100886'); assert.equal(ultima().etapa, 'FABRICACION'); assert.equal(ultima().rmd, null); // con el lote, el ejecutor confirma el RMD en «Ver OP»
r = await decir('pdf del mismo'); assert.match(r.texto, /para el RMD 2202609013/); // el PDF es de la vigente: va directo
assert.equal(ultima().op_lote, '2100886'); assert.equal(ultima().cambios[0].accion, 'pdf_master');
r = await decir.seguidos('plantilla del lote 2100886', '2'); assert.match(r.texto, /analista de Documentación Técnica/); // consultarlo
assert.equal(ultima().estado, 'nueva'); assert.equal(ultima().op_lote, '2100886');
// Un lote con orden de otra etapa: se respeta la etapa dicha y el ejecutor lo ubica en SAP
r = await charla()('plantilla del lote 2100886 envase'); assert.doesNotMatch(r.texto, /Ubiqué la orden/);
assert.equal(ultima().etapa, 'ENVASE'); assert.equal(ultima().op_lote, '2100886');

// Material en una etapa que no tiene: se dice cuáles tiene
decir = charla();
r = await decir('pdf del material 6000003412 fabricacion');
assert.match(r.texto, /El material 6000003412 \(PRODUCTO PRUEBA 500MG TAB X 100\) no tiene RMD de FABRICACION; tiene de: ENVASE, ACONDICIONADO\./);
assert.match(r.texto, /1\. [\s\S]*2202609020[\s\S]*2\. [\s\S]*2202609021[\s\S]*3\. Pedir los 2 PDF/);
r = await decir('acondicionado'); assert.match(r.texto, /para el RMD 2202609021/);

// Dos masters del mismo material y etapa: se elige
decir = charla();
r = await decir('habilitar el 4.4.3 para produccion, material 6000009999 fab');
assert.match(r.texto, /Material 6000009999 · 2 RMD, todos con versión vigente\. ¿De cuál es\?\n\nFABRICACION\n1\. JARABE PRUEBA 120ML LINEA 1 · Vigente v4\n   RMD 2202609030[^\n]*\n2\. JARABE PRUEBA 120ML LINEA 2 · Vigente v2/);
assert.doesNotMatch(r.texto, /Pedir las/);
r = await decir('2'); assert.match(r.texto, /RMD 2202609031 - JARABE PRUEBA 120ML LINEA 2, FABRICACION \(vigente v2\)\n- Paso 4\.4\.3: que lo registre Producción/);
r = await decir('1'); assert.equal(ultima().rmd, '2202609031'); assert.equal(ultima().material, '6000009999');

// Por el nombre del producto: uno solo abre su ficha; varios, la lista por etapa
decir = charla();
r = await decir('jarabe prueba linea 2');
assert.match(r.texto, /RMD 2202609031 - JARABE PRUEBA 120ML LINEA 2\nFABRICACION · Planta LIMA\n- Vigente: v2, autorizada el 02\/12\/2026/);
r = await decir('jarabe prueba');
assert.match(r.texto, /JARABE PRUEBA · 2 RMD, todos con versión vigente\.[\s\S]*1\. JARABE PRUEBA 120ML LINEA 1[\s\S]*3\. Pedir las 2 plantillas/);
r = await decir('1'); assert.match(r.texto, /RMD 2202609030 - JARABE PRUEBA 120ML LINEA 1/);
r = await decir('1'); assert.match(r.texto, /para el RMD 2202609030/); assert.equal(ultima().cambios[0].accion, 'plantilla');

// Solo Autorizados, Ingresados y Suspendidos: ni cancelados, ni inactivos, ni solicitudes
decir = charla();
r = await decir('crema demo');
assert.match(r.texto, /2202609043/); assert.match(r.texto, /2202609040[\s\S]*/);
assert.doesNotMatch(r.texto, /2202609042|2202609041|1202605999|1202605998|Cancelad|Inactiv|Solicitud/);
r = await decir('2202609042'); assert.doesNotMatch(r.texto, /CREMA DEMO 20G GRANEL[\s\S]*v1/);
assert.doesNotMatch(r.texto, /undefined|null|NaN/);

// Código de RMD repetido en SAP en dos masters: se toma el que no está cancelado
r = await charla()('estado del 2202609647');
assert.match(r.texto, /MUCOPRUEBA JBE 120ML\nACONDICIONADO[^\n]*\n- Vigente: [^\n]*(no tiene|ninguna)[^\n]*\n- En curso: v2 Ingresada/i);
assert.doesNotMatch(r.texto, /BUCOPRUEBA/);

// ¿Por qué está suspendido? Lo dicen sus Observaciones
r = await charla()('¿por qué está suspendido el 2202609040?'); assert.match(r.texto, /26-902-CC/);

// Números sueltos: los datos dicen si es un lote, un material o un RMD
decir = charla();
r = await decir('2100886'); assert.match(r.texto, /Lote 2100886: orden 2100032380, inicia el 02\/01\/2027\.[\s\S]*RMD 2202609013/);
r = await decir('6000009999'); assert.match(r.texto, /2202609030[\s\S]*2202609031/);
r = await decir('8888888'); assert.match(r.texto, /¿Qué es el 8888888\?\n1\. Un lote o un número de orden\n2\. Un código de material\n3\. El código del RMD/);
r = await decir('1'); assert.match(r.texto, /¿Qué necesita del lote 8888888\?/);

// Una consulta con el RMD ubicado: va con el producto, para que el analista no tenga que buscarlo
decir = charla();
r = await decir('el rango del paso 4.4.10 está mal en gel demo envase, dice 20 a 30 y debe decir 25 a 35');
assert.match(r.texto, /se proponen en la plantilla[\s\S]*GEL DEMO 30G TUB[\s\S]*1\. Pedir la plantilla para proponer el cambio\n2\. Enviárselo al analista/);
r = await decir('2');
assert.match(r.texto, /Registré su solicitud #\d+[\s\S]*analista/);
assert.equal(ultima().estado, 'nueva'); assert.match(`${ultima().resumen} ${ultima().producto}`, /GEL DEMO 30G TUB/);

// Datos viejos: se avisa y se puede confirmar en SAP
conDatos(kvDePrueba({ generado: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString() }));
decir = charla();
r = await decir('estado del rmd 2202609020'); assert.match(r.texto, /tienen más de tres días, conviene consultarlo en SAP/);
const nSap = (/(\d)\. Confirmarlo en SAP ahora/.exec(r.texto) || [])[1];
r = await decir(nSap); assert.match(r.texto, /consulto en SAP/); assert.equal(ultima().tipo, 'estado'); assert.equal(ultima().rmd, '2202609020');
conDatos(kvDePrueba());

// Rapidez: con los datos en memoria, una respuesta no vuelve a bajar los datos de SAP
decir = charla(); await decir('estado del material 6000003412');
consultas.length = 0; t0 = Date.now();
for (let i = 0; i < 20; i++) await decir('estado del material 6000003412');
const msPorMensaje = (Date.now() - t0) / 20;
assert.ok(!consultas.some((q) => /rmd_dashboard_kv\?select=value/.test(q)), 'no vuelve a bajar los datos');
assert.ok(msPorMensaje < 60, `respuesta en ${msPorMensaje} ms`);

// ============================================================ C. con el maestro de demostración (93 RMD)
conDatos(kvDeDemostracion());
const grupoDe = (x) => (x.bloques || []).find((b) => b.tipo === 'lista');
const titulos = (x) => (grupoDe(x) ? grupoDe(x).grupos.flatMap((g) => g.items.map((i) => i.titulo)) : []);

// Una lista de plantillas pegada, como llega por correo: qué se prepara, qué está en actualización y una sola confirmación
decir = charla();
r = await decir('Buenas tardes, por favor su apoyo con las plantillas de:\nParacetamol 500 x 100 acondicionado\nibuprofeno 400 fabricacion\nibuprofeno 400 mg tab rec');
assert.match(r.texto, /encontré 6 RMD en SAP\.[\s\S]*Se preparan \(5\)[\s\S]*En actualización \(1\): Documentación Técnica no envía su plantilla/);
assert.match(r.texto, /1\. Pedir las 5 plantillas\n2\. Pedir también la que está en actualización\n3\. Pedir las 5 y pasar lo demás al analista\n0\. Cancelar/);
r = await decir('quitar envase'); assert.match(r.texto, /Se preparan \(4\)/); assert.doesNotMatch(r.texto, /BLISTER X 10/);
r = await decir('agregar ambroxol jarabe fabricacion'); assert.match(r.texto, /Se preparan \(5\)[\s\S]*AMBROXOL 30 MG\/5 ML JBE GRANEL/);
antes = cuantas();
r = await decir('3'); assert.match(r.texto, /Registré las solicitudes #\d+ a #\d+ \(5 plantillas\)[\s\S]*Lo demás lo pasé al analista/);
assert.equal(cuantas(), antes + 6); assert.equal(r.grupo.ids.length, 5);
assert.ok(sol().slice(antes, antes + 5).every((s) => s.estado === 'lista' && s.rmd && s.cambios[0].accion === 'plantilla'));
assert.equal(ultima().tipo, 'consulta'); assert.match(ultima().detalle, /IBUPROFENO 400 MG TAB REC GRANEL[^\n]*v3 Ingresada en curso/);

// Tabla pegada «etapa: material», y un producto en todas sus presentaciones
r = await charla()('Plantillas:\nFAB: 5990000001\nENV: 5990000002\nACO: 6990000001');
assert.match(r.texto, /encontré 3 RMD en SAP[\s\S]*Se preparan \(3\)[\s\S]*PARACETAMOL 500 MG TAB GRANEL[\s\S]*BLISTER X 10[\s\S]*X 100/);
r = await charla()('plantillas de amoxicilina 500mg cap en todas sus presentaciones en aco y env');
assert.match(r.texto, /encontré 3 RMD en SAP/); assert.doesNotMatch(r.texto, /GRANEL/);
r = await charla()('plantillas del material 6990000001 y del 6990999999'); assert.match(r.texto, /No los encontré en SAP \(1\)[\s\S]*6990999999/);

// Un producto con varias presentaciones: se acota escribiendo o se piden todas
decir = charla();
r = await decir('plantilla de paracetamol'); assert.match(r.texto, /PARACETAMOL · 10 RMD[\s\S]*¿De cuál es\?/);
r = await decir('acondicionado'); assert.equal(titulos(r).length, 5);
r = await decir('500'); assert.deepEqual(titulos(r), ['PARACETAMOL 500 MG TAB X 10', 'PARACETAMOL 500 MG TAB X 100', 'PARACETAMOL 500 MG TAB X 20']);
assert.match(r.texto, /4\. Pedir las 3 plantillas\n0\. Ninguno, volver al menú/);
r = await decir('planta ate'); assert.match(r.texto, /no tiene RMD en la planta ATE/i);
r = await decir('x 100'); assert.match(r.texto, /Registré su solicitud #\d+ para el RMD 2299000003 - PARACETAMOL 500 MG TAB X 100/);
r = await decir.seguidos('plantilla de paracetamol 500 aco', '4'); assert.match(r.texto, /Se preparan \(3\)[\s\S]*1\. Pedir las 3 plantillas/);
r = await charla()('plantilla de paracetamol 500 envase planta ate'); assert.match(r.texto, /No tiene RMD en la planta ATE; tiene:\nPARACETAMOL 500 · 1 RMD, con versión vigente\. ¿Es este\?/);
r = await charla()('pdf de ibuprofeno 400 acondicionado'); assert.match(r.texto, /3\. Pedir los 2 PDF/);

// El producto por su nombre, escrito de cualquier forma: abreviaturas, cifras pegadas y errores
for (const [dicho, rmd] of [['dexametasona inyectable inspeccion', /DEXAMETASONA 4mg\/2mL INY AMP2mL\nINSPECCION/], ['tobramicina solucion oftalmica envase', /TOBRAMICINA 0\.3% SOF FCO5mL\nENVASE/],
  ['ibuprofeno susp env', /IBUPROFENO 100 MG\/5 ML SUS FCO 60 ML\nENVASE/], ['anbroxol jarave fabricacion', /AMBROXOL 30 MG\/5 ML JBE GRANEL\nFABRICACION/], ['oxido de zinc unguento env', /OXIDO DE ZINC 25% UNG TUB50g\nENVASE/],
  ['clorfenamina 10mg inyectable acondicionado', /CLORFENAMINA 10mg\/mL INY AMP1mL CJAx100\nACONDICIONADO/]]) {
  r = await charla()(dicho); assert.match(r.texto, rmd, dicho);
}

// Lo que tiene un producto, y seguir preguntando sin repetirlo
decir = charla();
r = await decir('ambroxol'); assert.match(r.texto, /AMBROXOL · 3 RMD: 2 con versión vigente y 1 con una versión en curso\.\n\nFABRICACION\n1\. [\s\S]*ENVASE\n2\. [\s\S]*ACONDICIONADO\n3\. /);
assert.deepEqual([grupoDe(r).filtro.texto, grupoDe(r).total], ['ambroxol', 3]); // «Ver en el explorador» y «Descargar en Excel»
r = await decir('1'); assert.match(r.texto, /RMD 2299000084 - AMBROXOL 30 MG\/5 ML JBE GRANEL\nFABRICACION/);
r = await decir('y el de envase?'); assert.match(r.texto, /AMBROXOL 30 MG\/5 ML JBE FCO 120 ML\nENVASE/);
r = await decir.seguidos('ambroxol', 'solo acondicionado'); assert.match(r.texto, /AMBROXOL 30 MG\/5 ML JBE X 120 ML/); assert.doesNotMatch(r.texto, /GRANEL/);
r = await decir.seguidos('ambroxol', 'y los suspendidos'); assert.match(r.texto, /No hay RMD Suspendidos/);

// Listados con filtros, como los del portal
const listado = async (texto) => { const x = await charla()(texto); return { ...x, n: Number((/(\d+) (?:RMD|órdenes)/.exec(x.texto) || /próximas: (\d+)/.exec(x.texto) || [])[1]), filtro: (grupoDe(x) || {}).filtro || {} }; };
r = await listado('qué falta autorizar'); assert.equal(r.filtro.situacion, 'autorizar'); const nAutorizar = r.n; assert.ok(nAutorizar > 3);
r = await listado('qué falta autorizar en lima'); assert.equal(r.filtro.planta, 'LIMA'); assert.ok(r.n < nAutorizar); assert.match(r.texto, /jefe [A-Z][\s\S]*gerente [A-Z]/);
r = await listado('por autorizar de fabricacion en ate'); assert.deepEqual([r.filtro.planta, r.filtro.etapas, r.n], ['ATE', ['FABRICACION'], 2]);
r = await listado('devueltos'); assert.match(r.texto, /1 RMD devuelto[^\n]*[\s\S]*2299000017/); // uno solo: su ficha
 assert.match(r.texto, /El rango|Falta el paso|Agregar el control/);
r = await listado('suspendidos'); assert.equal(r.filtro.situacion, 'suspendidos'); assert.equal(r.n, 3); assert.match(r.texto, /26-929-CC/);
r = await listado('en aprobación de producción'); assert.equal(r.filtro.situacion, 'aprobacion');
r = await listado('qué tiene pendiente Ana Lucia Muestra'); assert.deepEqual(r.filtro.revisor, ['Ana Lucia Muestra Rios']);
r = await listado('autorizados este mes'); assert.equal(r.filtro.situacion, 'vigentes'); assert.match(r.filtro.desde, /^\d{4}-\d{2}-01$/);
r = await listado('próximas órdenes'); assert.equal(r.filtro.situacion, 'ordenes'); assert.match(r.texto, /Órdenes próximas: 18, \d+ sin un RMD vigente/);
r = await listado('ordenes'); assert.equal(r.filtro.situacion, 'ordenes');
r = await listado('26-900-CC'); assert.equal(r.filtro.cc, '26-900-CC'); assert.match(r.texto, /Aplicado en la vigente|Pendiente/);

// En Excel: el mismo listado, con el botón de descarga
for (const [dicho, situacion] of [['suspendidos en excel', 'suspendidos'], ['descargar en excel lo que falta autorizar', 'autorizar'], ['ordenes en excel', 'ordenes'], ['todos los rmd en excel', ''], ['reporte de ingresados en excel', 'curso']]) {
  r = await listado(dicho); assert.deepEqual([grupoDe(r)?.excel, r.filtro?.situacion || ''], [true, situacion], dicho);
}
r = await listado('excel de ambroxol'); assert.deepEqual([grupoDe(r)?.excel, r.filtro?.texto], [true, 'ambroxol']);

// Por qué está suspendido o devuelto: lo dicen sus Observaciones y el flujo
r = await charla()('¿por qué está suspendida la amoxicilina en suspension?'); assert.match(r.texto, /auditor/i);
r = await charla()('¿por qué devolvieron el ibuprofeno suspension?'); assert.match(r.texto, /2299000017[\s\S]*(rango|Falta|Agregar)/);
r = await charla()('¿cuándo sale el paracetamol jarabe x 120?'); assert.match(r.texto, /Órdenes próximas de PARACETAMOL JARABE X 120: 2[\s\S]*Orden 2199000002 · lote 2910002/);
r = await charla()('cuando se fabrica el omeprazol'); assert.match(r.texto, /No hay órdenes próximas de OMEPRAZOL en SAP hasta el \d{2}\/\d{2}\/\d{4}\.\nOMEPRAZOL · 3 RMD/);

// Varios cambios en un solo mensaje para el mismo RMD
decir = charla();
r = await decir('habilitar para produccion el 4.4.11 y 4.4.12 del lote 2910002, acondicionado, y 2 decimales en el 4.4.13.1');
assert.match(r.texto, /Entendí 2 cambios para el mismo RMD\.[\s\S]*RMD 2299000010 - PARACETAMOL 120 MG\/5 ML JBE X 120 ML, lote 2910002, ACONDICIONADO\n- Pasos 4\.4\.11 y 4\.4\.12: que los registre Producción[^\n]*\n- Paso 4\.4\.13\.1: 2 decimales/);
r = await decir('también 3 decimales en el 4.4.15'); assert.match(r.texto, /Agregado\.[\s\S]*- Paso 4\.4\.15: 3 decimales/);
r = await decir('también que el 4.4.20 dependa del 4.4.18'); assert.match(r.texto, /- Paso 4\.4\.20: que se pueda registrar desde el paso 4\.4\.18/);
r = await decir('el 4.4.15 con 1 decimal'); assert.match(r.texto, /- Paso 4\.4\.15: 1 decimal/); assert.doesNotMatch(r.texto, /4\.4\.15: 3 decimales/);
r = await decir('1'); assert.match(r.texto, /Registré su solicitud #\d+ para el RMD 2299000010/);
assert.equal(cambiosDe(ultima()), JSON.stringify(['quitar_cc 4.4.11', 'quitar_cc 4.4.12', 'configurar_decimal 4.4.13.1 2', 'cambiar_predecesor 4.4.20 4.4.18', 'configurar_decimal 4.4.15 1']));
r = await charla()('en el lote 2910002 acondicionado el 4.4.11 para produccion y 2 decimales en el 4.4.13.1');
assert.match(r.texto, /- Paso 4\.4\.11: que lo registre Producción[^\n]*\n- Paso 4\.4\.13\.1: 2 decimales/);

// El producto nombrado dentro de un cambio, en una consulta o en una falla
decir = charla();
r = await decir('que el 4.4.20 dependa del 4.4.15 en ambroxol jarabe acondicionado');
assert.match(r.texto, /RMD 2299000086 - AMBROXOL 30 MG\/5 ML JBE X 120 ML, ACONDICIONADO[^\n]*\n- Paso 4\.4\.20: que se pueda registrar desde el paso 4\.4\.15/);
r = await charla()('poner 2 decimales al espesor de ibuprofeno 400 recubrimiento');
assert.match(r.texto, /IBUPROFENO 400 MG TAB REC GRANEL, RECUBRIMIENTO[^\n]*\n- Dato «espesor»: 2 decimales/);
decir = charla();
r = await decir('necesito que me habiliten el paso 4.4.7 y el 4.4.8 a produccion porque calidad no viene, ambroxol jarabe acondicionado');
assert.match(r.texto, /- Pasos 4\.4\.7 y 4\.4\.8: que los registre Producción/);
decir = charla();
r = await decir('el rango del paso 4.4.10 está mal en oxido de zinc unguento envase, dice 20 a 30 y debe decir 25 a 35');
r = await decir('2');
assert.match(r.texto, /Registré su solicitud #\d+/); assert.equal(ultima().estado, 'nueva'); assert.match(`${ultima().resumen} ${ultima().producto}`, /OXIDO DE ZINC/);

// Cambia de pedido a mitad de camino: se atiende el nuevo
decir = charla();
await decir('plantilla del lote 2910002 envase');
r = await decir('quien tiene el rmd 2299000017'); assert.match(r.texto, /RMD 2299000017 - IBUPROFENO 100 MG\/5 ML SUS FCO 60 ML/);

// Un RMD que solo tiene versiones suspendidas no da plantilla: se dice y se ofrece otra salida
r = await charla()('plantilla del rmd 2299000025'); assert.match(r.texto, /suspendid/i); assert.match(r.texto, /1\. /);

// ============================================================ D. API
const pedir = async (accion, resto = {}, headers) => (await llamar({ accion, ...resto }, headers)).body;

// Resumen y explorador: las cuentas cuadran entre sí y con los filtros
const res = await pedir('resumen');
assert.deepEqual([res.total, res.vigentes, res.curso, res.suspendidos, res.ordenes], [93, 86, 20, 3, 18]);
const todo = await pedir('explorar', { limite: 60 });
assert.equal(todo.total, 93); assert.equal(todo.mas, 33); assert.equal(todo.situaciones.vigentes, res.vigentes);
assert.equal(Object.values(todo.etapas).reduce((a, b) => a + b, 0), 93); assert.equal(todo.plantas.ATE + todo.plantas.LIMA, 93);
const pag2 = await pedir('explorar', { limite: 60, offset: 60 });
const linajes = [todo, pag2].flatMap((p) => p.grupos.flatMap((g) => g.items.map((i) => i.linaje)));
assert.equal(new Set(linajes).size, 93, 'sin repetidos entre páginas'); assert.equal(pag2.mas, 0);
const para = await pedir('explorar', { texto: 'parac' }); // mientras se escribe
assert.equal(para.total, 10); assert.ok(para.grupos.every((g) => g.items.every((i) => /^PARACETAMOL/.test(i.titulo))));
const enAte = await pedir('explorar', { situacion: 'autorizar', planta: 'ATE', etapas: ['FABRICACION'] });
assert.equal(enAte.total, 2); assert.ok(enAte.grupos.every((g) => g.items.every((i) => i.planta === 'ATE' && i.etapa === 'FABRICACION' && /desde el/.test(i.detalle))));
assert.equal((await pedir('explorar', { situacion: 'inventada', planta: 'MARTE', etapas: ['X'], offset: -5, limite: 1e9 })).total, 93); // filtros que no existen: como si no vinieran
assert.match(JSON.stringify((await pedir('explorar', { texto: '26-929-CC' })).grupos), /2299000057/);
assert.equal((await pedir('explorar', { situacion: 'ordenes' })).total, 18);

// Ficha: por linaje o por código; con su flujo, sus versiones y las demás etapas del producto
const fi = await pedir('ficha', { rmd: '2299000017' });
assert.match(JSON.stringify(fi), /IBUPROFENO 100 MG\/5 ML SUS FCO 60 ML/); assert.match(JSON.stringify(fi), /devuelta/);
assert.doesNotMatch(JSON.stringify(fi), /undefined|NaN|Invalid/);
assert.deepEqual(await pedir('ficha', { linaje: todo.grupos[0].items[0].linaje }).then((f) => f.rmd), todo.grupos[0].items[0].rmd);
assert.equal((await llamar({ accion: 'ficha', rmd: '1111111111' })).status, 404);

// Sugerencias mientras se escribe: productos y códigos, nada si es un pedido
assert.ok((await pedir('sugerir', { texto: 'ambro' })).sugerencias.length > 0);
assert.deepEqual((await pedir('sugerir', { texto: 'habilitar el 4.4.11' })).sugerencias, []);

// Excel: las mismas filas que el explorador, con sus columnas
const xl = await pedir('exportar', { filtro: { situacion: 'suspendidos' } });
assert.equal(xl.filas.length, 3); assert.equal(xl.columnas.length, xl.filas[0].length); assert.equal(xl.columnas[0].t, 'RMD');
assert.ok(xl.columnas.some((c) => c.f)); assert.match(JSON.stringify(xl.filas), /26-929-CC/);
assert.equal((await pedir('exportar', { filtro: {} })).filas.length, 93);
assert.equal((await pedir('exportar', { filtro: { texto: 'ambroxol' } })).filas.length, 3);
assert.deepEqual((await pedir('exportar', { filtro: { rmds: ['2299000084', '2299000001'] } })).filas.map((f) => f[0]), ['2299000084', '2299000001']);
assert.equal((await pedir('exportar', { filtro: { situacion: 'ordenes' } })).columnas[0].t, 'Inicio');
const mes = await listado('autorizados este mes'); // el Excel de un listado del chat trae lo mismo que el listado
assert.equal((await pedir('exportar', { filtro: mes.filtro })).filas.length, grupoDe(mes).total);

// Seguimiento: cada solicitud lista para mostrarse, sin el detalle técnico del ejecutor
decir = charla();
await decir('plantilla del rmd 2299000003'); const sA = ultima();
await decir('estado del material 6990999999 envase'); const sB = ultima();
await decir('habilitar para produccion el 4.4.11 del rmd 2299000003'); await decir('1'); const sC = ultima();
Object.assign(sA, { estado: 'ejecutando', resultado: 'Ubiqué el RMD 2299000003 (PARACETAMOL 500 MG TAB X 100) (v4 Autorizado, LIMA). Estoy preparando la plantilla.', ejecucion_inicio: new Date(Date.now() - 30000).toISOString() });
Object.assign(sB, { estado: 'ejecutada', resultado: 'El RMD 2299000099 está en la versión 8 (Autorizado).', ejecucion_inicio: new Date(Date.now() - 90000).toISOString(), ejecutado_en: new Date().toISOString() });
Object.assign(sC, { estado: 'revisar', resultado: 'RMD 2299000003 v4 Autorizado (X), lote confirmado en Ver OP.\nNo se pudo aplicar solo:\n ✗ 1. paso: no hay un paso 4.4.11 en este RMD [error]' });
const mis = (await pedir('mis_solicitudes', { contacto: decir.contacto })).solicitudes, de = (s) => mis.find((m) => m.id === s.id);
assert.deepEqual([de(sA).titulo, de(sA).rmd, de(sA).producto, de(sA).etapa], ['Plantilla para Producción', '2299000003', 'PARACETAMOL 500 MG TAB X 100', 'ACONDICIONADO']);
assert.match(de(sA).avance, /PARACETAMOL 500 MG TAB X 100/); assert.equal(de(sA).aviso, '');
assert.match(de(sB).aviso, /versión 8/); assert.equal(de(sB).avance, ''); assert.ok(de(sB).inicio && de(sB).fin);
assert.match(de(sC).aviso, /no se pudo completar sola: no hay un paso 4\.4\.11 en este RMD\. La revisará/);
assert.doesNotMatch(JSON.stringify(mis), /confirmado en Ver OP|✗|\[error\]/);
assert.deepEqual((await pedir('mis_solicitudes', { contacto: 'web:otra-persona-01' })).solicitudes, []);
assert.equal((await llamar({ accion: 'mis_solicitudes', contacto: 'x' })).status, 400);

// Pedido por el nombre del dato: va directo a SAP; si hay varios pasos con ese nombre, se elige y sigue solo
decir = charla();
r = await decir('peso promedio con 1 decimal, rmd 2299000003'); assert.match(r.texto, /Dato «peso promedio»: 1 decimal/);
await decir('1'); const sN = ultima();
assert.equal(sN.estado, 'lista'); assert.deepEqual(sN.cambios, [{ accion: 'configurar_decimal', nombre: 'peso promedio', decimal: 1 }]);
const faltaDato = (s, error, opciones = [], campo = 'numero') => Object.assign(s, {
  estado: 'corregir', cambios: s.cambios.map((c, i) => (i ? c : { ...c, error, campo, opciones })), resultado: `RMD 2299000003 v4.\nNo se pudo aplicar solo:\n ✗ 1. paso: ${error} [error]` });
faltaDato(sN, 'hay 2 pasos con «peso promedio»', [{ num: '4.4.9.1', texto: 'PESO PROMEDIO INICIAL' }, { num: '4.4.12', texto: 'PESO PROMEDIO FINAL' }]);
const vista = (await pedir('mis_solicitudes', { contacto: decir.contacto })).solicitudes[0];
assert.match(vista.aviso, /necesita que confirme un dato: hay 2 pasos con «peso promedio»\.\n4\.4\.9\.1 PESO PROMEDIO INICIAL\n4\.4\.12 PESO/); assert.deepEqual(vista.opciones, ['4.4.9.1', '4.4.12']);
assert.doesNotMatch(vista.aviso, /analista/);
r = await decir('mis solicitudes'); assert.match(r.texto, new RegExp(`falta un dato suyo[\\s\\S]*«corregir ${sN.id}»`));
r = await decir(`corregir ${sN.id}`); assert.match(r.texto, /Hay 2 pasos con «peso promedio»\. ¿Cuál es el paso que va con 1 decimal\?[^\n]*\n1\. 4\.4\.9\.1/);
r = await decir('2'); assert.match(r.texto, /Corregido\.[\s\S]*- Paso 4\.4\.12: 1 decimal/);
await decir('1'); assert.equal(sN.estado, 'cancelada'); assert.match(sN.resultado, new RegExp(`sigue como #${ultima().id}`));
assert.equal(ultima().estado, 'lista'); assert.deepEqual(ultima().cambios, [{ accion: 'configurar_decimal', numero: '4.4.12', decimal: 1 }]);
// Basta con escribir el número; los demás cambios del pedido se conservan
decir = charla();
await decir('habilitar para produccion el 4.4.99 y 2 decimales en el 4.4.13.1 del rmd 2299000003'); await decir('1'); const sP = ultima();
faltaDato(sP, 'no hay un paso 4.4.99 en este RMD');
r = await decir('4.4.11'); assert.match(r.texto, /- Paso 4\.4\.11: que lo registre Producción[^\n]*\n- Paso 4\.4\.13\.1: 2 decimales/);
r = await decir('1'); assert.equal(ultima().estado, 'lista'); assert.equal(ultima().cambios.length, 2); assert.ok(!JSON.stringify(ultima().cambios).includes('error'));
r = await decir(`corregir ${sP.id}`); assert.match(r.texto, /no necesita correcciones/);
// El predecesor que no existe
await decir('que el 4.4.20 se registre desde el 4.4.15, rmd 2299000003'); await decir('1'); const sQ = ultima();
faltaDato(sQ, 'no hay un paso 4.4.15 que pueda quedar como predecesor', [], 'predecesor_numero');
r = await decir(`corregir ${sQ.id}: 4.4.14`); assert.match(r.texto, /Paso 4\.4\.20: que se pueda registrar desde el paso 4\.4\.14/);
// No cuadró el lote o la etapa
decir = charla();
await decir('plantilla del lote L9999Z, envase'); const sL = ultima();
Object.assign(sL, { estado: 'corregir', resultado: 'Lote L9999Z: no se encontró en ENVASE.' });
r = await decir(`corregir ${sL.id} etapa fabricacion`); assert.equal(ultima().etapa, 'FABRICACION'); assert.equal(ultima().op_lote, 'L9999Z'); assert.equal(sL.estado, 'cancelada');
const sL2 = ultima(); Object.assign(sL2, { estado: 'corregir', resultado: 'Lote L9999Z: no se encontró.' });
r = await decir(`corregir ${sL2.id}`); assert.match(r.texto, /No lo pude ubicar en SAP: Lote L9999Z: no se encontró\.[\s\S]*¿Cómo ubico el RMD\?/);
r = await decir('lote L8888Z envase'); assert.equal(ultima().op_lote, 'L8888Z'); assert.equal(sL2.estado, 'cancelada');
assert.match(await decir(`cancelar ${ultima().id}`).then((y) => y.texto), /cancelé/);

// Cada dato con sus decimales, también por su nombre
for (const [pide, dice] of [
  ['dureza con 1 decimal y espesor con 2 decimales', /Dato «dureza»: 1 decimal\n- Dato «espesor»: 2 decimales/],
  ['2 decimales en el espesor y 3 en la dureza', /Dato «espesor»: 2 decimales\n- Dato «dureza»: 3 decimales/],
  ['peso promedio, dureza y espesor con 2 decimales', /Datos «peso promedio», «dureza» y «espesor»: 2 decimales/],
  ['2 decimales en el 4.4.13.1 y 1 decimal en el espesor', /Paso 4\.4\.13\.1: 2 decimales\n- Dato «espesor»: 1 decimal/],
]) { r = await charla()(`${pide}, rmd 2299000003`); assert.match(r.texto, dice); }
for (const pide of ['retirar el equipo balanza del rmd 2299000003 porque ya no se usa', 'quitar el paso 4.4.20 del rmd 2299000003 porque se repite', 'agregar un paso al rmd 2299000003']) {
  r = await charla()(pide); assert.match(r.texto, /1\. Pedir la plantilla para proponer el cambio|en un solo mensaje/);
}

// «No se activa el paso»: se revisa en SAP y el arreglo se pide sin repetir el RMD
decir = charla();
r = await decir('no se activa el paso 4.4.18 del rmd 2299000003'); assert.match(r.texto, /Reviso en SAP cómo está configurado/);
assert.equal(ultima().estado, 'lista'); assert.equal(ultima().tipo, 'estado'); assert.deepEqual(ultima().cambios, [{ accion: 'revisar_paso', numero: '4.4.18' }]);
r = await decir('habilitar el 4.4.18 para Producción'); assert.match(r.texto, /Resumen:\nRMD 2299000003[\s\S]*Paso 4\.4\.18: que lo registre Producción/);
decir = charla();
r = await decir('no me deja registrar en el lote 2910002 acondicionado'); assert.match(r.texto, /número del paso/);
r = await decir('4.4.11'); assert.equal(ultima().cambios[0].accion, 'revisar_paso'); assert.equal(ultima().op_lote, '2910002');
assert.equal((await pedir('mis_solicitudes', { contacto: decir.contacto })).solicitudes[0].titulo, 'Revisión del paso');

// Un cambio de contenido: se responde por dónde va y se prepara la plantilla de ese RMD
r = await charla()('hay que agregar un paso de limpieza al final del rmd 2299000003, por favor'); assert.match(r.texto, /entran en una versión nueva/);
decir = charla(); await decir('hay que cambiar el texto del paso 4.4.7 del rmd 2299000003 porque está mal escrito');
await decir('1'); assert.equal(ultima().cambios[0].accion, 'plantilla'); assert.equal(ultima().rmd, '2299000003');

// Bandeja del analista: solo con su clave
const analista = { 'x-clave-analista': 'analista' };
for (const accion of ['bandeja', 'diagnostico', 'actualizar', 'notificar']) assert.equal((await llamar({ accion, id: 1 }, {})).status, 401, accion);
const bd = await pedir('bandeja', {}, analista); assert.ok(bd.solicitudes.length > 20 && bd.solicitudes[0].id && 'contacto' in bd.solicitudes[0]);
const dg = await pedir('diagnostico', {}, analista);
assert.equal(dg.motor, 'guiado'); assert.equal(dg.ejecutor.repo, 'carlosj31z/RMD-MEJORAS'); assert.equal(dg.ejecutor.aviso, true);
assert.ok(dg.datos.versiones > 93 && dg.datos.ordenes === 18 && dg.datos.horas < 2);
assert.ok(dg.semana.porEstado.lista > 0 && dg.cola.lista > 0); assert.ok(dg.ultima && dg.ultima.segundosEnSap >= 0);
const act = await llamar({ accion: 'actualizar', id: sC.id, estado: 'lista', respuesta: 'Listo, revisado.' }, analista);
assert.equal(act.body.solicitud.estado, 'lista'); assert.ok(act.body.solicitud.aprobado_en); assert.equal(act.body.solicitud.respuesta_analista, 'Listo, revisado.');
assert.equal((await llamar({ accion: 'actualizar', id: sC.id, estado: 'inventado' }, analista)).status, 400);

// Datos con apellido: se guarda el nombre completo
const dato = charla(); await dato('1 decimal en peso promedio del rmd 2299000007'); await dato('1');
assert.match(JSON.stringify(ultima().cambios) + ultima().detalle, /peso promedio/i);

// El lote existe, pero su orden es de otra etapa: lo dice y busca en SAP la que se pidió
const otraEtapa = await charla()('plantilla del lote 2910002 envase');
assert.match(otraEtapa.texto, /El lote 2910002 es de PARACETAMOL.* y su orden es de ACONDICIONADO/s); assert.match(otraEtapa.texto, /ENVASE/);

// Ida y vuelta con el analista sobre la misma solicitud
const hv = charla(), responde = (id, respuesta, resto = {}) => llamar({ accion: 'actualizar', id, respuesta, ...resto }, analista);
await hv('no aparece el botón de firmar en la etapa de envase del lote 2910002');
const cq = ultima(); assert.ok(['consulta', 'incidencia'].includes(cq.tipo)); assert.ok(cq.id);
await responde(cq.id, 'Necesito el número del paso, por favor.');
const mia = async (id = cq.id) => (await pedir('mis_solicitudes', { contacto: hv.contacto })).solicitudes.find((m) => m.id === id);
assert.equal((await mia()).respuesta_analista, 'Necesito el número del paso, por favor.');
assert.match((await hv('4.4.11')).texto, /¿Es para el analista/);
await hv('sí');
assert.deepEqual((await mia()).hilo.map((h) => [h.analista, h.texto]), [[true, 'Necesito el número del paso, por favor.'], [false, '4.4.11']]);
assert.ok(!(await mia()).respuesta_analista); assert.equal((await mia()).estado, 'nueva');
await responde(cq.id, 'Gracias, lo reviso.'); await responde(cq.id, 'Pruebe otra vez.');
assert.deepEqual((await mia()).hilo.map((h) => h.analista), [true, false, true]);
await hv(`responder ${cq.id}: sigue igual`);
assert.equal((await mia()).hilo.at(-1).texto, 'sigue igual'); assert.equal((await mia()).hilo.length, 5);
assert.equal((await llamar({ accion: 'responder', contacto: hv.contacto, id: cq.id, texto: 'También en el 4.4.12' })).body.solicitud.hilo.at(-1).texto, 'También en el 4.4.12');
assert.equal((await llamar({ accion: 'responder', contacto: 'web:otra-persona-01', id: cq.id, texto: 'hola' })).status, 409);
sol().find((s) => s.id === cq.id).estado = 'lista';
assert.equal((await llamar({ accion: 'responder', contacto: hv.contacto, id: cq.id, texto: 'una más' })).status, 409);
// Reabrir devuelve el turno al analista sin perder lo que respondió
await responde(cq.id, 'No corresponde.', { estado: 'rechazada' });
const re = (await llamar({ accion: 'actualizar', id: cq.id, estado: 'nueva' }, analista)).body.solicitud;
assert.equal(re.respuesta_analista, null); assert.equal(re.hilo.at(-1).texto, 'No corresponde.');

// Masters en vivo: los cambios leídos de SAP van encima de lo que guardó Status RMD
const vivo = await import('../../api/_chatbot/vivo.js'), datosMod = await import('../../api/_chatbot/datos.js');
{
  const t = (min) => new Date(Date.now() + min * 60000).toISOString(), con = tablas.chatbot_conversaciones;
  const g = (contacto, mensajes, actualizado) => { const f = con.find((x) => x.contacto === contacto); if (f) Object.assign(f, { mensajes, actualizado }); else con.push({ contacto, mensajes, actualizado }); };
  const x = (codigo, version, estado, extra = {}) => ({ codigo, solicitud: `S${codigo}${version}`, version, etapa: 'ENVASE', estado, anterior: '', principal: '', material: '5999999999', desc: 'VIVORAL 10 MG TAB BLISTER X 10', recetas: [], fechaRegistro: Date.now(),
    fechaAutorizacion: '', planta: 'Planta Ate', seccion: 'SOLIDOS', observacion: '', produccionEstado: 'PENDIENTE', flujo: null, ...extra });
  conDatos([
    { key: 'val_rmd_preciso', updated_at: t(-60), value: { generado: t(-60), filas: [
      ['2299900001', 'M:77', 1, 'Autorizado', 'ENVASE', '', '5999999999', 'VIVORAL 10 MG TAB BLISTER X 10', [], Date.now() - 9e9, 'S22999000011'], ['', 'SOL-S9', 1, 'Solicitado', 'ENVASE', '', '5999999998', 'NUEVORAL TAB', [], null, 'S9']] } },
    { key: 'val_rmd_autorizados_detalle', updated_at: t(-60), value: [{ codigo: '2299900001', solicitud: 'S22999000011', version: 1, etapa: 'ENVASE', planta: 'P1', observacion: '', fechaAutorizacion: '01/12/2026' }] }]);
  vivo.olvidarUso(); con.length = 0;
  const f0 = await pedir('ficha', { rmd: '2299900001' });
  assert.equal(f0.vigente.version, 1); assert.equal(f0.curso, null); assert.match(f0.frescura, /^Datos de SAP al /);
  // Al abrir el asistente se despierta al lector, una sola vez
  const avisos = () => enviados.filter((e) => e.a === 'github' && e.cuerpo.event_type === 'masters-en-vivo').length, antes = avisos();
  process.env.GITHUB_DISPATCH_TOKEN ||= 'x';
  const p0 = await pedir('vivo');
  assert.deepEqual([p0.enVivo, p0.leyendo, avisos() - antes], [false, true, 1]);
  await pedir('vivo'); vivo.olvidarUso(); await pedir('vivo');
  assert.equal(avisos() - antes, 1); assert.ok(con.some((c) => c.contacto === vivo.USO));
  // Llega una versión nueva con su anterior: mismo master, enviada al jefe
  const enviada = x('2299900002', 2, 'Ingresado', { anterior: '2299900001|S22999000011|1|ENVASE', produccionEstado: 'ENVIADO', flujo: ['2299900002', 'S', '2', 'ENVASE', 'Planta Ate', 'ENVIADO', 'ANA PEREZ', '', t(-5), '', '', ''] });
  const poner = (filas, quitadas = [], gen = t(0)) => { g(vivo.FILA, { v: 1, generado: gen, filas, quitadas }, gen); g(vivo.PULSO, {}, t(0)); datosMod.olvidarDatos(); };
  poner([enviada]);
  const f1 = await pedir('ficha', { linaje: 'M:77' });
  assert.deepEqual([f1.vigente.version, f1.curso.version, f1.curso.paso, f1.planta], [1, 2, 'produccion', 'ATE']); assert.match(f1.frescura, /^En vivo desde SAP/);
  const p1 = await pedir('vivo'); assert.equal(p1.enVivo, true); assert.notEqual(p1.cambio, p0.cambio);
  // Se autoriza y la anterior queda Suspendida; el detalle viejo no se duplica
  poner([x('2299900002', 2, 'Autorizado', { anterior: enviada.anterior, fechaAutorizacion: '2026-12-31' }), x('2299900001', 1, 'Suspendido')], ['|S9|1|ENVASE']);
  const f2 = await pedir('ficha', { linaje: 'M:77' });
  assert.deepEqual([f2.vigente.version, f2.curso, f2.versiones.length, f2.vigente.fecha], [2, null, 2, 'autorizada el 31/12/2026']);
  assert.equal((await datosMod.datosSap()).versiones.length, 2);
  // Una sincronización completa más nueva manda sobre cambios anteriores a ella, y sin lecturas recientes deja de estar en vivo
  poner([enviada], [], t(-90)); assert.equal((await pedir('ficha', { linaje: 'M:77' })).curso, null);
  poner([enviada]); g(vivo.PULSO, {}, t(-10)); datosMod.olvidarDatos();
  const p2 = await pedir('vivo'); assert.equal(p2.enVivo, false); assert.match(p2.frescura, /^Datos de SAP al /);
  con.length = 0;
}

// Sin datos de SAP el explorador lo dice y no falla
tablas.rmd_dashboard_kv.length = 0; olvidarDatos();
for (const accion of ['resumen', 'explorar', 'ficha', 'sugerir', 'exportar']) assert.equal((await pedir(accion, { rmd: '2299000003', texto: 'ambro' })).sinDatos, true, accion);

// Tamaño real (unos 4 600 RMD): rápido también
conDatos(kvDeDemostracion({ copias: 26 }));
await pedir('resumen'); // arma el índice
t0 = Date.now();
for (const texto of ['para', 'paracetamol 500', 'amoxicilina suspension', '26-900-CC']) await pedir('explorar', { texto });
const msExplorar = (Date.now() - t0) / 4;
assert.ok(msExplorar < 150, `explorador en ${msExplorar} ms`);

if (fallas.length) { console.error(`${fallas.length} de ${comprobadas} comprobaciones fallaron:\n\n${fallas.join('\n\n')}`); process.exit(1); }
console.log(`OK: asistente guiado, ${comprobadas} comprobaciones. Ficha al instante: ${msEstado} ms la primera vez y ${msPorMensaje.toFixed(1)} ms luego; explorador con 4 600 RMD: ${msExplorar.toFixed(0)} ms.`);
