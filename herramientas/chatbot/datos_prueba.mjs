// Datos de SAP de prueba (ficticios) con la misma forma que guarda Status RMD en rmd_dashboard_kv: maestro preciso,
// detalle del Exportado, órdenes de producción y flujo de aprobación. Los comprimidos van como { __gz: base64 }.
// kvDePrueba: pocos RMD con cada caso, para las pruebas. kvDeDemostracion: muchos RMD inventados, para ver el explorador
// lleno y medir tiempos.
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
  // En el flujo de aprobación: aprobado por Producción (falta autorizarlo) y uno nuevo que aún no se envía.
  ['2202609050', 'M:2202609050', 1, 'Autorizado', 'ENVASE', '', '5000001300', 'GEL DEMO 30G TUB', [['5000001300', '0001']], dia(1), ''],
  ['2202609050', 'M:2202609050', 2, 'Ingresado', 'ENVASE', '', '5000001300', 'GEL DEMO 30G TUB', [['5000001300', '0001']], dia(19), ''],
  ['2202609051', 'M:2202609051', 1, 'Ingresado', 'ACONDICIONADO', '', '6000001301', 'GEL DEMO 30G X 1', [['6000001301', '0001']], dia(28), ''],
  ['', '', 1, 'Solicitud Rechazada', 'ACONDICIONADO', '', '6000001236', 'CREMA DEMO 20G X 2', [['6000001236', '0001']], dia(12), '1202605999'],
  ['', '', 1, 'Solicitud Aprobada', 'ENVASE', '', '5000001237', 'CREMA DEMO 40G TUB', [], dia(13), '1202605998'],
];

const DETALLE = [
  { codigo: '2202609013', version: 8, etapa: 'FABRICACIÓN', estado: 'Autorizado', planta: 'P2', fechaAutorizacion: '10/12/2026', codigoPorDefecto: '3000123', descripcion: 'PRODUCTO PRUEBA 500MG TAB GRANEL',
    seccion: 'SOLIDOS', observacion: '20261205XX-F2\n26-900-CC/X.Prueba/2026-12-01;Cambio de equipo de demostracion;proceso;moderado' },
  { codigo: '2202609013', version: 9, etapa: 'FABRICACIÓN', estado: 'Ingresado', planta: 'P2', fechaAutorizacion: '', codigoPorDefecto: '3000123', produccionEstado: 'ENVIADO',
    seccion: 'SOLIDOS', observacion: '20261226XX-F2\nPENDIENTE 26-901-CC\n26-900-CC/X.Prueba/2026-12-01;Cambio de equipo de demostracion;proceso;moderado' },
  { codigo: '2202609020', version: 3, etapa: 'ENVASE', estado: 'Autorizado', planta: 'P1', fechaAutorizacion: '05/12/2026', codigoPorDefecto: '6000003412' },
  { codigo: '2202609021', version: 2, etapa: 'ACONDICIONADO', estado: 'Autorizado', planta: 'P1', fechaAutorizacion: '06/12/2026', codigoPorDefecto: '6000003412' },
  { codigo: '2202609021', version: 3, etapa: 'ACONDICIONADO', estado: 'Ingresado', planta: 'P1', codigoPorDefecto: '6000003412', produccionEstado: 'RECHAZADO' },
  { codigo: '2202609030', version: 4, etapa: 'FABRICACIÓN', estado: 'Autorizado', planta: 'P2', fechaAutorizacion: '01/12/2026', codigoPorDefecto: '6000009999' },
  { codigo: '2202609031', version: 2, etapa: 'FABRICACIÓN', estado: 'Autorizado', planta: 'P2', fechaAutorizacion: '02/12/2026', codigoPorDefecto: '6000009999' },
  { codigo: '2202609040', version: 5, etapa: 'ENVASE', estado: 'Suspendido', planta: 'P1', codigoPorDefecto: '5000001234', seccion: 'SEMISOLIDOS', observacion: 'SE SUSPENDE POR 26-902-CC' },
  { codigo: '2202609041', version: 3, etapa: 'ACONDICIONADO', estado: 'Inactivo', planta: 'P1', codigoPorDefecto: '6000001235' },
  { codigo: '2202609043', version: 6, etapa: 'FABRICACIÓN', estado: 'Autorizado', planta: 'P1', fechaAutorizacion: '07/12/2026', codigoPorDefecto: '5000001233', seccion: 'SEMISOLIDOS',
    observacion: '20261207XX-F1\n26-902-CC/X.Prueba/2026-12-02;Cambio de demostracion;proceso;menor' },
  { codigo: '2202609050', version: 1, etapa: 'ENVASE', estado: 'Autorizado', planta: 'P1', fechaAutorizacion: '03/11/2026', codigoPorDefecto: '5000001300', seccion: 'SEMISOLIDOS' },
  { codigo: '2202609050', version: 2, etapa: 'ENVASE', estado: 'Ingresado', planta: 'P1', codigoPorDefecto: '5000001300', seccion: 'SEMISOLIDOS', produccionEstado: 'APROBADO',
    observacion: '20261219XX-F3\n26-903-CC/X.Prueba/2026-12-15;Cambio de demostracion;proceso;menor' },
  { codigo: '2202609051', version: 1, etapa: 'ACONDICIONADO', estado: 'Ingresado', planta: 'P1', codigoPorDefecto: '6000001301', produccionEstado: 'PENDIENTE' },
];

