// Datos de SAP de prueba (ficticios) con la misma forma que guarda Status RMD en rmd_dashboard_kv: maestro preciso,
// detalle del Exportado, órdenes de producción y flujo de aprobación. Los comprimidos van como { __gz: base64 }.
import zlib from 'node:zlib';

const gz = (v) => ({ __gz: zlib.gzipSync(Buffer.from(JSON.stringify(v), 'utf8')).toString('base64') });
const dia = (n) => new Date(Date.UTC(2026, 11, n, 17)).getTime();

// [rmd, linaje, version, estado, etapa, agr, defecto, desc, [[material, verid]], fechaRegistroMs, solicitud]
const FILAS = [
  ['2202609013', 'M:2202609013', 7, 'Suspendido', 'FABRICACIÓN', '', '3000123', 'PRODUCTO PRUEBA 500MG TAB GRANEL', [['3000123', '0001']], dia(1), ''],
  ['2202609013', 'M:2202609013', 8, 'Autorizado', 'FABRICACIÓN', '', '3000123', 'PRODUCTO PRUEBA 500MG TAB GRANEL', [['3000123', '0001']], dia(5), ''],
  ['2202609013', 'M:2202609013', 9, 'Ingresado', 'FABRICACIÓN', '', '3000123', 'PRODUCTO PRUEBA 500MG TAB GRANEL', [['3000123', '0001']], dia(26), ''],
  ['2202609020', 'M:2202609020', 3, 'Autorizado', 'ENVASE', '', '6000003412', 'PRODUCTO PRUEBA 500MG TAB X 100', [['6000003412', '0001']], dia(3), ''],
  ['2202609021', 'M:2202609021', 2, 'Autorizado', 'ACONDICIONADO', '', '6000003412', 'PRODUCTO PRUEBA 500MG TAB X 100', [['6000003412', '0001']], dia(3), ''],
  ['2202609021', 'M:2202609021', 3, 'Ingresado', 'ACONDICIONADO', '', '6000003412', 'PRODUCTO PRUEBA 500MG TAB X 100', [['6000003412', '0001']], dia(18), ''],
  // Master de reacondicionado: agrupa muchos productos como recetas (no es el Acondicionado del producto).
  ['2202500100', 'M:2202500100', 2, 'Autorizado', 'ACONDICIONADO', '', '6000000001', 'REAC - GENERICO - CONSU', [['6000003412', '0001'], ['6000000001', '0001']], dia(2), ''],
  // Dos masters de Fabricación del mismo material (una línea cada uno).
  ['2202609030', 'M:2202609030', 4, 'Autorizado', 'FABRICACIÓN', '', '6000009999', 'JARABE PRUEBA 120ML LINEA 1', [['6000009999', '0001']], dia(4), ''],
  ['2202609031', 'M:2202609031', 2, 'Autorizado', 'FABRICACIÓN', '', '6000009999', 'JARABE PRUEBA 120ML LINEA 2', [['6000009999', '0002']], dia(4), ''],
  // Código de RMD repetido en SAP en dos masters distintos.
  ['2202609647', 'M:2202609647', 2, 'Ingresado', 'ACONDICIONADO', '', '6000004444', 'MUCOPRUEBA JBE 120ML', [['6000004444', '0001']], dia(10), ''],
  ['2202609647', 'M:19099', 4, 'Cancelado', 'ENVASE', '', '6000005555', 'BUCOPRUEBA SOL 60ML', [['6000005555', '0001']], dia(9), ''],
  // Producto de demostración con los estados que no se muestran: Suspendido sin vigente, Inactivo, Cancelado y solicitudes.
  ['2202609040', 'M:2202609040', 4, 'Suspendido', 'ENVASE', '', '5000001234', 'CREMA DEMO 20G TUB', [['5000001234', '0001']], dia(2), ''],
  ['2202609040', 'M:2202609040', 5, 'Suspendido', 'ENVASE', '', '5000001234', 'CREMA DEMO 20G TUB', [['5000001234', '0001']], dia(8), ''],
  ['2202609041', 'M:2202609041', 2, 'Suspendido', 'ACONDICIONADO', '', '6000001235', 'CREMA DEMO 20G X 1', [['6000001235', '0001']], dia(2), ''],
  ['2202609041', 'M:2202609041', 3, 'Inactivo', 'ACONDICIONADO', '', '6000001235', 'CREMA DEMO 20G X 1', [['6000001235', '0001']], dia(9), ''],
  ['2202609042', 'M:2202609042', 1, 'Cancelado', 'FABRICACIÓN', '', '5000001233', 'CREMA DEMO 20G GRANEL', [['5000001233', '0001']], dia(3), ''],
  ['2202609043', 'M:2202609043', 6, 'Autorizado', 'FABRICACIÓN', '', '5000001233', 'CREMA DEMO 20G GRANEL', [['5000001233', '0001']], dia(6), ''],
  ['', '', 1, 'Solicitud Rechazada', 'ACONDICIONADO', '', '6000001236', 'CREMA DEMO 20G X 2', [['6000001236', '0001']], dia(12), '1202605999'],
  ['', '', 1, 'Solicitud Aprobada', 'ENVASE', '', '5000001237', 'CREMA DEMO 40G TUB', [], dia(13), '1202605998'],
];

