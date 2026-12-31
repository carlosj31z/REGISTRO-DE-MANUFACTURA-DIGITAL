// Prueba del asistente guiado (sin IA de pago), sin internet: Supabase, GitHub y WhatsApp simulados.
//   node herramientas/chatbot/probar_guiado.mjs
// Parte A: sin datos de SAP en Status RMD (como antes: el ejecutor ubica el RMD). Parte B: con datos de SAP de prueba
// (respuestas al instante, etapa y RMD ubicados, búsqueda por nombre). Parte C: API (seguimiento, cancelar, diagnóstico).
import assert from 'node:assert/strict';
import { instalar, tablas, enviados, consultas } from './simulado.mjs';
import { kvDePrueba } from './datos_prueba.mjs';

delete process.env.CHATBOT_MOTOR; // por defecto: guiado
process.env.CHATBOT_CLAVE = 'clave-web'; // solo el chat web con clave aplica solo
process.env.CHATBOT_CLAVE_ANALISTA = 'analista';
process.env.CHATBOT_WHATSAPP_ANALISTA = '51999000111';
process.env.CHATBOT_LIMITE_HORA = '40';
process.env.WHATSAPP_TOKEN = 'tok'; process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
process.env.GITHUB_DISPATCH_TOKEN = 'gh';
process.env.GITHUB_EJECUTOR_REPO = 'carlosj31z/AUTOMATIZACION-DE-RMD'; // nombre viejo: se corrige solo
instalar();
const { default: chatbot } = await import('../../api/chatbot.js');
const { olvidarDatos } = await import('../../api/_chatbot/datos.js');

function llamar(body, headers = { 'x-clave': 'clave-web' }) {
  return new Promise((ok) => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(d) { ok({ status: this.statusCode, body: d }); return this; } };
    chatbot({ method: 'POST', body, headers }, res);
  });
}
let contacto = 'web:guiado-0001';
const decir = async (texto) => (await llamar({ accion: 'mensaje', contacto, nombre: 'Ana', area: 'Produccion', texto })).body;
const ultima = () => tablas.chatbot_solicitudes.at(-1);
const cuantas = () => tablas.chatbot_solicitudes.length;
let r;

// ============================================================ A. sin datos de SAP
assert.equal((await llamar({ accion: 'estado' })).body.motor, 'guiado');
r = await decir('hola');
assert.match(r.texto, /Buen(os|as) .*Ana\. Le saluda el asistente/);
assert.match(r.texto, /1\. Habilitar un paso/); assert.match(r.texto, /3\. Pedir la plantilla para Producción/);
assert.match(r.texto, /5\. Ver el estado de un RMD/);
assert.doesNotMatch(r.texto, /\p{Extended_Pictographic}/u, 'sin emojis');

// Caso real: habilitar para Producción 4.4.11 y 4.4.11.1 del lote 2100886 (quitar la casilla Estado CC), con el menú
r = await decir('1'); assert.match(r.texto, /¿Cómo ubico el RMD\?\n1\. Con el número de lote \(o de la orden\)\n2\. Con el código del material o el nombre del producto/);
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
let s = tablas.chatbot_solicitudes[0];
assert.equal(s.estado, 'lista'); assert.equal(s.automatica, true); assert.equal(s.prioridad, 'alta');
assert.equal(s.rmd, null); assert.equal(s.op_lote, '2100886'); assert.equal(s.etapa, 'FABRICACION');
assert.equal(s.resumen, 'Habilitar para Producción 4.4.11, 4.4.11.1');
assert.deepEqual(s.cambios, [{ accion: 'quitar_cc', numero: '4.4.11' }, { accion: 'quitar_cc', numero: '4.4.11.1' }]);
const gh = enviados.find((e) => e.a === 'github');
assert.ok(gh, 'despierta al ejecutor');
assert.match(gh.url, /repos\/carlosj31z\/RMD-MEJORAS\/dispatches$/, 'nombre nuevo del repositorio del ejecutor');
assert.ok(enviados.some((e) => e.a === 'whatsapp' && /Paso 4\.4\.11 → quitar la casilla Estado CC/.test(e.cuerpo.text.body)));