const OPS = [
  { orden: '2100032380', centro: '1021', material: '3000123', desc: 'PRODUCTO PRUEBA 500MG TAB GRANEL', clase: 'ZP01', inicio: '2027-01-02', fin: '2027-01-03', lote: '2100886', rmd: '2202609013' },
  { orden: '2100032381', centro: '1020', material: '6000003412', desc: 'PRODUCTO PRUEBA 500MG TAB X 100', clase: 'ZP02', inicio: '2027-01-04', fin: '2027-01-05', lote: 'L2611A', rmd: '' },
];

// [código, solicitud, versión, etapa, planta, Producción Estado, jefe(s), gerente(s), envío al jefe, rechazado, rechazado por, motivo]
// Como los manda el portal: nombres completos (ficticios), con « (redirigido)» o « (inactivo)» cuando corresponde.
const FLUJO = [
  ['2202609013', '', '9', 'FABRICACIÓN', 'P2', 'ENVIADO', 'JUAN CARLOS PRUEBA QUISPE', '', '2026-12-28T15:00:00Z', '', '', ''],
  ['2202609021', '', '3', 'ACONDICIONADO', 'P1', 'RECHAZADO', 'MARIA DE LOS ANGELES EJEMPLO ROJAS (redirigido)', '', '2026-12-20T15:00:00Z', '2026-12-22T15:00:00Z', 'MEJEMPLOR', 'Falta el paso de verificación de lote'],
  ['2202609050', '', '2', 'ENVASE', 'P1', 'APROBADO', 'ANA LUCIA MUESTRA RIOS', 'LUIS ALBERTO ENSAYO TORRES', '2026-12-21T15:00:00Z', '', '', ''],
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

// ---------------------------------------------------------------- demostración

// [nombre, dosis y forma, sección, planta, presentaciones de envase, presentaciones de acondicionado, ¿recubrimiento?, ¿inspección?]
const PRODUCTOS = [
  ['PARACETAMOL', '500 MG TAB', 'SOLIDOS', 'P2', ['BLISTER X 10'], ['X 100', 'X 20', 'X 10']],
  ['PARACETAMOL', '120 MG/5 ML JBE', 'LIQUIDOS', 'P2', ['FCO 60 ML', 'FCO 120 ML'], ['X 60 ML', 'X 120 ML']],
  ['IBUPROFENO', '400 MG TAB REC', 'SOLIDOS', 'P2', ['BLISTER X 10'], ['X 100', 'X 30'], 1],
  ['IBUPROFENO', '100 MG/5 ML SUS', 'LIQUIDOS', 'P2', ['FCO 60 ML'], ['X 60 ML']],
  ['AMOXICILINA', '500mg CAP', 'BETALACTAMICOS', 'P1', ['BLI x 10'], ['CJAx100 - P1', 'CJAx50 - P1']],
  ['AMOXICILINA', '250 MG/5 ML PVO SUS', 'BETALACTAMICOS', 'P1', ['FCO 60 ML', 'FCO 100 ML'], ['X 60 ML', 'X 100 ML']],
  ['CEFALEXINA', '500mg CAP', 'CEFALOSPORINICOS', 'P1', ['BLI x 10'], ['CJAx100 - P1']],
  ['DICLOFENACO', '1 % GEL', 'SEMISOLIDOS', 'P1', ['TUB 30 G', 'TUB 50 G'], ['X 30 G', 'X 50 G']],
  ['CLOTRIMAZOL', '1 % CRM', 'SEMISOLIDOS', 'P1', ['TUB 20 G'], ['X 20 G']],
  ['CLOTRIMAZOL', '500 MG OVU', 'SEMISOLIDOS', 'P1', ['BLISTER X 1'], ['X 1']],
  ['BETAMETASONA', '0.05 % CRM', 'SEMISOLIDOS', 'P1', ['TUB 20 G', 'TUB 40 G'], ['X 20 G', 'X 40 G']],
  ['DEXAMETASONA', '4mg/2mL INY', 'INYECTABLES', 'P2', ['AMP2mL'], ['AMP2mL CJAx100', 'AMP2mL CJAx10'], 0, 1],
  ['CLORFENAMINA', '10mg/mL INY', 'INYECTABLES', 'P2', ['AMP1mL'], ['AMP1mL CJAx100'], 0, 1],
  ['TOBRAMICINA', '0.3% SOF', 'SOLUCIONES OFTALMICAS', 'P2', ['FCO5mL'], ['FCO5mL CJAx1'], 0, 1],
  ['LORATADINA', '10 MG TAB', 'SOLIDOS', 'P2', ['BLISTER X 10'], ['X 100', 'X 10']],
  ['LORATADINA', '5 MG/5 ML JBE', 'LIQUIDOS', 'P2', ['FCO 60 ML'], ['X 60 ML']],
  ['OMEPRAZOL', '20 MG CAP', 'SOLIDOS', 'P2', ['BLISTER X 10'], ['X 100']],
  ['NAPROXENO', '550 MG TAB REC', 'SOLIDOS', 'P2', ['BLISTER X 10'], ['X 100', 'X 20'], 1],
  ['METFORMINA', '850 MG TAB REC', 'SOLIDOS', 'P2', ['BLISTER X 10'], ['X 100'], 1],
  ['LOSARTAN', '50 MG TAB REC', 'SOLIDOS', 'P2', ['BLISTER X 10'], ['X 100', 'X 30'], 1],
  ['AMBROXOL', '30 MG/5 ML JBE', 'LIQUIDOS', 'P2', ['FCO 120 ML'], ['X 120 ML']],
  ['ALUMINIO Y MAGNESIO', 'HIDROXIDO SUS', 'LIQUIDOS', 'P2', ['FCO 150 ML', 'SOB 10 ML'], ['X 150 ML', 'X 30 SOB']],
  ['NISTATINA', '100 000 UI/ML SUS', 'LIQUIDOS', 'P2', ['GOT 12 ML'], ['X 12 ML']],
  ['OXIDO DE ZINC', '25% UNG', 'SEMISOLIDOS', 'P1', ['TUB50g'], ['TUB50g CJAx1']],
];
const JEFES = ['JUAN CARLOS PRUEBA QUISPE', 'ANA LUCIA MUESTRA RIOS', 'PEDRO MIGUEL EJEMPLO SALAS', 'ROSA ELENA DEMO CASTRO'];
const GERENTES = ['LUIS ALBERTO ENSAYO TORRES', 'CARMEN JULIA SIMULA VEGA'];
const MOTIVOS = ['Falta el paso de verificación del lote', 'El rango de temperatura no corresponde al equipo', 'Agregar el control de peso cada 30 minutos'];

/** Números al azar que siempre salen iguales con la misma semilla. */
function azar(semilla) {
  let a = semilla >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Un maestro inventado y grande. copias: cuántas veces se repite el catálogo (26 copias ≈ 4 600 RMD). */
export function kvDeDemostracion({ hoy = new Date(), copias = 1, semilla = 7 } = {}) {
  const generado = new Date(hoy.getTime() - 40 * 60 * 1000).toISOString();
  const rnd = azar(semilla), entre = (a, b) => a + Math.floor(rnd() * (b - a + 1)), uno = (l) => l[entre(0, l.length - 1)];
  const menos = (dias) => new Date(hoy.getTime() - dias * 86400000);
  const ddmm = (d) => { const s = new Date(d.getTime() - 5 * 3600000).toISOString(); return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`; };
  const iso = (d) => d.toISOString().slice(0, 10);
  const filas = [], detalle = [], flujo = [], ops = [];
  let nRmd = 0, nSemi = 0, nPt = 0, nOp = 0;
  const cc = () => `26-9${String(entre(0, 40)).padStart(2, '0')}-CC`;
  const linea = (c) => `${c}/X.Prueba/${iso(menos(entre(20, 60)))};Cambio de demostracion;proceso;moderado`;

  const master = ([desc, etapa, material, seccion, planta, recetas = [material]]) => {
    const rmd = `2299${String(++nRmd).padStart(6, '0')}`, linaje = `M:${rmd}`, n = entre(2, 7), s = rnd();
    const caso = s < 0.7 ? 'vigente' : s < 0.86 ? 'curso' : s < 0.89 ? 'nuevo' : s < 0.97 ? 'suspendido' : 'inactivo';
    const total = caso === 'nuevo' ? 1 : n;
    let dias = entre(260, 700);
    for (let v = 1; v <= total; v++) {
      const ultima = v === total, penultima = v === total - 1;
      let estado = 'Suspendido';
      if (caso === 'vigente' && ultima) estado = 'Autorizado';
      if (caso === 'curso' && penultima) estado = 'Autorizado';
      if ((caso === 'curso' || caso === 'nuevo') && ultima) estado = 'Ingresado';
      if (caso === 'inactivo' && ultima) estado = 'Inactivo';
      dias = ultima ? (estado === 'Ingresado' ? entre(1, 28) : entre(4, 150)) : Math.max(160, dias - entre(60, 140));
      const registro = menos(dias), autorizado = estado === 'Autorizado' ? menos(Math.max(0, dias - entre(2, 12))) : null;
      filas.push([rmd, linaje, v, estado, etapa, '', material, desc, recetas.map((m) => [m, '0001']), registro.getTime(), '']);
      const p = rnd();
      const prod = estado === 'Ingresado' ? (p < 0.3 ? 'PENDIENTE' : p < 0.6 ? 'ENVIADO' : p < 0.93 ? 'APROBADO' : 'RECHAZADO') : '';
      const aplicados = estado === 'Autorizado' || estado === 'Ingresado' ? [...new Set(Array.from({ length: entre(0, 2) }, cc))] : [];
      const pendiente = estado === 'Suspendido' && ultima && rnd() < 0.5 ? cc() : '';
      if (estado !== 'Inactivo' && dias < 420) {
        detalle.push({
          codigo: rmd, version: v, etapa, estado, planta, seccion, codigoPorDefecto: material, descripcion: desc, produccionEstado: prod,
          fechaAutorizacion: autorizado ? ddmm(autorizado) : '', fechaRegistro: ddmm(registro),
          observacion: [`${iso(registro).replace(/-/g, '')}XX-F${entre(1, 3)}`, ...(estado === 'Suspendido' ? [`SE SUSPENDE POR ${pendiente || (ultima ? ['MIGRACION', 'AUDITORIA', 'NC'][nRmd % 3] : 'NUEVA VERSION')}`] : []), ...aplicados.map(linea)].join('\n'),
        });
      }
      if (prod && prod !== 'PENDIENTE') {
        const envio = menos(Math.max(0.2, dias - entre(1, 3)));
        const dev = prod === 'RECHAZADO' ? new Date(Math.min(hoy.getTime() - 3600000, envio.getTime() + entre(1, 3) * 86400000)) : null;
        flujo.push([rmd, '', String(v), etapa, planta, prod, uno(JEFES), prod === 'APROBADO' ? uno(GERENTES) : '', envio.toISOString(), dev ? dev.toISOString() : '', dev ? 'XPRUEBA' : '', dev ? uno(MOTIVOS) : '']);
      }
    }
    return rmd;
  };

  for (let c = 0; c < copias; c++) {
    const suf = c ? ` L${c + 1}` : '';
    for (const [nombre, forma, seccion, planta, env, aco, rec, insp] of PRODUCTOS) {
      const granel = `5990${String(++nSemi).padStart(6, '0')}`, base = `${nombre}${suf} ${forma}`;
      master([`${base} GRANEL`, 'FABRICACIÓN', granel, seccion, planta]);
      if (rec) master([`${base} GRANEL`, 'RECUBRIMIENTO', granel, seccion, planta]);
      const semis = env.map((e) => { const m = `5990${String(++nSemi).padStart(6, '0')}`; master([`${base} ${e}`, 'ENVASE', m, seccion, planta]); return m; });
      if (insp) master([`${base} ${env[0]}`, 'INSPECCIÓN', semis[0], seccion, planta]);
      for (const a of aco) {
        const m = `6990${String(++nPt).padStart(6, '0')}`;
        const rmd = master([`${base} ${a}`, 'ACONDICIONADO', m, seccion, planta]);
        if (rnd() < 0.55 && nOp < 60) {
          const inicio = new Date(hoy.getTime() + entre(1, 12) * 86400000);
          ops.push({ orden: `2199${String(++nOp).padStart(6, '0')}`, centro: planta === 'P1' ? '1020' : '1021', material: m, desc: `${base} ${a}`, clase: 'ZP02', inicio: iso(inicio), fin: iso(inicio), lote: `29${String(10000 + nOp)}`, rmd: rnd() < 0.5 ? rmd : '' });
        }
      }
    }
  }
  return [
    { key: 'val_rmd_preciso', value: gz({ generado, origen: 'sap', filas }), updated_at: generado },
    { key: 'val_rmd_autorizados_detalle', value: gz(detalle), updated_at: generado },
    { key: 'val_op_sap', value: gz({ generado, desde: iso(hoy), hasta: iso(new Date(hoy.getTime() + 14 * 86400000)), ops }), updated_at: generado },
    { key: 'val_flujo_produccion', value: { v: 1, generado, items: flujo }, updated_at: generado },
  ];
}

/** Solicitudes inventadas en todos los estados, para ver la bandeja del analista (con el maestro de --demo). */
export function solicitudesDeMuestra() {
  const hace = (min) => new Date(Date.now() - min * 60000).toISOString();
  const web = (n) => ({ canal: 'web', contacto: `web:muestra-000${n}`, prioridad: 'normal', automatica: false, cambios: [] });
  const doc = (accion) => ({ tipo: 'documento', automatica: true, cambios: [{ accion }] });
  const enlace = (n) => `https://ejemplo.supabase.co/storage/v1/object/sign/chatbot-archivos/${n}?token=x`;
  return [
    { ...web(1), ...doc('plantilla'), creado: hace(4300), nombre: 'Turno A', area: 'Producción', resumen: 'Plantilla para Producción - RMD 2299000003 - PARACETAMOL 500 MG TAB X 100, ACONDICIONADO', rmd: '2299000003', material: '6990000001', producto: 'PARACETAMOL 500 MG TAB X 100', etapa: 'ACONDICIONADO', planta: 'LIMA',
      detalle: 'Plantilla para Producción del RMD 2299000003.', estado: 'ejecutada', ejecucion_inicio: hace(4299), ejecutado_en: hace(4298), resultado: `Plantilla para Producción del RMD 2299000003 v4. Puede descargarlo aquí (el enlace vence en 7 días):\n${enlace('plantilla.html')}` },
    { ...web(2), tipo: 'consulta', creado: hace(1700), nombre: 'Turno B', area: 'Calidad en Operaciones', resumen: 'Consulta - RMD 2299000025 - AMOXICILINA 250 MG/5 ML PVO SUS FCO 100 ML, ENVASE', rmd: '2299000025', material: '5990000014', producto: 'AMOXICILINA 250 MG/5 ML PVO SUS FCO 100 ML', etapa: 'ENVASE', planta: 'ATE',
      detalle: '¿Cuándo vuelve a estar vigente?', estado: 'resuelta', respuesta_analista: 'Está suspendido por una auditoría; se habilita con la versión nueva.' },
    { ...web(3), tipo: 'cambio', creado: hace(1500), area: 'Producción', resumen: 'Decimales 4.4.12: 2', rmd: '2299000003', material: '6990000001', producto: 'PARACETAMOL 500 MG TAB X 100', etapa: 'ACONDICIONADO', planta: 'LIMA', automatica: true, cambios: [{ accion: 'configurar_decimal', numero: '4.4.12', decimal: 2 }],
      detalle: 'RMD 2299000003 - PARACETAMOL 500 MG TAB X 100, ACONDICIONADO (vigente v4)\n- Paso 4.4.12: 2 decimales', estado: 'ejecutada', ejecucion_inicio: hace(1499), ejecutado_en: hace(1497), resultado: 'RMD 2299000003 v4 Autorizado (PARACETAMOL 500 MG TAB X 100).\n ✓ 1. configurar_decimal: 4.4.12, de 0 a 2 decimales [ok]\nActualizado en línea.' },
    { ...web(4), tipo: 'incidencia', creado: hace(1450), nombre: 'Línea 3', area: 'Producción', resumen: 'Problema del portal: no abre la receta', detalle: 'No abre la receta', estado: 'rechazada', respuesta_analista: 'Es un problema de acceso al portal: lo ve Sistemas.' },
    { ...web(5), tipo: 'cambio', creado: hace(140), nombre: 'Turno A', area: 'Producción', prioridad: 'alta', resumen: 'Habilitar para Producción 4.4.11, 4.4.13.1', rmd: null, op_lote: '2910002', producto: 'PARACETAMOL 120 MG/5 ML JBE X 120 ML', etapa: 'ACONDICIONADO', planta: 'LIMA', automatica: true, cambios: [{ accion: 'quitar_cc', numero: '4.4.11' }, { accion: 'quitar_cc', numero: '4.4.13.1' }],
      detalle: 'Lote 2910002, ACONDICIONADO\n- Pasos 4.4.11 y 4.4.13.1: que los registre Producción (se quita la casilla Estado CC)', estado: 'revisar', ejecucion_inicio: hace(139), ejecutado_en: hace(137),
      resultado: 'RMD 2299000010 v7 Autorizado (PARACETAMOL 120 MG/5 ML JBE X 120 ML), lote 2910002.\nNo se pudo aplicar solo:\n ✗ 1. quitar_cc: no existe el paso 4.4.13.1 en ese RMD [error]' },
    { ...web(6), tipo: 'cambio', creado: hace(52), nombre: 'Turno noche', area: 'Producción', resumen: 'Decimales de PESO PROMEDIO: 1', rmd: '2299000007', producto: '', etapa: 'ENVASE', detalle: 'RMD 2299000007, ENVASE\n- Dato «PESO PROMEDIO»: 1 decimal' },
    { ...web(7), tipo: 'consulta', creado: hace(18), area: 'Producción', prioridad: 'alta', resumen: 'Consulta - lote 2910002, ENVASE', op_lote: '2910002', etapa: 'ENVASE', detalle: 'No se activa el paso de registro de resultados de la envasadora y el turno ya tiene la muestra. ¿Lo pueden habilitar?' },
    { canal: 'whatsapp', contacto: 'wa:51900000001', prioridad: 'normal', automatica: false, cambios: [], tipo: 'consulta', creado: hace(6), area: 'Calidad en Operaciones', resumen: 'Consulta: ¿Pueden enviarme el RMD vigente de la suspensión de 100 mL?', detalle: '¿Pueden enviarme el RMD vigente de la suspensión de 100 mL?' },
    { ...web(8), ...doc('pdf_master'), creado: hace(3), nombre: 'Turno B', area: 'Producción', resumen: 'PDF del master - RMD 2299000017 - IBUPROFENO 100 MG/5 ML SUS FCO 120 ML, ENVASE', rmd: '2299000017', producto: 'IBUPROFENO 100 MG/5 ML SUS FCO 120 ML', etapa: 'ENVASE', planta: 'LIMA', detalle: 'PDF del master del RMD 2299000017.', estado: 'ejecutando', ejecucion_inicio: hace(2), resultado: 'Ubiqué el RMD 2299000017. Estoy preparando el PDF.' },
    { ...web(9), ...doc('plantilla'), creado: hace(1), area: 'Producción', resumen: 'Plantilla para Producción - RMD 2299000068 - OMEPRAZOL 20 MG CAP BLISTER X 10, ENVASE', rmd: '2299000068', producto: 'OMEPRAZOL 20 MG CAP BLISTER X 10', etapa: 'ENVASE', planta: 'LIMA', detalle: 'Plantilla para Producción del RMD 2299000068.', estado: 'lista' },
  ];
}
