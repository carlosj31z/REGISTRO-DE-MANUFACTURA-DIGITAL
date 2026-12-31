# Asistente de configuraciones RMD (chatbot)

Atiende a Producción y Calidad en Operaciones (WhatsApp o el chat web, dirección corta `/asistente`). **Sin IA de pago**
(decisión de Carlos, 2026-11-16): trata de usted, con tono cordial y sin emojis. Desde el 2026-12-31 entiende lo que se
escribe como lo escribiría una persona en planta, con menús como respaldo:

- **Frases completas, de una vez**: «habilitar para PRODUCCION 4.4.11 y 4.4.11.1 del lote 2100886 fabricacion» o
  «pasar el 4.5.3 a 2 decimales, material 3000123 envase» van directo al resumen; solo pregunta lo que falta.
- **Errores de tipeo**: «abilitar el pazo», «desimales», «predesesor», «berzion bijente», «plantila» (`texto.js`: distancia de
  edición sobre una forma fonética en la que b/v, s/z/c, ll/y y la h no cuentan; palabras comunes como «pantalla» nunca se
  «corrigen»).
- **Correcciones en el resumen**: «no, era el 4.4.12», «la etapa es acondicionado», «mejor 3 decimales», «también el 4.5.4»;
  «2. Agregar otro cambio a este mismo RMD» junta varios cambios en una sola solicitud.
- **Preguntas en cualquier momento**: «¿qué es la vigente?», «¿qué significa Estado CC?», «¿por qué demora?» (`saber.js`:
  21 preguntas frecuentes y 28 términos del glosario); responde y sigue donde estaba.
- **Memoria de la conversación**: «pdf del mismo», «plantilla del mismo lote»; en el menú ofrece «El mismo de antes: …».
- **Cancelar y repetir**: «cancelar 12» (si aún no empieza) y «repetir 12» (documentos y estado, p. ej. si venció el enlace).
- **Pedidos como llegan por correo**: listas de productos con sus etapas y materiales para pedir varias plantillas o PDF de
  una vez (`lote.js`; hasta 20 por pedido) y varios cambios distintos en un mensaje para el mismo RMD (`cambios.js`). Los
  decimales se piden por paso o por el nombre del dato («peso promedio», «humedad relativa»).
- **Listados como en el portal** (`filtro.js`): «autorizados esta semana», «qué falta autorizar», «suspendidos de ATE», «qué
  tiene pendiente <jefe>», «RMD con el 26-900-CC»; también «en Excel».
- **Mensajes que no entiende**: si son largos, ofrece pasarlos tal cual al analista.

## Respuestas al instante con los datos de SAP de Status RMD

`datos.js` lee de Supabase (tabla `rmd_dashboard_kv`, la que llena «Enviar a Status RMD» del portal) `val_rmd_preciso`,
`val_rmd_autorizados_detalle`, `val_op_sap` y `val_flujo_produccion` (descomprime `{__gz}`), los guarda en memoria y solo
vuelve a bajar lo que cambió (lo revisa como mucho cada 5 s). Con eso:

- **Estado al instante** (sin esperar al ejecutor): versión vigente con su fecha, última versión y en qué va su flujo de
  aprobación (jefe, gerente, fecha de envío, devuelta con su motivo). En el chat web sale como tarjetas con una etiqueta
  («Vigente v8», «v9 en aprobación», «v3 devuelta»). «Confirmarlo en SAP ahora» lo consulta en el portal.
- **Ubica el RMD**: el lote o la orden (OP de los próximos 14 días) da el RMD y la etapa; un material dice qué etapas tiene
  («no tiene RMD de FABRICACION; tiene de: ENVASE, ACONDICIONADO»); dos masters del mismo material y etapa se eligen; se
  busca por el nombre del producto («jarabe prueba linea 2»); quita los reacondicionados (REA…) si el producto tiene su propio
  master y los códigos repetidos en SAP en otro master cancelado. Un número suelto se clasifica solo (lote, material o RMD).
- La solicitud lleva el **código del RMD** que ubicó; el ejecutor usa ese código (sin lote: la vigente).
- **Masters en vivo** (`vivo.js`): mientras alguien usa el asistente, el workflow «Masters en vivo» de RMD-MEJORAS lee SAP (solo
  lectura) cada pocos segundos y publica las versiones que difieren de lo que guardó Status RMD en `chatbot_conversaciones`
  (`sistema-masters`; la hora de la última lectura, en `sistema-masters-pulso`; el uso, en `sistema-masters-uso`). `datos.js` las
  pone encima de la base; una sincronización completa más nueva manda sobre ellas. La pantalla pregunta cada 8 s con la acción
  `vivo` y refresca cifras, explorador y ficha abierta solo si algo cambió. «En vivo desde SAP, hh:mm» = leído hace menos de
  90 s; si no, sale la fecha de la copia. Al abrir el asistente se despierta al lector (`repository_dispatch` `masters-en-vivo`,
  necesita `GITHUB_DISPATCH_TOKEN`) y tarda cerca de un minuto en empezar. Los lotes y órdenes siguen saliendo de la copia.