const DETALLE = [
  { codigo: '2202609013', version: 8, etapa: 'FABRICACIÓN', estado: 'Autorizado', planta: 'P2', fechaAutorizacion: '10/12/2026', codigoPorDefecto: '3000123', descripcion: 'PRODUCTO PRUEBA 500MG TAB GRANEL',
    seccion: 'SOLIDOS', observacion: '20261205XX F2\n26-900-CC/X.Prueba/2026-12-01;Cambio de equipo de demostracion;proceso;moderado' },
  { codigo: '2202609013', version: 9, etapa: 'FABRICACIÓN', estado: 'Ingresado', planta: 'P2', fechaAutorizacion: '', codigoPorDefecto: '3000123', produccionEstado: 'Enviado',
    seccion: 'SOLIDOS', observacion: '20261226XX F2\nPENDIENTE 26-901-CC\n26-900-CC/X.Prueba/2026-12-01;Cambio de equipo de demostracion;proceso;moderado' },
  { codigo: '2202609020', version: 3, etapa: 'ENVASE', estado: 'Autorizado', planta: 'P1', fechaAutorizacion: '05/12/2026', codigoPorDefecto: '6000003412' },
  { codigo: '2202609021', version: 2, etapa: 'ACONDICIONADO', estado: 'Autorizado', planta: 'P1', fechaAutorizacion: '06/12/2026', codigoPorDefecto: '6000003412' },
  { codigo: '2202609021', version: 3, etapa: 'ACONDICIONADO', estado: 'Ingresado', planta: 'P1', codigoPorDefecto: '6000003412' },
  { codigo: '2202609030', version: 4, etapa: 'FABRICACIÓN', estado: 'Autorizado', planta: 'P2', fechaAutorizacion: '01/12/2026', codigoPorDefecto: '6000009999' },
  { codigo: '2202609031', version: 2, etapa: 'FABRICACIÓN', estado: 'Autorizado', planta: 'P2', fechaAutorizacion: '02/12/2026', codigoPorDefecto: '6000009999' },
  { codigo: '2202609040', version: 5, etapa: 'ENVASE', estado: 'Suspendido', planta: 'P1', codigoPorDefecto: '5000001234', seccion: 'SEMISOLIDOS', observacion: 'SE SUSPENDE POR 26-902-CC' },
  { codigo: '2202609041', version: 3, etapa: 'ACONDICIONADO', estado: 'Inactivo', planta: 'P1', codigoPorDefecto: '6000001235' },
  { codigo: '2202609043', version: 6, etapa: 'FABRICACIÓN', estado: 'Autorizado', planta: 'P1', fechaAutorizacion: '07/12/2026', codigoPorDefecto: '5000001233', seccion: 'SEMISOLIDOS',
    observacion: '20261207XX F1\n26-902-CC/X.Prueba/2026-12-02;Cambio de demostracion;proceso;menor' },
];

const OPS = [
  { orden: '2100032380', centro: '1021', material: '3000123', desc: 'PRODUCTO PRUEBA 500MG TAB GRANEL', clase: 'ZP01', inicio: '2027-01-02', fin: '2027-01-03', lote: '2100886', rmd: '2202609013' },
  { orden: '2100032381', centro: '1020', material: '6000003412', desc: 'PRODUCTO PRUEBA 500MG TAB X 100', clase: 'ZP02', inicio: '2027-01-04', fin: '2027-01-05', lote: 'L2611A', rmd: '' },
];

// [código, solicitud, versión, etapa, planta, estado del flujo, jefe, gerente, envío al jefe, devuelto, devuelto por, motivo]
const FLUJO = [
  ['2202609013', '', 9, 'FABRICACIÓN', 'P2', 'Enviado al Jefe', 'JPEREZ', 'GLOPEZ', '2026-12-28T15:00:00Z', '', '', ''],
  ['2202609021', '', 3, 'ACONDICIONADO', 'P1', 'Devuelto (Jefe)', 'JPEREZ', '', '2026-12-20T15:00:00Z', '2026-12-22T15:00:00Z', 'MGUERRERON', 'Falta el paso de verificación de lote'],
];

/** Filas para rmd_dashboard_kv. `generado`: fecha de la sincronización (por defecto, hace una hora). */
export function kvDePrueba({ generado = new Date(Date.now() - 3600 * 1000).toISOString() } = {}) {
  return [
    { key: 'val_rmd_preciso', value: gz({ generado, origen: 'sap', filas: FILAS }), updated_at: generado },
    { key: 'val_rmd_autorizados_detalle', value: gz(DETALLE), updated_at: generado },
    { key: 'val_op_sap', value: gz({ generado, desde: '2026-12-30', hasta: '2027-01-13', ops: OPS }), updated_at: generado },
    { key: 'val_flujo_produccion', value: { v: 1, generado, items: FLUJO }, updated_at: generado },
  ];
}
