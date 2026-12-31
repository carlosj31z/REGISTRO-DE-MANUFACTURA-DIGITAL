// Preguntas frecuentes y glosario: el asistente responde dudas escritas con sus palabras («¿qué pasos no llevan
// predecesor?», «qué es la vigente») buscando la respuesta más parecida, sin IA. Textos escritos para Producción.
import { corregir, palabras, raiz } from './texto.js';

// accion: lo que se ofrece después de responder (abre ese flujo del menú).
export const FAQ = [
  { p: '¿Qué es «habilitar un paso»?', accion: 'habilitar',
    claves: 'habilitar paso habilitado significa habilita como pido desbloquear no deja registrar bloqueado',
    r: 'Puede ser tres cosas: (1) que lo registre Producción en vez de Calidad en Operaciones, quitando la casilla Estado CC del paso; (2) que se pueda registrar antes, cambiando su predecesor (Depende) por un paso anterior; o (3), en casos extremos, dejarlo sin predecesor. Pídalo con el número del paso tal como aparece en el registro (por ejemplo 4.4.11).' },
  { p: '¿Por qué no se cambia el texto de un RMD Autorizado?', accion: 'consulta',
    claves: 'cambiar texto palabra redaccion autorizado editar paso corregir texto version nueva',
    r: 'En un RMD Autorizado no se edita ninguna palabra de sus pasos. Un cambio de texto o de pasos va en una versión nueva, que luego se vuelve a autorizar. La casilla Estado CC, el predecesor y los decimales sí se ajustan en el mismo RMD.' },
  { p: '¿Cuántos decimales se usan?', accion: 'decimales',
    claves: 'cuantos decimales usar lleva redondea redondeo numero cantidad decimal habitual',
    r: 'Lo habitual es 3 en cantidades (números, fórmula, entrega, muestra), 0 en unidades enteras (cajas, folios) y 1 en velocidad o temperatura de proceso. Se cambia en el RMD, no en el paso maestro.' },
  { p: '¿Cuándo llega un cambio a la OP en proceso?', accion: null,
    claves: 'cuando llega cambio op orden proceso actualizar rmd en linea se ve tablet aparece',
    r: 'Después de guardar se pulsa «Actualizar RMD en Línea», y así el cambio llega a la OP que está en proceso. El asistente lo hace solo al aplicar su solicitud.' },
  { p: '¿Qué reglas siguen los textos de los pasos?', accion: null,
    claves: 'reglas texto pasos mayusculas tildes calidad operaciones control calidad pm op redaccion',
    r: 'Van en mayúsculas y sin tildes. Se dice CALIDAD EN OPERACIONES (no Control de Calidad), salvo biocarga, la nota del granel y el cierre de Acondicionado con FPRO-250. La casilla PM OP no se marca.' },
  { p: '¿Qué pasos no llevan predecesor?', accion: 'habilitar',
    claves: 'pasos no llevan predecesor sin predecesor depende rendimiento condiciones ambientales proceso menor',
    r: 'Rendimiento, Condiciones ambientales, los pasos «Sin tipo de dato» y los procesos menores (como 4.4.11.1). Solo se admite un predecesor por paso.' },
  { p: '¿Cómo recibo la plantilla o el PDF del master?', accion: 'plantilla',
    claves: 'como recibo plantilla pdf master descargar enlace link documento archivo',
    r: 'Escriba el producto, el material o el lote, con la etapa; también puede pegar una lista y pedir hasta 20 a la vez. Le confirmo cuál es el RMD y en unos minutos le dejo aquí el enlace para descargarlo, válido por 7 días.' },
  { p: '¿Cuánto demora una solicitud?', accion: 'mis',
    claves: 'cuanto demora tarda tiempo minutos rapido espera cuando esta listo',
    r: 'El estado de un RMD se responde al instante con los datos de SAP sincronizados. Los cambios en SAP (habilitar paso, decimales) toman entre 3 y 5 minutos, y la plantilla o el PDF entre 2 y 4. Le aviso por aquí apenas termine.' },
  { p: '¿Cómo sé en qué va mi solicitud?', accion: 'mis',
    claves: 'como se en que va mi solicitud seguimiento avance pedido estado solicitud numero',
    r: 'Escriba «mis solicitudes» y le muestro las últimas con su estado. Cuando una termina, le aviso por aquí con el resultado o el enlace de descarga.' },
  { p: '¿Puedo cancelar una solicitud?', accion: 'mis',
    claves: 'cancelar anular retirar solicitud pedido equivoque error',
    r: 'Sí, mientras no haya empezado a atenderse en SAP: escriba «cancelar» y el número (por ejemplo «cancelar 12»).' },
  { p: 'El enlace de descarga venció', accion: 'mis',
    claves: 'enlace link vencio caduco expiro no abre descarga otra vez de nuevo repetir',
    r: 'Los enlaces duran 7 días. Escriba «repetir» y el número de su solicitud (por ejemplo «repetir 12») y le preparo uno nuevo con lo último de SAP.' },
  { p: '¿Qué es la casilla Estado CC?', accion: 'habilitar',
    claves: 'que es casilla estado cc calidad operaciones registra quien registra paso check',
    r: 'Es la casilla que deja un paso para que lo registre Calidad en Operaciones. Si lo debe registrar Producción, pida «habilitar para Producción» con el número del paso y se quita la casilla.' },
  { p: '¿Qué es la versión vigente?', accion: 'estado',
    claves: 'que es version vigente ultima autorizada ingresada diferencia actual',
    r: 'Es la última versión Autorizada del RMD: la que se usa. Una versión Ingresada ya está en SAP pero aún falta su aprobación (primero Producción y luego Documentación Técnica).' },
  { p: '¿Quién aprueba un RMD y en qué va el flujo?', accion: 'estado',
    claves: 'quien aprueba flujo aprobacion jefe gerente devuelto rechazado revision autoriza autorizacion',
    r: 'Una versión Ingresada pasa por el flujo de aprobación: el jefe y el gerente de Producción la revisan y luego Documentación Técnica la autoriza. Pregunte por el estado del RMD (con el lote, el material o el código) y le digo en qué parte del flujo está y quién la tiene.' },
  { p: '¿Qué significa Suspendido o Inactivo?', accion: 'estado',
    claves: 'que significa suspendido suspendida inactivo inactiva cancelado baja',
    r: 'Suspendido: una versión que ya no se usa (hay otra más nueva o se detuvo por un control de cambios). Inactivo: el producto se dio de baja. Cancelado: la versión no llegó a usarse.' },
  { p: '¿Qué número de paso debo dar?', accion: 'habilitar',
    claves: 'que numero paso dar indicar como identifico paso proceso menor numeracion',
    r: 'El que aparece en el registro: 4.4.11 es el paso 11 de la cuarta lista del Procedimiento y 4.4.11.1 es su primer proceso menor. Si son varios, sepárelos con comas.' },
  { p: '¿Qué necesito para pedir un cambio?', accion: 'habilitar',
    claves: 'que necesito datos pedir cambio requisitos informacion lote material etapa',
    r: 'El lote (o el número de la orden) o el código del material, la etapa (fabricación, envase, recubrimiento, inspección o acondicionado) y el número del paso. Con eso ubico el RMD y le confirmo cuál es antes de aplicar nada.' },
  { p: 'Mi orden no tiene RMD o está detenida', accion: 'consulta',
    claves: 'orden op sin rmd no tiene rmd detenida parada no puedo iniciar habilitar orden lote detenido urgente',
    r: 'Eso lo ve el analista de Documentación Técnica con prioridad. Cuéntele en un solo mensaje qué ocurre, con el número del lote o de la orden.' },
  { p: '¿Cómo descargo un listado en Excel?', accion: null,
    claves: 'como descargo descargar exporto exportar excel listado reporte tabla hoja calculo',
    r: 'Escriba lo que necesita, por ejemplo «suspendidos de ATE en Excel» o «qué falta autorizar en Excel», y descárguelo debajo del listado. En el explorador está en el botón de los tres puntos, con los filtros que tenga puestos.' },
  { p: '¿Cómo pido que firme el jefe (visto bueno)?', accion: 'consulta',
    claves: 'firme jefe firma visto bueno vb supervisor realizado por',
    r: 'Se configura con el tipo de dato «Visto bueno» o «Realizado por y Visto bueno» (casilla V.B.). Lo revisa el analista: pídalo como consulta con el lote o material, la etapa y el paso.' },
  { p: 'La cantidad de un insumo está mal', accion: 'consulta',
    claves: 'cantidad insumo mal receta lista materiales kilos gramos insumos',
    r: 'La cantidad de la receta no se cambia en el RMD: se corrige en la Lista de Materiales de SAP. La cantidad de un insumo dentro de un paso del Procedimiento sí se cambia en el RMD. Pídalo como consulta con el lote o material, la etapa y el paso.' },
  { p: '¿Cómo agrego un paso o cambio un rango?', accion: 'plantilla',
    claves: 'agregar anadir paso nuevo falta paso cambiar rango valor inicial final especificacion texto firma visto bueno',
    r: 'Agregar o quitar pasos y cambiar rangos, textos, equipos o unidades modifica el contenido del RMD: se propone en la plantilla para Producción (o con un control de cambio) y entra en una versión nueva. Pídame la plantilla con el lote o material y la etapa, marque ahí los cambios y devuélvala a Documentación Técnica.' },
];