- Si los datos tienen más de tres días y no están en vivo, lo avisa. Sin datos, todo funciona como antes (el ejecutor ubica el RMD en SAP).

- **Solo Autorizados, Ingresados y Suspendidos**: las solicitudes (aprobadas o rechazadas), los cancelados y los inactivos no se
  muestran en ninguna parte.
- **Motivo de la suspensión**: sale de las Observaciones del RMD (`observaciones.js`): auditoría, CC pendiente, versión nueva…

## Pantallas (tipo iOS, celular y PC)

Archivos: `chatbot/whatsapp.html` (página, `/asistente`) + `asistente.js`; `chatbot/index.html` (bandeja) + `bandeja.js`. Las
dos usan `comun.js` (hojas, menús, avisos, gestos, tema) y `asistente.css` (todos los estilos, claro y oscuro).

- **Explorador**: buscar por producto, código, material, lote, orden o CC; filtros por estado, etapa y planta; elegir varios para
  pedir sus plantillas o PDF; descargar en Excel. **Ficha** de cada RMD: versión vigente y en curso, motivo de suspensión, flujo
  de aprobación, CC, órdenes, versiones y los otros RMD del producto. Enlace directo: `/asistente#rmd=<código>`.
  Acciones de la API, de solo lectura: `resumen`, `explorar`, `ficha`, `sugerir`, `exportar`.
- **Chat**: opciones como botones, tarjetas del RMD y **seguimiento en vivo** de cada solicitud (con «Cancelar» y «Pedir de
  nuevo»). Consulta el avance cada 4 s mientras se atiende en SAP y cada vez menos cuando espera. «Reintentar» si no hay conexión.
- **Ida y vuelta con el analista**: quien pidió contesta sobre su misma solicitud («Responder» en la tarjeta, o «responder 7:
  …» en el chat y en WhatsApp); la solicitud vuelve a «Por atender». Acción `responder`. El hilo se guarda en la columna
  `detalle`, un turno tras otro (`conHilo` y `escribirAlAnalista` en `solicitudes.js`), y `respuesta_analista` lleva solo la
  última respuesta aún sin contestar.
- **Bandeja** `/chatbot/index.html#bandeja` (clave `CHATBOT_CLAVE_ANALISTA`; `#analista=<clave>` la guarda en el equipo):
  por atender, en SAP y cerradas; buscador (número, RMD, lote, material, persona, texto), respuestas rápidas, el RMD
  en SAP a la vista, se actualiza sola cada 20 s, «Reintentar en SAP» en las que quedaron en `revisar`, tiempos en SAP y totales, y **Diagnóstico del asistente** (acción `diagnostico`:
  motor, modo, ejecutor y si se le avisa al instante, antigüedad de los datos de SAP, solicitudes de la semana con la mediana
  de punta a punta, cola y la última atendida).

```
Producción ──WhatsApp──► api/whatsapp.js ─┐
Producción ──web───────► api/chatbot.js ──┼─► api/_chatbot/motor.js → guiado.js (+ entender, texto, saber, datos)
                                          │        │                  | nucleo.js (Claude, opcional, de pago)
                                          │        └─► Supabase: chatbot_solicitudes / chatbot_conversaciones / rmd_dashboard_kv
Analista ◄──WhatsApp / bandeja web────────┘        └─► GitHub: workflow «Atender solicitudes del chatbot» (carlosj31z/RMD-MEJORAS,
                                                         `rmd-automation solicitudes atender`): entra a SAP con la cuenta del
                                                         analista, aplica, pulsa «Actualizar RMD en Línea», verifica y avisa.
```

## Qué aplica solo y qué no

- **Solo** (estado `lista`): habilitar un paso por su número del registro (quitar la casilla Estado CC = que lo registre
  Producción, `quitar_cc`; cambiar el predecesor, `predecesor_numero`; o quitarlo, `sin_predecesor`), decimales
  (`configurar_decimal`), plantilla para Producción, PDF del master y estado (solo lectura). En RMD **Ingresados o
  Autorizados**. El asistente ya valida lo que puede (un proceso menor no tiene predecesor, el predecesor va antes en la misma
  lista, 0 a 6 decimales) y el ejecutor valida el RMD, el paso y el lote antes de tocar SAP.