// Decimales con el material: la opción n son n decimales. Ya hay un RMD de antes: se ofrece primero.
await decir('0'); r = await decir('2'); assert.match(r.texto, /¿Cómo ubico el RMD\?\n1\. El mismo de antes: lote 2100886, FABRICACION\n2\. Con el número de lote/);
r = await decir('3'); assert.match(r.texto, /código del material/);
r = await decir('3000123'); assert.match(r.texto, /etapa/);
r = await decir('2'); assert.match(r.texto, /número del paso/); // ENVASE
r = await decir('4.5.3'); assert.match(r.texto, /¿Cuántos decimales necesita\?\n1\. 1 decimal\n2\. 2 decimales\n3\. 3 decimales/);
assert.match(r.texto, /7\. Sin decimales \(0\)/);
r = await decir('2'); assert.match(r.texto, /Material 3000123, ENVASE\n- Paso 4\.5\.3: 2 decimales/);
await decir('1');
s = tablas.chatbot_solicitudes[1];
assert.equal(s.estado, 'lista'); assert.equal(s.op_lote, null); assert.equal(s.material, '3000123'); assert.equal(s.etapa, 'ENVASE');
assert.deepEqual(s.cambios, [{ accion: 'configurar_decimal', numero: '4.5.3', decimal: 2 }]);

// Consulta para el analista: puede no ser de un RMD; la descripción es texto libre (no se interpreta)
await decir('0'); r = await decir('6'); assert.match(r.texto, /tipo de consulta/);
r = await decir('4'); assert.match(r.texto, /Sobre qué es la consulta/);
r = await decir('3'); assert.match(r.texto, /Cuénteme/);
await decir('el boton de guardar no responde y necesito el pdf');
s = tablas.chatbot_solicitudes[2];
assert.equal(s.estado, 'nueva'); assert.equal(s.tipo, 'consulta'); assert.equal(s.automatica, false);
assert.equal(s.detalle, 'el boton de guardar no responde y necesito el pdf');