// Glosario para Producción. claves = sinónimos y formas en que lo escriben.
export const GLOSARIO = [
  ['RMD', 'rmd registro manufactura digital', 'Registro de Manufactura Digital: los pasos que Producción registra para cada lote. Cada versión tiene su propio código (por ejemplo 2202609090) y todas las versiones de un producto y etapa forman su master.'],
  ['versión vigente', 'vigente version vigente actual la que se usa', 'Es la última versión Autorizada del RMD: la que se usa en planta.'],
  ['Ingresado', 'ingresado ingresada ingreso pendiente aprobacion', 'Versión que ya está en SAP pero todavía no se aprueba. Pasa por el jefe y el gerente de Producción y luego Documentación Técnica la autoriza.'],
  ['Autorizado', 'autorizado autorizada autorizacion aprobado', 'Versión aprobada y en uso. La última Autorizada es la vigente.'],
  ['Solicitado', 'solicitado solicitada solicitud version nueva', 'Pedido de una versión nueva que espera su aprobación antes de que Documentación Técnica la ingrese en SAP.'],
  ['Suspendido', 'suspendido suspendida suspension', 'Versión que ya no se usa: la reemplazó otra más nueva o se detuvo por un control de cambios.'],
  ['Inactivo', 'inactivo inactiva baja descontinuado', 'Producto dado de baja: sus RMD ya no se usan.'],
  ['Cancelado', 'cancelado cancelada', 'Versión que no llegó a usarse.'],
  ['paso', 'paso pasos linea procedimiento paso mayor', 'Cada línea del Procedimiento del RMD, numerada como 4.4.11 (paso 11 de la cuarta lista del Procedimiento).'],
  ['proceso menor', 'proceso menor procesos menores subpaso sub paso', 'Línea de captura que va debajo de un paso; se numera como 4.4.11.1 (primer proceso menor del paso 4.4.11).'],
  ['predecesor', 'predecesor depende dependencia anterior', 'El paso que tiene que estar registrado antes para que otro se pueda registrar (columna Depende). Solo se admite uno por paso.'],
  ['casilla Estado CC', 'estado cc casilla cc estadocc', 'Casilla que deja un paso para que lo registre Calidad en Operaciones. Si lo registra Producción, se quita: eso es «habilitar para Producción».'],
  ['decimales', 'decimal decimales redondeo', 'Cantidad de decimales que acepta la casilla de un paso. Lo habitual: 3 en cantidades, 0 en unidades enteras y 1 en velocidad o temperatura.'],
  ['OP', 'op orden produccion ordenes', 'Orden de Producción. Al asociar una OP, la orden guarda su propia copia del RMD; por eso un cambio se pasa a la OP con «Actualizar RMD en Línea».'],
  ['lote', 'lote lotes', 'El número del lote que se fabrica. Con el lote (o el número de la orden) ubico la OP y su RMD.'],
  ['código del material', 'material codigo material codigo producto sku', 'El código SAP del producto (por ejemplo 6000003412). Con el código del material y la etapa ubico su RMD.'],
  ['etapa', 'etapa etapas nivel fabricacion envase recubrimiento inspeccion acondicionado', 'La parte del proceso que cubre el RMD: Fabricación, Envase, Recubrimiento, Inspección o Acondicionado. Cada etapa tiene su propio RMD.'],
  ['tipo de dato', 'tipo dato tipo de dato que anota casilla registro', 'Lo que se anota en el paso: un número, un rango, una fecha y hora, una firma (Realizado por, Visto bueno), un texto, etc.'],
  ['V.B.', 'vb v.b. visto bueno vobo firma jefe', 'Visto bueno: la firma del jefe o supervisor en un paso (casilla V.B.).'],
  ['CC', 'cc control cambios control de cambios', 'Control de Cambios (por ejemplo 26-275): el documento que aprueba un cambio en el proceso o en el RMD.'],
  ['NC', 'nc no conformidad', 'No conformidad.'],
  ['ASC', 'asc aseguramiento calidad', 'Aseguramiento de la Calidad.'],
  ['Documentación Técnica', 'doc documentacion tecnica analista dt', 'El área que configura los RMD en SAP. Su analista atiende las consultas que este asistente no resuelve solo.'],
  ['Calidad en Operaciones', 'calidad operaciones ceo control calidad', 'El área de Calidad que muestrea e inspecciona en planta (antes «Control de Calidad»).'],
  ['Planta 1 y Planta 2', 'planta 1 planta 2 ate lima plantas', 'Planta 1 es ATE y Planta 2 es LIMA.'],
  ['plantilla para Producción', 'plantilla borrador html', 'Archivo con los pasos del RMD para revisarlos y marcar cambios; luego Documentación Técnica lo pasa a SAP.'],
  ['PDF del master', 'pdf master documento completo', 'El RMD completo en PDF tal como está hoy en SAP.'],
  ['flujo de aprobación', 'flujo aprobacion revision jefe gerente', 'El camino de una versión Ingresada: la revisan el jefe y el gerente de Producción y luego Documentación Técnica la autoriza.'],
].map(([termino, claves, r]) => ({ p: `¿Qué es ${termino}?`, claves: `${claves} significa`, r: `${termino[0].toUpperCase()}${termino.slice(1)}: ${r}`, accion: null, glosario: true }));