- **Le falta un dato a quien pidió** (estado `corregir`): el paso no existe, su nombre está en varios pasos o el lote no es de esa
  etapa. El ejecutor deja en cada cambio `error`, `campo` y `opciones`; la persona toca el paso o escribe «corregir 12: 4.4.12», confirma y
  sigue solo como solicitud nueva (la anterior queda cancelada con «sigue como #…»). No pasa por el analista.
- **Un paso que no se activa** (`revisar_paso`, solo lectura): lee su configuración en SAP y dice la causa (Estado CC, predecesor, sin tipo de
  dato) y cómo pedir el arreglo.
- **Pasos por su nombre** («peso promedio con 1 decimal»): el ejecutor lo busca en el RMD; con uno solo lo aplica y con varios pregunta.
- **Cambios de contenido** (rango, texto, equipo, unidad, paso nuevo): dice que van en la plantilla o en un control de cambio y ofrece la plantilla.
- **Al analista** (estado `nueva`): problemas del portal (OP detenida, error) y lo que la persona pida consultarle. `revisar`: fallos técnicos en
  SAP tras un reintento, o una verificación con diferencias.
- **Cancelada** (`cancelada`): la canceló quien la pidió antes de que empezara.
- **Interruptor**: `CHATBOT_MODO=aprobacion` en Vercel hace que nada se aplique hasta que el analista lo apruebe.
- **Límite**: `CHATBOT_LIMITE_HORA` solicitudes por persona por hora (20 por defecto).

## El ejecutor (repo carlosj31z/RMD-MEJORAS)

`.github/workflows/atender-solicitudes.yml`: lo despierta el aviso de este repo (`repository_dispatch`, el nombre viejo del
repositorio perdía el aviso: `repoEjecutor()` lo corrige), con un respaldo cada 15 min (GitHub lo corre cada pocas horas).
Si no hay solicitudes `lista`, termina sin instalar nada; usa el Google Chrome del servidor (no descarga navegador) y tras un
aviso sigue atento 5 min con la sesión abierta: lo que se pida en ese rato sale en segundos. «Run workflow» con
«Autoprueba» prueba todo de punta a punta sin escribir nada (sesión, RMD de pruebas, pasos, plantilla y PDF en memoria).

## Puesta en marcha

1. **Supabase** (proyecto de status-rmd): la parte «Asistente de configuraciones» de `supabase_tablas.sql`.
2. **Vercel** (proyecto status-rmd) → Settings → Environment Variables:

   | Variable | Para qué |
   |---|---|
   | `SUPABASE_SERVICE_ROLE_KEY` | Clave **service_role** de Supabase. Obligatoria y secreta: solo aquí y en GitHub, nunca en la página. |
   | `CHATBOT_CLAVE_ANALISTA` | Clave de la bandeja y de los avisos del ejecutor. Obligatoria. |
   | `CHATBOT_CLAVE` | Clave opcional del chat web (`#clave=` en el enlace). |
   | `CHATBOT_MODO` | `automatico` (por defecto) o `aprobacion`. |
   | `CHATBOT_LIMITE_HORA` | Solicitudes por persona por hora (20). |
   | `CHATBOT_MOTOR` | `guiado` (por defecto, gratis) o `claude` (conversación libre con IA, de pago: `ANTHROPIC_API_KEY`, `CHATBOT_MODELO`). |
   | `GITHUB_DISPATCH_TOKEN` | Token de GitHub (fine-grained, repo RMD-MEJORAS, *Contents: read and write*) para despertar al ejecutor al instante. |
   | `GITHUB_EJECUTOR_REPO` | Opcional; por defecto `carlosj31z/RMD-MEJORAS`. |
   | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` | WhatsApp Business (Meta for Developers). |
   | `CHATBOT_WHATSAPP_ANALISTA`, `CHATBOT_WHATSAPP_PERMITIDOS` | Número del analista y números permitidos. |

3. **GitHub** (repo RMD-MEJORAS) → Settings → Secrets and variables → Actions: `RMD_USERNAME`, `RMD_PASSWORD`,
   `SUPABASE_SERVICE_ROLE_KEY`, `CHATBOT_URL` (`https://status-rmd.vercel.app`) y `CHATBOT_CLAVE_ANALISTA`.
4. **WhatsApp**: webhook `https://status-rmd.vercel.app/api/whatsapp`, campo `messages`.

## Comandos del analista por WhatsApp

`pendientes` · `aprobar 12` · `rechazar 12 motivo` · `responder 12 texto` · `resuelta 12`.

## Cambiar lo que sabe

- Intenciones y datos que se sacan del texto: `api/_chatbot/entender.js`; vocabulario y correcciones: `texto.js`.
- Preguntas frecuentes y glosario: `api/_chatbot/saber.js` (`FAQ`, `GLOSARIO`).
- Flujos, preguntas y textos: `api/_chatbot/guiado.js`. Motor opcional con Claude: `chatbot/conocimiento/*.md` y
  `node herramientas/chatbot/construir_conocimiento.mjs`.

## Probar sin claves ni WhatsApp

- `npm install` y `node herramientas/chatbot/probar_guiado.mjs`: conversaciones completas sin datos de SAP, con los datos de
  prueba (`datos_prueba.mjs`: materiales, masters, códigos repetidos, reacondicionado, OP, flujo y devoluciones) y la API
  (seguimiento, cancelar, diagnóstico). `node herramientas/chatbot/probar.mjs`: el motor opcional con Claude, guionado.
- `node herramientas/chatbot/servidor_local.mjs --simulado --demo --bandeja --ejecutor` y abrir `http://localhost:3000/asistente`
  o la bandeja `http://localhost:3000/chatbot/index.html#analista=analista`. `--demo` carga un maestro inventado (`--datos`, el
  pequeño de las pruebas), `--bandeja` deja solicitudes en todos los estados `--ejecutor` imita al de GitHub y
  `--vivo` al lector de SAP (autoriza un Ingresado cada 12 s para ver la pantalla cambiar sola).