r = await decir('7'); assert.match(r.texto, /#3 · Otra consulta · la revisa el analista/); // ver mis solicitudes desde el menú
assert.match(r.texto, /escriba «cancelar 3»/);

// Menú 3/4/5: plantilla, PDF del master y estado (primero el material; con lote también se pide la etapa)
await decir('0'); r = await decir('3'); assert.match(r.texto, /plantilla para Producción.*\n\n¿Cómo ubico el RMD\?\n1\. El mismo de antes: material 3000123, ENVASE\n2\. Con el código del material/s);
r = await decir('3'); assert.match(r.texto, /número de lote/);
r = await decir('L2611A'); assert.match(r.texto, /etapa/);
r = await decir('1'); assert.match(r.texto, /Registré su solicitud #4.*enlace de descarga/s);
let x = tablas.chatbot_solicitudes[3];
assert.equal(x.tipo, 'documento'); assert.equal(x.estado, 'lista'); assert.deepEqual(x.cambios, [{ accion: 'plantilla' }]); assert.equal(x.etapa, 'FABRICACION');
await decir('0'); await decir('5'); await decir('2'); await decir('3000123'); r = await decir('1');
assert.match(r.texto, /Lo consulto en SAP/);
x = tablas.chatbot_solicitudes[4];
assert.equal(x.tipo, 'estado'); assert.equal(x.material, '3000123'); assert.equal(x.etapa, 'FABRICACION'); assert.equal(x.cambios[0].accion, 'estado_rmd');

// PDF: primero material + etapa
await decir('0'); await decir('4'); r = await decir('2'); assert.match(r.texto, /código del material/);
r = await decir('3000123'); r = await decir('5'); assert.match(r.texto, /enlace de descarga/);
assert.equal(ultima().etapa, 'ACONDICIONADO'); assert.equal(ultima().cambios[0].accion, 'pdf_master');

// Texto libre con saludo: solo pide lo que falta (la etapa)
r = await decir('Hola, buenas tardes. Necesito el PDF master del lote L2611B por favor');
assert.match(r.texto, /PDF del master.*etapa/s);
r = await decir('envase'); assert.match(r.texto, /Registré su solicitud #7/);
x = tablas.chatbot_solicitudes[6];
assert.equal(x.tipo, 'documento'); assert.equal(x.cambios[0].accion, 'pdf_master'); assert.equal(x.op_lote, 'L2611B'); assert.equal(x.etapa, 'ENVASE');
r = await decir('quisiera saber el estado del material 3000123 envase');
assert.match(r.texto, /Registré su solicitud #8/); assert.equal(tablas.chatbot_solicitudes[7].etapa, 'ENVASE');

// Pedido escrito completo, como lo dicen en planta: todo de una vez, solo confirma
r = await decir('habilitar para PRODUCCION 4.4.11.- EL JEFE O SUPERVISOR... 4.4.11.1.- FECHA / HORA DE VERIFICACION del lote 2100886 fabricacion');
assert.match(r.texto, /Resumen:\nLote 2100886, FABRICACION\n- Pasos 4\.4\.11 y 4\.4\.11\.1: que los registre Producción/);
await decir('1'); assert.deepEqual(tablas.chatbot_solicitudes[8].cambios.map((c) => c.accion), ['quitar_cc', 'quitar_cc']);

// Habilitar desde otro paso, con la orden en vez del lote; validaciones del predecesor
r = await decir('me pueden habilitar un paso'); assert.match(r.texto, /Con gusto le ayudo a habilitar el paso/);
r = await decir('orden 2100032380'); assert.match(r.texto, /etapa/);
r = await decir('1'); r = await decir('4.4.20'); r = await decir('2'); assert.match(r.texto, /desde el que debe poder registrarse/);
r = await decir('4.4.25'); assert.match(r.texto, /Debe ser un paso anterior al 4\.4\.20/);
r = await decir('4.4.15.1'); assert.match(r.texto, /proceso menor no puede ser predecesor/);
r = await decir('4.4.15'); assert.match(r.texto, /- Paso 4\.4\.20: que se pueda registrar desde el paso 4\.4\.15/);
await decir('1');
assert.deepEqual(tablas.chatbot_solicitudes[9].cambios, [{ accion: 'cambiar_predecesor', numero: '4.4.20', predecesor_numero: '4.4.15' }]);
assert.equal(tablas.chatbot_solicitudes[9].op_lote, '2100032380'); assert.equal(tablas.chatbot_solicitudes[9].estado, 'lista');
r = await decir('gracias'); assert.match(r.texto, /Con mucho gusto/);
r = await decir('blablabla'); assert.match(r.texto, /Disculpe, no le entendí/);

// Errores de tipeo y todo en una frase: «abilitar el pazo … fab»
r = await decir('abilitar el pazo 4.4.20 desde el 4.4.15 orden 2100032380 fab');
assert.match(r.texto, /Lote 2100032380, FABRICACION\n- Paso 4\.4\.20: que se pueda registrar desde el paso 4\.4\.15/);
r = await decir('si'); assert.match(r.texto, /Registré su solicitud #11/);

// Palabras comunes que se parecen a las del asistente no cambian el pedido («pantalla» no es «plantilla»)
const { corregir } = await import('../../api/_chatbot/texto.js');
assert.equal(corregir('la pantalla se quedo en blanco en la noche'), 'la pantalla se quedo en blanco en la noche');
assert.equal(corregir('avilitar el pazo, predesesor, berzion bijente'), 'habilitar el paso, predecesor, version vigente');

// Correcciones escritas en el resumen
r = await decir('desimales del 4.5.3 a 2, material 3000123 envase');
assert.match(r.texto, /Material 3000123, ENVASE\n- Paso 4\.5\.3: 2 decimales/);
r = await decir('no, mejor 3 decimales'); assert.match(r.texto, /Corregido\.[\s\S]*- Paso 4\.5\.3: 3 decimales/);
r = await decir('la etapa es acondicionado'); assert.match(r.texto, /Corregido\.[\s\S]*Material 3000123, ACONDICIONADO/);
r = await decir('también el 4.5.4'); assert.match(r.texto, /- Pasos 4\.5\.3 y 4\.5\.4: 3 decimales/);
r = await decir('no'); assert.match(r.texto, /¿Qué desea corregir\?/);
r = await decir('confirmo');
assert.match(r.texto, /Registré su solicitud #12/);
assert.deepEqual(ultima().cambios, [{ accion: 'configurar_decimal', numero: '4.5.3', decimal: 3 }, { accion: 'configurar_decimal', numero: '4.5.4', decimal: 3 }]);
assert.equal(ultima().etapa, 'ACONDICIONADO');

// Varios cambios en una sola solicitud (mismo RMD)
r = await decir('habilitar para produccion el 4.4.11 lote 2100886 fab');
r = await decir('2'); assert.match(r.texto, /¿Qué otro cambio necesita en el mismo RMD\?/);
r = await decir('2'); assert.match(r.texto, /número del paso/);
r = await decir('4.5.3'); r = await decir('3');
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
r = await decir('5'); assert.match(r.texto, /¿Cómo ubico el RMD\?\n1\. El mismo de antes: lote 2100886, FABRICACION/);
r = await decir('1'); assert.match(r.texto, /Lo consulto en SAP/); // sin datos de SAP: lo consulta el ejecutor
assert.equal(ultima().tipo, 'estado'); assert.equal(ultima().op_lote, '2100886');

// Preguntas escritas, glosario y ayuda
r = await decir('¿qué pasos no llevan predecesor?');
assert.match(r.texto, /^Rendimiento, Condiciones ambientales/); assert.match(r.texto, /1\. Habilitar un paso/);
r = await decir('1'); assert.match(r.texto, /Con gusto le ayudo a habilitar el paso/);
r = await decir('que es la vigente'); assert.match(r.texto, /última versión Autorizada[\s\S]*¿Cómo ubico el RMD\?/); // responde y sigue donde estaba
r = await decir('que significa estado cc'); assert.match(r.texto, /Calidad en Operaciones/);
await decir('0'); r = await decir('8'); assert.match(r.texto, /Preguntas frecuentes:\n1\. ¿Qué es «habilitar un paso»\?/);
r = await decir('3'); assert.match(r.texto, /Lo habitual es 3 en cantidades/);
r = await decir('ayuda'); assert.match(r.texto, /Puedo hacer esto/); assert.match(r.texto, /cancelar 12/);

// Mensaje largo que no se entiende: se ofrece pasarlo al analista tal cual
r = await decir('ayer en la noche la pantalla se quedo en blanco cuando quisimos firmar');
assert.match(r.texto, /¿Le paso su mensaje al analista/);
const antes = cuantas();
r = await decir('1'); assert.match(r.texto, /Registré su solicitud/);
assert.equal(cuantas(), antes + 1); assert.equal(ultima().estado, 'nueva'); assert.match(ultima().detalle, /pantalla se quedo en blanco/);

// Consulta escrita con el problema: el tema y la descripción salen del mensaje
r = await decir('la orden esta detenida porque no aparece el paso de tamizado en la tablet');
assert.match(r.texto, /¿Sobre qué es la consulta\?/);
r = await decir('3'); assert.match(r.texto, /Registré su solicitud/);
assert.equal(ultima().tipo, 'incidencia'); assert.equal(ultima().prioridad, 'alta'); assert.match(ultima().resumen, /^OP o lote detenido/);

// Cancelar y repetir
const idCancelar = tablas.chatbot_solicitudes[1].id; // decimales, en cola
r = await decir(`cancelar ${idCancelar}`); assert.match(r.texto, new RegExp(`cancelé la solicitud #${idCancelar}`));
assert.equal(tablas.chatbot_solicitudes[1].estado, 'cancelada');
r = await decir(`cancelar ${idCancelar}`); assert.match(r.texto, /ya estaba cancelada/);
tablas.chatbot_solicitudes[3].estado = 'ejecutando';
r = await decir('cancelar 4'); assert.match(r.texto, /ya se está atendiendo en SAP/);
Object.assign(tablas.chatbot_solicitudes[3], { estado: 'ejecutada', resultado: 'Plantilla lista: https://ejemplo/plantilla.html' });
const n0 = cuantas();
r = await decir('repetir 4'); assert.match(r.texto, /la pedí de nuevo como solicitud #\d+/);
assert.equal(cuantas(), n0 + 1); assert.equal(ultima().op_lote, 'L2611A'); assert.deepEqual(ultima().cambios, [{ accion: 'plantilla' }]); assert.equal(ultima().estado, 'lista');
r = await decir('el enlace ya vencio'); assert.match(r.texto, /Indique el número, por ejemplo «repetir 12»/);
r = await decir('repetir 10'); assert.match(r.texto, /es un cambio o una consulta/);
r = await decir('cancelar 999'); assert.match(r.texto, /No encuentro la solicitud #999/);

// Límite por hora
const contactoLimite = 'web:limite-0001';
for (let i = 0; i < 40; i++) tablas.chatbot_solicitudes.push({ id: 9000 + i, contacto: contactoLimite, creado: new Date().toISOString(), estado: 'ejecutada', tipo: 'documento', resumen: 'x' });
contacto = contactoLimite;
r = await decir('plantilla del material 3000123 envase'); assert.match(r.texto, /Registró muchas solicitudes en la última hora/);
contacto = 'web:guiado-0001';

// Resultado para el chat web: aviso sin el detalle técnico
Object.assign(tablas.chatbot_solicitudes[4], { estado: 'ejecutada', resultado: 'El RMD 2202609013 está en la versión 8 (Autorizado).', ejecucion_inicio: new Date(Date.now() - 90000).toISOString(), ejecutado_en: new Date().toISOString() });
Object.assign(tablas.chatbot_solicitudes[0], { estado: 'revisar', resultado: 'RMD 2202609407 v4 Autorizado (X), lote 2100886 confirmado en Ver OP.\nNo se pudo aplicar solo:\n ✗ 1. paso: no hay un paso 4.4.11 en este RMD [error]' });
const mis = (await llamar({ accion: 'mis_solicitudes', contacto })).body.solicitudes;
assert.match(mis.find((m) => m.id === 5).aviso, /versión 8/);
assert.equal(mis.find((m) => m.id === 5).tipo, 'estado'); assert.ok(mis.find((m) => m.id === 5).inicio && mis.find((m) => m.id === 5).fin);
assert.doesNotMatch(JSON.stringify(mis), /confirmado en Ver OP/);
assert.match(mis.find((m) => m.id === 1).aviso, /no se pudo completar sola: no hay un paso 4\.4\.11 en este RMD\. La revisará/);
assert.equal(mis.find((m) => m.id === idCancelar).estado, 'cancelada'); assert.equal(mis.find((m) => m.id === idCancelar).aviso, '');

// Avance mientras se atiende: el RMD ubicado con su descripción, antes del enlace
Object.assign(tablas.chatbot_solicitudes[6], { estado: 'ejecutando', resultado: 'Ubiqué el RMD 2202609407 v4 Autorizado: GLYCOLAX. Estoy preparando el PDF.' });
const mis2 = (await llamar({ accion: 'mis_solicitudes', contacto })).body.solicitudes;
assert.match(mis2.find((m) => m.id === 7).avance, /GLYCOLAX/); assert.equal(mis2.find((m) => m.id === 7).aviso, '');
assert.equal(mis2.find((m) => m.id === 5).avance, '');

// Sin clave del chat web: todo lo que el ejecutor sabe atender va directo
const sinClave = async (texto) => (await llamar({ accion: 'mensaje', contacto: 'web:sinclave-0001', texto }, {})).body;
assert.ok((await sinClave('hola')).texto);
for (const t of ['1', '1', 'L2611D', '1', '4.4.12', '3', '1']) await sinClave(t);
assert.equal(ultima().estado, 'lista'); assert.equal(ultima().op_lote, 'L2611D');
assert.deepEqual(ultima().cambios, [{ accion: 'cambiar_predecesor', numero: '4.4.12', sin_predecesor: true }]);
for (const t of ['0', '2', '3', '3000123', '2', '4.9.3', '3', '1']) await sinClave(t);
assert.equal(ultima().estado, 'lista'); assert.equal(ultima().automatica, true); assert.deepEqual(ultima().cambios[0], { accion: 'configurar_decimal', numero: '4.9.3', decimal: 3 });
r = await sinClave('plantilla del material 3000123 envase'); assert.match(r.texto, /enlace de descarga/);
assert.equal(ultima().estado, 'lista');
await sinClave('0'); await sinClave('6'); await sinClave('4'); await sinClave('3');
await sinClave('necesito ayuda con un paso que no se ve en la tablet');
assert.equal(ultima().estado, 'nueva');

// ============================================================ B. con datos de SAP de Status RMD
tablas.rmd_dashboard_kv.push(...kvDePrueba());
olvidarDatos();
contacto = 'web:datos-0001';
const solAntes = cuantas();

// Estado al instante, sin esperar al ejecutor: todas las etapas del material, sin el master de reacondicionado
let t0 = Date.now();
r = await decir('estado del material 6000003412');
const msEstado = Date.now() - t0;
assert.equal(cuantas(), solAntes, 'el estado al instante no registra solicitud');
assert.match(r.texto, /RMD 2202609020 - PRODUCTO PRUEBA 500MG TAB X 100\nENVASE · Planta ATE\n- Vigente: v3, autorizada el 05\/12\/2026/);
assert.match(r.texto, /RMD 2202609021[\s\S]*- Última: v3 Ingresada; Producción la devolvió el 22\/12\/2026 \(MGUERRERON\)\. Motivo: Falta el paso de verificación de lote/);
assert.doesNotMatch(r.texto, /REAC - GENERICO/);
assert.match(r.texto, /Datos de SAP al \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}\./);
assert.deepEqual(r.bloques.map((b) => b.tipo), ['tarjeta', 'tarjeta', 'nota', 'texto']);
assert.equal(r.bloques[0].titulo, 'RMD 2202609020 - PRODUCTO PRUEBA 500MG TAB X 100');
assert.deepEqual(r.bloques[0].filas[0], ['Vigente', 'v3, autorizada el 05/12/2026']);
assert.equal(r.bloques[0].etiqueta, 'Vigente v3'); assert.equal(r.bloques[0].tono, 'ok');
assert.equal(r.bloques[1].etiqueta, 'v3 devuelta'); assert.equal(r.bloques[1].tono, 'alerta');
// Plantilla de uno de ellos: solo pregunta por las etapas que tiene
r = await decir('1'); assert.match(r.texto, /¿De qué etapa es el RMD\?\n1\. ENVASE\n2\. ACONDICIONADO\n0\. Volver al menú/);
r = await decir('1'); assert.match(r.texto, /Registré su solicitud #\d+ para el RMD 2202609020 - PRODUCTO PRUEBA 500MG TAB X 100\. Lo preparo desde SAP y le envío el enlace/);
assert.equal(ultima().rmd, '2202609020'); assert.equal(ultima().material, '6000003412'); assert.equal(ultima().etapa, 'ENVASE');
assert.equal(ultima().producto, 'PRODUCTO PRUEBA 500MG TAB X 100'); assert.equal(ultima().planta, 'ATE');

// Flujo de aprobación: quién lo tiene
r = await decir('quien tiene el rmd 2202609013');
assert.match(r.texto, /- Última: v9 Ingresada; en el flujo de aprobación \(Enviado al Jefe\); jefe JPEREZ, enviada el 28\/12\/2026; gerente GLOPEZ/);
assert.match(r.texto, /- Vigente: v8, autorizada el 10\/12\/2026/);
assert.equal(r.bloques.find((x) => x.tipo === 'tarjeta').etiqueta, 'v9 en aprobación');
// …y sigue con ese RMD sin repetirlo
r = await decir('3'); assert.match(r.texto, /número del paso/);
r = await decir('4.4.20'); r = await decir('1');
assert.match(r.texto, /RMD 2202609013 - PRODUCTO PRUEBA 500MG TAB GRANEL, FABRICACION \(vigente v8\)\n- Paso 4\.4\.20: que lo registre Producción/);
r = await decir('1'); assert.match(r.texto, /para el RMD 2202609013/);
assert.equal(ultima().rmd, '2202609013'); assert.equal(ultima().material, '3000123'); assert.equal(ultima().etapa, 'FABRICACION'); assert.equal(ultima().op_lote, null);

// Lote: la orden y su RMD salen de los datos; la etapa ya no se pregunta
r = await decir('plantilla del lote 2100886');
assert.match(r.texto, /Ubiqué la orden 2100032380, lote 2100886 de 3000123 - PRODUCTO PRUEBA 500MG TAB GRANEL \(inicia el 02\/01\/2027\)\./);
assert.match(r.texto, /Registré su solicitud #\d+ para el RMD 2202609013/);
assert.equal(ultima().op_lote, '2100886'); assert.equal(ultima().etapa, 'FABRICACION'); assert.equal(ultima().rmd, null); assert.equal(ultima().material, null);
r = await decir('pdf del mismo'); assert.match(r.texto, /para el RMD 2202609013/);
assert.equal(ultima().op_lote, '2100886'); assert.equal(ultima().cambios[0].accion, 'pdf_master');
// Un lote con orden de otra etapa: se respeta la etapa dicha y el ejecutor lo ubica en SAP
r = await decir('plantilla del lote 2100886 envase'); assert.doesNotMatch(r.texto, /Ubiqué la orden/);
assert.equal(ultima().etapa, 'ENVASE'); assert.equal(ultima().op_lote, '2100886');

// Material en una etapa que no tiene: se dice cuáles tiene
r = await decir('plantilla del material 6000003412 fabricacion');
assert.match(r.texto, /El material 6000003412 \(PRODUCTO PRUEBA 500MG TAB X 100\) no tiene RMD de FABRICACION; tiene de: ENVASE, ACONDICIONADO\./);
assert.match(r.texto, /1\. ENVASE\n2\. ACONDICIONADO/);
r = await decir('acondicionado'); assert.match(r.texto, /para el RMD 2202609021/);

// Dos masters del mismo material y etapa: se elige
r = await decir('habilitar el 4.4.3 para produccion, material 6000009999 fab');
assert.match(r.texto, /Encontré varios RMD con esos datos\. ¿Cuál es\?\n1\. RMD 2202609030 - JARABE PRUEBA 120ML LINEA 1 \(FABRICACION, Planta LIMA, vigente v4\)\n2\. RMD 2202609031/);
r = await decir('2'); assert.match(r.texto, /RMD 2202609031 - JARABE PRUEBA 120ML LINEA 2, FABRICACION \(vigente v2\)\n- Paso 4\.4\.3: que lo registre Producción/);
r = await decir('1'); assert.equal(ultima().rmd, '2202609031'); assert.equal(ultima().material, '6000009999');

// Por el nombre del producto
r = await decir('jarabe prueba linea 2');
assert.match(r.texto, /Encontré el RMD 2202609031 - JARABE PRUEBA 120ML LINEA 2 \(FABRICACION\)\.[\s\S]*1\. Ver su estado \(al instante\)/);
r = await decir('1'); assert.match(r.texto, /RMD 2202609031 - JARABE PRUEBA 120ML LINEA 2\nFABRICACION · Planta LIMA\n- Vigente: v2, autorizada el 02\/12\/2026/);
r = await decir('jarabe prueba'); assert.match(r.texto, /Encontré estos productos\. ¿Cuál es\?\n1\. RMD 2202609030/);
r = await decir('1'); assert.match(r.texto, /¿Qué necesita del RMD 2202609030/);
r = await decir('4'); assert.match(r.texto, /para el RMD 2202609030/); assert.equal(ultima().cambios[0].accion, 'plantilla');

// Código de RMD repetido en SAP en dos masters: se toma el que no está cancelado
r = await decir('estado del 2202609647');
assert.match(r.texto, /MUCOPRUEBA JBE 120ML\nACONDICIONADO\n- Vigente: no tiene una versión Autorizada\n- Última: v2 Ingresada/);
assert.doesNotMatch(r.texto, /BUCOPRUEBA/);

// Números sueltos: los datos dicen si es un lote, un material o un RMD
r = await decir('2100886'); assert.match(r.texto, /¿Qué necesita del RMD 2202609013 - PRODUCTO PRUEBA 500MG TAB GRANEL, lote 2100886, FABRICACION\?/);
r = await decir('1'); assert.match(r.texto, /Lote 2100886: orden 2100032380, inicia el 02\/01\/2027\./);
r = await decir('6000009999'); assert.match(r.texto, /Encontré varios RMD\. ¿Cuál es\?/);
r = await decir('0');
r = await decir('8888888'); assert.match(r.texto, /¿Qué es el 8888888\?\n1\. Un lote o un número de orden\n2\. Un código de material\n3\. El código del RMD/);
r = await decir('1'); assert.match(r.texto, /¿Qué necesita del lote 8888888\?/);

// Datos viejos: se avisa
for (const f of tablas.rmd_dashboard_kv) Object.assign(f, kvDePrueba({ generado: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString() }).find((n) => n.key === f.key));
olvidarDatos();
r = await decir('estado del rmd 2202609020'); assert.match(r.texto, /tienen más de tres días, conviene consultarlo en SAP/);
r = await decir('5'); assert.match(r.texto, /Lo consulto en SAP/); assert.equal(ultima().tipo, 'estado'); assert.equal(ultima().rmd, '2202609020');

// Rapidez: con los datos en memoria, una respuesta no vuelve a bajar los datos de SAP
consultas.length = 0;
t0 = Date.now();
for (let i = 0; i < 20; i++) await decir('estado del material 6000003412');
const msPorMensaje = (Date.now() - t0) / 20;
assert.ok(!consultas.some((q) => /rmd_dashboard_kv\?select=value/.test(q)), 'no vuelve a bajar los datos');
assert.ok(msPorMensaje < 60, `respuesta en ${msPorMensaje} ms`);

// ============================================================ C. API del analista
const analista = { 'x-clave-analista': 'analista' };
const dg = (await llamar({ accion: 'diagnostico' }, analista)).body;
assert.equal(dg.motor, 'guiado'); assert.equal(dg.ejecutor.repo, 'carlosj31z/RMD-MEJORAS'); assert.equal(dg.ejecutor.aviso, true);
assert.ok(dg.datos.versiones > 5 && dg.datos.ordenes === 2 && dg.datos.horas > 100);
assert.ok(dg.semana.porEstado.lista > 0 && dg.cola.lista > 0); assert.ok(dg.ultima && dg.ultima.segundosEnSap >= 0);
assert.equal((await llamar({ accion: 'diagnostico' }, {})).status, 401);
const act = await llamar({ accion: 'actualizar', id: tablas.chatbot_solicitudes[0].id, estado: 'lista' }, analista);
assert.equal(act.body.solicitud.estado, 'lista'); assert.ok(act.body.solicitud.aprobado_en);

console.log(`OK: asistente guiado (A: ${solAntes} solicitudes sin datos; B: respuestas con datos de SAP, estado en ${msEstado} ms la primera vez y ${msPorMensaje.toFixed(1)} ms luego; C: API).`);