const ENTRADAS = [...FAQ.map((f) => ({ ...f, curada: true })), ...GLOSARIO];
const terminos = (t) => palabras(corregir(t)).map(raiz).filter((w) => w.length > 1);
const INDICE = ENTRADAS.map((e) => {
  const tPregunta = terminos(e.p), tClaves = terminos(e.claves || '');
  const peso = new Map();
  for (const w of tClaves) peso.set(w, Math.max(peso.get(w) || 0, 1));
  for (const w of tPregunta) peso.set(w, Math.max(peso.get(w) || 0, 1.5));
  return { e, peso };
});
// Frecuencia de cada término entre las entradas (los que aparecen en todas pesan poco).
const DF = new Map();
for (const { peso } of INDICE) for (const w of peso.keys()) DF.set(w, (DF.get(w) || 0) + 1);
const idf = (w) => Math.log(1 + (INDICE.length - (DF.get(w) || 0) + 0.5) / ((DF.get(w) || 0) + 0.5));

/**
 * La respuesta más parecida a una pregunta escrita, o null si ninguna se parece lo suficiente.
 * @returns {{pregunta:string, respuesta:string, accion:string|null, puntaje:number}|null}
 */
export function responderPregunta(texto) {
  const q = [...new Set(terminos(texto))];
  if (!q.length) return null;
  // «¿Qué es…?», «qué significa…»: se prefiere el glosario.
  const definicion = /^\s*¿?\s*(que|qu[eé])\s+(es|son|significa|quiere decir)\b|\bsignifica\b/i.test(texto);
  let mejor = null;
  for (const { e, peso } of INDICE) {
    let puntos = 0, aciertos = 0;
    for (const w of q) {
      const p = peso.get(w);
      if (p) { puntos += p * idf(w); aciertos += 1; }
    }
    if (!aciertos) continue;
    // Cuánto de la pregunta cubre la entrada: dos palabras clave como mínimo, o una muy rara si la pregunta es corta.
    const cobertura = aciertos / q.length;
    const total = puntos * (0.6 + cobertura) * (e.curada ? 1.15 : 1) * (definicion && e.glosario ? 1.8 : 1);
    if (!mejor || total > mejor.total) mejor = { e, total, aciertos, cobertura };
  }
  if (!mejor) return null;
  // Dos o más términos en común, o una pregunta corta («qué es la vigente», «OP») cuyos términos están todos en la entrada.
  const suficiente = (mejor.aciertos >= 2 && mejor.total >= 4.2) || (q.length <= 2 && mejor.aciertos === q.length && mejor.total >= 2.4);
  if (!suficiente) return null;
  return { pregunta: mejor.e.p, respuesta: mejor.e.r, accion: mejor.e.accion || null, puntaje: Number(mejor.total.toFixed(2)) };
}
