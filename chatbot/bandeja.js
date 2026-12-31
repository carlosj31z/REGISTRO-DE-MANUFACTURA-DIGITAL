// Bandeja del analista: lo que el asistente no resolvió solo, la respuesta a cada persona y los cambios por aprobar.
// Página: chatbot/index.html#bandeja (#analista=<clave> guarda la clave en el equipo). API: api/chatbot.js, acciones
// bandeja, actualizar y diagnostico. Piezas comunes: comun.js.
(() => {
  'use strict';

  const {
    $, leer, guardar, el, boton, ico, tesela, pc, esPc, pedirApi, oracion, enPlanta, junto, hora, dia, dura, separar, descargar, aviso, quitarAviso, avisoCorto, copiar,
    menu, hayMenu, cerrarMenu, pila, abrirHoja, cerrarHoja, segmentos, selectorTema, avisaEquipo, interruptorAvisos, confirmar, estado, titulo, giro,
  } = Comun;

  let clave = leer('chatbotClaveAnalista');
  const ancla = new URLSearchParams(location.hash.slice(1));
  if (ancla.get('analista')) { clave = ancla.get('analista').trim(); guardar('chatbotClaveAnalista', clave); }
  history.replaceState({ nivel: 0 }, '', `${location.pathname}#bandeja`);
  const api = (cuerpo) => pedirApi(cuerpo, { limite: 30000, cabeceras: { 'x-clave-analista': clave } });

  // ---------------------------------------------------------------- las solicitudes y cómo se nombran

  const PENDIENTES = ['nueva', 'revisar'];
  const GRUPOS = { pendientes: ['Por atender', PENDIENTES], sap: ['En curso', ['lista', 'ejecutando', 'corregir']], cerradas: ['Cerradas', ['ejecutada', 'resuelta', 'rechazada', 'cancelada']] };
  const ESTADO = {
    nueva: ['Por atender', 'alerta'], revisar: ['No se pudo aplicar sola', 'alerta'], corregir: ['Espera un dato de quien pidió', ''], lista: ['En cola para SAP', 'curso'], ejecutando: ['En SAP', 'curso'],
    ejecutada: ['Terminada', 'ok'], resuelta: ['Atendida', 'ok'], rechazada: ['Rechazada', 'error'], cancelada: ['Cancelada', ''],
  };
  const DOCUMENTOS = { plantilla: 'Plantilla para Producción', pdf_master: 'PDF del master', estado_rmd: 'Estado en SAP', revisar_paso: 'Revisión del paso' };
  const RAPIDAS = [
    ['Ya está aplicado', 'Listo, el cambio ya está aplicado. Actualice la pantalla del RMD, por favor.'],
    ['En actualización', 'Esa presentación tiene una versión Ingresada en actualización; la plantilla se entrega cuando se autorice.'],
    ['Faltan datos', 'Para atenderlo necesito el número del paso y el lote, por favor.'],
    ['Va por control de cambio', 'Ese cambio modifica el contenido del RMD: se hace con un borrador o un control de cambio.'],
  ];
  const MAXIMO = 200; // las que entrega la API

  let todas = [], grupo = leer('chatbotBandejaVista', 'pendientes'), elegida = 0, cargadaEn = 0, falla = '', cargando = false;
  if (!GRUPOS[grupo]) grupo = 'pendientes';
  const borradores = new Map(); // respuesta a medio escribir de cada solicitud

  const pendiente = (s) => PENDIENTES.includes(s.estado);
  const buscarId = (id) => todas.find((s) => s.id === id);
  const plano = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const nombreDe = (s) => DOCUMENTOS[((s.cambios || [])[0] || {}).accion] || (s.tipo === 'cambio' ? s.resumen : String(s.resumen || '').split(/ - (?:RMD|lote|material) |: /)[0]) || 'Solicitud';
  const contacto = (s) => (s.canal === 'whatsapp' ? s.contacto.replace(/^wa:/, '+') : '');
  const quien = (s) => junto(s.nombre, s.area) || contacto(s) || 'Sin nombre';
  const donde = (s) => s.producto || (s.op_lote ? `Lote ${s.op_lote}` : s.material ? `Material ${s.material}` : s.rmd ? `RMD ${s.rmd}` : '');
  /** Lo último que escribió quien pidió, si el analista aún no le contesta. */
  const contesto = (s) => { const u = !s.respuesta_analista && (s.hilo || []).at(-1); return u && !u.analista ? u : null; };
  const preguntas = (s) => ['consulta', 'incidencia'].includes(s.tipo);

  /** Cuánto lleva esperando lo pendiente; la hora de lo demás (el día ya está en el título del grupo). */
  function cuando(s) {
    const min = Math.floor((Date.now() - Date.parse(s.creado)) / 60000);
    if (!pendiente(s) || min >= 1440) return hora(s.creado);
    return min < 1 ? 'ahora' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h`;
  }

  /** Cada cambio que aplicaría el ejecutor: [paso, qué cambia]. */
  function cambioTexto(c) {
    const cita = (nombre, orden) => junto(nombre && `«${nombre}»`, orden && `n.º ${orden}`);
    const paso = c.numero || junto(c.lista, cita(c.paso, c.orden_paso));
    if (c.accion === 'quitar_cc') return [paso, 'Lo registra Producción (se quita Estado CC)'];
    if (c.accion === 'configurar_decimal') return [paso, `${c.decimal} ${Number(c.decimal) === 1 ? 'decimal' : 'decimales'}`];
    return [paso, c.sin_predecesor ? 'Sin predecesor' : `Depende de ${c.predecesor_numero || junto(c.predecesor_lista, cita(c.predecesor, c.predecesor_orden))}`];
  }
  /** El resultado del ejecutor («✗ 1. quitar_cc: no existe el paso [error]») sin el nombre interno de cada acción. */
  const sinTecnicismos = (t) => String(t || '').replace(/^ *([✓✗]) \d+\. [\w_]+: /gm, '$1 ').replace(/ \[(?:ok|error)\]$/gm, '');
  const cambiosDe = (s) => (DOCUMENTOS[((s.cambios || [])[0] || {}).accion] ? [] : (s.cambios || []).map(cambioTexto));

  // ---------------------------------------------------------------- lista

  const cuerpo = el('div', 'vista-cuerpo resultados'), subtitulo = el('span', 'lector');
  const buscar = el('input', { type: 'search', placeholder: 'Número, RMD, lote, persona o texto', 'aria-label': 'Buscar solicitudes', enterkeyhint: 'search', autocomplete: 'off', oninput: () => pintarLista() });
  const quitar = boton({ class: 'limpiar', 'aria-label': 'Borrar la búsqueda', hidden: true, onclick: () => { buscar.value = ''; pintarLista(); buscar.focus(); } }, ico('x'));
  const seg = segmentos(el('div', ''), Object.entries(GRUPOS).map(([k, [nombre]]) => [k, nombre]), grupo, (k) => { grupo = k; guardar('chatbotBandejaVista', k); cuerpo.scrollTop = 0; pintarLista(); }, { rol: 'tab', etiqueta: 'Solicitudes' });
  const cuentas = [...seg.nodo.children].map((b) => { const c = el('b'); b.append(c); return c; });
  seg.nodo.firstChild.dataset.pendientes = '';
  const mas = boton({ class: 'ib', 'aria-label': 'Más opciones', 'aria-haspopup': 'menu', onclick: () => menu(mas, [
    { titulo: 'Ajustes y diagnóstico', ico: 'faq', hacer: abrirAjustes },
    { titulo: 'Copiar enlace directo', detalle: 'Abre la bandeja sin escribir la clave', ico: 'copiar', hacer: copiarEnlace },
    { titulo: 'Abrir el asistente', ico: 'consulta', hacer: () => window.open('/asistente', '_blank', 'noopener') },
  ]) }, ico('puntos'));
  $('lista').append(el('div', 'vista bandeja', el('div', 'vista-cab',
    el('div', 'bandeja-cab', el('h1', '', 'Bandeja'), boton({ class: 'ib', 'aria-label': 'Actualizar', title: 'Actualizar', onclick: () => cargar() }, ico('sincronizar')), mas),
    el('label', 'buscador', ico('lupa'), buscar, quitar), seg.nodo, subtitulo), cuerpo));
  cuerpo.addEventListener('scroll', () => cuerpo.parentElement.classList.toggle('desplazada', cuerpo.scrollTop > 2), { passive: true });

  function filaSolicitud(s) {
    const [texto, tono] = ESTADO[s.estado] || [s.estado, ''];
    return boton({ class: 'fila', 'data-id': s.id, 'aria-current': esPc() && s.id === elegida && 'true', onclick: () => abrir(s.id) },
      el('span', 'fila-cuerpo', el('span', 'fila-titulo', preguntas(s) ? junto(nombreDe(s), donde(s)) : nombreDe(s)), el('span', 'fila-sub', contesto(s) ? contesto(s).texto : preguntas(s) ? s.detalle : junto(donde(s), oracion(s.etapa))),
        // En «Por atender» el estado ya lo dice la pestaña: solo se nombra lo que SAP no pudo aplicar.
        grupo === 'pendientes' && !buscar.value.trim() && s.estado === 'nueva' && !contesto(s) && !s.respuesta_analista ? el('span', 'fila-sub', quien(s))
          : el('span', 'fila-pie', pendiente(s) && contesto(s) ? estado('Le contestó', 'curso') : s.estado === 'nueva' && s.respuesta_analista ? estado('Espera respuesta', '') : estado(texto, tono), el('span', '', `· ${quien(s)}`))),
      el('span', 'fila-hora', cuando(s)), ico('galon', 'galon'));
  }

  let firmaLista = '';
  function pintarLista() {
    const q = plano(buscar.value).replace(/^#/, '').trim();
    quitar.hidden = !buscar.value; seg.nodo.hidden = Boolean(q);
    Object.values(GRUPOS).forEach(([, estados], i) => { const n = todas.filter((s) => estados.includes(s.estado)).length; cuentas[i].textContent = n && i < 2 ? n : ''; cuentas[i].hidden = !n || i > 1; });
    const porAtender = todas.filter(pendiente).length;
    document.title = porAtender ? `(${porAtender}) Bandeja RMD` : 'Bandeja RMD';
    const lista = todas.filter((s) => (q ? String(s.id) === q || plano([nombreDe(s), s.resumen, s.detalle, s.rmd, s.op_lote, s.material, s.producto, s.etapa, s.resultado, s.respuesta_analista, ...(s.hilo || []).map((h) => h.texto), quien(s), contacto(s)].join(' ')).includes(q)
      : GRUPOS[grupo][1].includes(s.estado)));
    // Se rehace solo si cambió algo a la vista: rehacerla cortaría un toque o el foco del teclado.
    const firma = JSON.stringify([grupo, q, falla && !cargadaEn, elegida * esPc(), lista.map((s) => [s.id, s.estado, cuando(s), s.respuesta_analista, (s.hilo || []).length])]);
    if (firma === firmaLista) return;
    firmaLista = firma;
    if (!lista.length) {
      const [icono, t, d] = q ? ['lupa', 'Sin resultados', 'Ninguna de las últimas solicitudes coincide.'] : falla && !cargadaEn ? ['sincronizar', 'No se pudo cargar', falla]
        : grupo === 'pendientes' ? ['check', 'Nada por atender', 'Aquí llegan las consultas y lo que el asistente no pudo resolver solo.'] : ['bandeja', 'Sin solicitudes', grupo === 'sap' ? 'Nada en cola ni ejecutándose en SAP.' : 'Todavía no se cerró ninguna.'];
      return cuerpo.replaceChildren(el('div', 'vacio', ico(icono), el('strong', '', t), el('span', '', d), falla && !cargadaEn && boton({ class: 'btn', onclick: () => cargar() }, 'Reintentar')));
    }
    const grupos = new Map();
    for (const s of lista) { const t = !q && grupo === 'pendientes' && s.prioridad === 'alta' ? 'Prioridad alta' : dia(s.creado); if (!grupos.has(t)) grupos.set(t, []); grupos.get(t).push(s); }
    const foco = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.id : '', y = cuerpo.scrollTop;
    cuerpo.replaceChildren(...[...grupos].sort((a, b) => Number(b[0] === 'Prioridad alta') - Number(a[0] === 'Prioridad alta')).flatMap(([t, l]) => [titulo(t), el('div', 'grupo', l.map(filaSolicitud))]),
      ...(todas.length >= MAXIMO ? [el('p', 'pie-lista', `Se muestran las últimas ${MAXIMO} solicitudes.`)] : []));
    cuerpo.scrollTop = y;
    if (foco) { const f = cuerpo.querySelector(`[data-id="${foco}"]`); if (f) f.focus({ preventScroll: true }); }
  }
  cuerpo.addEventListener('keydown', (ev) => {
    const paso = { ArrowDown: 1, ArrowUp: -1 }[ev.key], filas = [...cuerpo.querySelectorAll('.fila[data-id]')], i = filas.indexOf(document.activeElement);
    if (!paso || i < 0) return;
    ev.preventDefault();
    const f = filas[Math.min(filas.length - 1, Math.max(0, i + paso))];
    f.focus(); if (esPc()) abrir(Number(f.dataset.id));
  });

  // ---------------------------------------------------------------- detalle

  let abierta = null; // { id, nodo, pintar }: la que se ve en la hoja (celular) o a la derecha (PC)

  function crearDetalle(id) {
    const zona = el('div', 'vista-cuerpo'), sol = el('div', 'sol'), enSap = el('div', '');
    const nodo = el('div', 'vista', el('div', 'vista-cab', el('div', 'hoja-barra', el('h2', '', `Solicitud #${id}`), boton({ class: 'texto-btn listo', onclick: () => cerrarDetalle() }, 'Listo'))), zona);
    zona.append(sol);
    zona.addEventListener('scroll', () => nodo.classList.toggle('desplazada', zona.scrollTop > 2), { passive: true });

    const texto = el('textarea', { rows: 1, 'aria-label': 'Respuesta', maxlength: 1500 });
    texto.value = borradores.get(id) || '';
    const enviar = boton({ class: 'enviar', 'aria-label': 'Responder y dejar abierta', title: 'Responder y dejar abierta', onclick: () => responder() }, ico('subir'));
    const rapidas = el('div', { class: 'situaciones', 'aria-label': 'Respuestas rápidas' }, RAPIDAS.map(([t, r]) => boton({ class: 'chip', onclick: () => { texto.value = r; alEscribir(); if (esPc()) texto.focus(); } }, t)));
    const acciones = el('div', 'seg-acc');
    const pie = el('div', 'contestar', rapidas, el('div', 'redactor', el('div', 'campo', texto, enviar)), acciones);
    nodo.append(pie);
    const alEscribir = () => {
      texto.style.height = 'auto'; texto.style.height = `${Math.min(texto.scrollHeight, 136)}px`;
      enviar.toggleAttribute('data-vacio', !texto.value.trim());
      if (texto.value.trim()) borradores.set(id, texto.value); else borradores.delete(id);
      pintarAcciones();
    };
    texto.addEventListener('input', alEscribir);
    texto.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey) && texto.value.trim()) { ev.preventDefault(); if (pendiente(buscarId(id))) cerrar(); else responder(); } });

    async function actuar(cambio, dicho, { sigue = false } = {}) {
      pie.inert = true;
      try {
        const { solicitud } = await api({ accion: 'actualizar', id, analista: leer('chatbotNombreAnalista'), ...cambio });
        const i = todas.findIndex((s) => s.id === id);
        if (i >= 0) todas[i] = solicitud;
        borradores.delete(id); texto.value = ''; alEscribir();
        avisoCorto(dicho);
        if (sigue) siguiente(id);
        pintarLista(); pintar();
      } catch (e) {
        if (e.status === 401) return pedirClave('La clave de analista cambió.');
        aviso({ icono: 'alerta', color: 'var(--error)', titulo: 'No se guardó', texto: e.message });
      } finally { pie.inert = false; }
    }
    const escrito = () => texto.value.trim();
    const responder = () => { if (escrito()) actuar({ respuesta: escrito() }, 'Respuesta enviada'); };
    const cerrar = () => actuar({ estado: 'resuelta', respuesta: escrito() }, escrito() ? 'Respondida y cerrada' : 'Marcada como atendida', { sigue: true });
    const rechazar = () => actuar({ estado: 'rechazada', respuesta: escrito() || 'Rechazada por Documentación Técnica.' }, 'Rechazada', { sigue: true });
    async function aplicar(s) {
      const lista = cambiosDe(s);
      if (lista.length && !await confirmar({
        titulo: s.estado === 'revisar' ? '¿Reintentar en SAP?' : '¿Aplicar en SAP?', si: s.estado === 'revisar' ? 'Reintentar' : 'Aplicar',
        texto: `${s.rmd ? `RMD ${s.rmd}` : junto(donde(s), oracion(s.etapa))}. ${lista.map(([p, q]) => `${p}: ${q.replace(/^./, (c) => c.toLowerCase())}`).join('; ')}. También se actualiza el RMD en línea.`,
      })) return;
      actuar({ estado: 'lista', ...(escrito() && { respuesta: escrito() }) }, 'En cola para SAP');
    }

    function pintarAcciones() {
      const s = buscarId(id); if (!s) return;
      const t = Boolean(escrito());
      rapidas.hidden = !pendiente(s) || (t && !RAPIDAS.some(([, r]) => r === escrito()));
      const b = (clase, nombre, hacer) => boton({ class: `btn ${clase}`, onclick: hacer }, nombre);
      const solo = s.automatica && pendiente(s);
      acciones.replaceChildren(...[
        pendiente(s) && b(solo || !t ? 'gris' : 'lleno', t ? 'Responder y cerrar' : 'Atendida', cerrar),
        pendiente(s) && b('gris', 'Rechazar', rechazar),
        solo && b(t ? '' : 'lleno', s.estado === 'revisar' ? 'Reintentar en SAP' : 'Aplicar en SAP', () => aplicar(s)),
        ['resuelta', 'rechazada'].includes(s.estado) && b('gris', 'Volver a abrir', () => actuar({ estado: 'nueva' }, 'Abierta otra vez')),
      ].filter(Boolean));
    }

    let firma = '', buscado = '';
    /** El o los RMD de los que se habla, como están hoy en SAP. */
    async function traerRmd(s) {
      const que = s.rmd || s.op_lote || s.material || s.producto || '';
      if (!que || que === buscado) return;
      buscado = que;
      try {
        const r = await pedirApi({ accion: 'explorar', texto: que, limite: 5 }, { limite: 15000 });
        const l = r.sinDatos || r.parecidos ? [] : r.grupos.flatMap((g) => g.items).filter((x) => x.rmd);
        if (l.length) {
          enSap.replaceChildren(titulo(l.length > 1 ? 'RMD relacionados' : 'Hoy en SAP'), el('div', 'grupo', l.map((x) => el('a', { class: 'fila', href: `/asistente#rmd=${encodeURIComponent(x.rmd)}`, target: '_blank', rel: 'noopener' },
            el('span', 'fila-cuerpo', el('span', 'fila-titulo', x.titulo), el('span', 'fila-sub', junto(oracion(x.etapa), `RMD ${x.rmd}`, enPlanta(x.planta))), x.etiqueta && estado(x.etiqueta, x.tono)), ico('galon', 'galon')))));
        }
      } catch { buscado = ''; }
    }

    function pintar() {
      const s = buscarId(id);
      if (!s) return;
      const nueva = JSON.stringify(s);
      if (nueva === firma) return;
      firma = nueva;
      const [et, tono] = ESTADO[s.estado] || [s.estado, ''], lista = cambiosDe(s), r = separar(sinTecnicismos(s.resultado));
      const turnos = [...(s.hilo || []), ...(s.respuesta_analista ? [{ analista: true, texto: s.respuesta_analista }] : [])];
      const dato = (k, v) => v && el('div', 'dato', el('dt', '', k), el('dd', '', v));
      const tiempo = s.ejecucion_inicio && s.ejecutado_en ? `${dura(Date.parse(s.ejecutado_en) - Date.parse(s.ejecucion_inicio))} en SAP, ${dura(Date.parse(s.ejecutado_en) - Date.parse(s.creado))} en total` : '';
      // El detalle de un documento o de un cambio repite lo que ya se ve en los datos y en los cambios.
      const detalle = DOCUMENTOS[((s.cambios || [])[0] || {}).accion] || (lista.length && s.canal !== 'whatsapp') ? '' : s.detalle;
      sol.replaceChildren(...[
        el('div', 'ficha-cab', el('span', 'donde', el('b', '', `Solicitud #${id} · `), junto(s.canal === 'whatsapp' ? 'WhatsApp' : 'Chat web', `${dia(s.creado)} ${hora(s.creado)}`)), el('h2', '', nombreDe(s)),
          el('div', 'ficha-cod', estado(et, tono), s.prioridad === 'alta' && pendiente(s) && estado('Prioridad alta', 'error'))),
        detalle && titulo(preguntas(s) ? 'Lo que escribió' : 'Detalle'), detalle && el('div', 'grupo', el('p', 'texto-largo', detalle)),
        lista.length && titulo(lista.length > 1 ? 'Cambios pedidos' : 'Cambio pedido'), lista.length && el('div', 'grupo', el('dl', 'datos', lista.map(([p, q]) => dato(/^\d/.test(p) ? `Paso ${p}` : p, q)))),
        s.resultado && titulo('Resultado en SAP'), s.resultado && el('div', 'grupo', el('p', 'texto-largo', r.texto), r.enlaces.length > 0 && el('div', 'seg-acc', r.enlaces.map((e, i) => descargar(e, r.enlaces.length > 1 ? `Descargar ${i + 1}` : 'Descargar')))),
        turnos.length && titulo('Conversación'), turnos.length && el('div', 'dichos', turnos.map((h) => el('div', { class: `burbuja ${h.analista ? 'yo' : 'bot'}`, title: h.cuando }, h.texto))),
        titulo('Datos'), el('div', 'grupo', el('dl', 'datos', dato('Pidió', quien(s)), dato('Teléfono', s.nombre || s.area ? contacto(s) : ''), dato('Producto', s.producto), dato('Etapa', oracion(s.etapa)), dato('RMD', s.rmd), dato('Material', s.material),
          dato('Lote u orden', s.op_lote), dato('Planta', s.planta), dato('Aprobó', s.aprobado_por), dato('Tiempo', tiempo))),
        enSap,
      ].filter(Boolean));
      texto.placeholder = s.nombre ? `Responder a ${s.nombre.length > 24 ? s.nombre.split(' ')[0] : s.nombre}…` : 'Escribir una respuesta…';
      pintarAcciones();
      traerRmd(s);
    }
    pintar();
    requestAnimationFrame(alEscribir);
    return { id, nodo, pintar };
  }

  function abrir(id) {
    elegida = id; quitarAviso(id);
    if (abierta && abierta.id === id) return;
    const d = crearDetalle(id);
    abierta = d;
    if (esPc()) { $('detalle').replaceChildren(d.nodo); pintarLista(); }
    else abrirHoja(d.nodo, { etiqueta: `Solicitud #${id}`, alSalir: () => { if (abierta === d) abierta = null; } });
  }
  function cerrarDetalle() { const c = pila.at(-1); if (c) cerrarHoja(c); }

  /** Al cerrar una: en la PC se pasa a la que sigue por atender; en el celular se vuelve a la lista. */
  function siguiente(id) {
    if (!esPc()) return cerrarDetalle();
    const filas = [...cuerpo.querySelectorAll('.fila[data-id]')].map((f) => Number(f.dataset.id)), i = filas.indexOf(id);
    const otra = [...filas.slice(i + 1), ...filas.slice(0, Math.max(0, i)).reverse()].find((x) => x !== id && buscarId(x) && pendiente(buscarId(x)));
    if (grupo === 'pendientes' && otra) abrir(otra);
  }

  /** En la PC, a la derecha siempre hay algo: la elegida, la primera por atender o que no queda nada. */
  function completarDetalle() {
    if (!esPc() || abierta) return;
    const primera = cuerpo.querySelector('.fila[data-id]');
    if (primera) return abrir(Number(primera.dataset.id));
    $('detalle').replaceChildren(el('div', 'vista', el('div', { class: 'vacio', style: 'margin:auto' }, ico('bandeja'), el('strong', '', 'Todo al día'), el('span', '', 'Cuando llegue una solicitud se abre aquí.'),
      boton({ class: 'btn', onclick: abrirAjustes }, 'Ver el diagnóstico'))));
  }

  // ---------------------------------------------------------------- ajustes y diagnóstico

  const fecha = (t) => new Date(t).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short', hour12: false });
  const CUENTA = { nueva: 'por atender', revisar: 'sin aplicar', corregir: 'esperan un dato', lista: 'en cola', ejecutando: 'en SAP', ejecutada: 'terminadas', resuelta: 'atendidas', rechazada: 'rechazadas', cancelada: 'canceladas' };
  const segundos = (n) => (n === null || n === undefined ? 'sin datos' : dura(n * 1000));
  function filasDiagnostico(g) {
    const n = (x) => x.toLocaleString('es-PE'), d = g.datos, viejos = d && !d.enVivo && d.horas > 72, pe = Object.keys(CUENTA).filter((k) => g.semana.porEstado[k]).map((k) => `${g.semana.porEstado[k]} ${g.semana.porEstado[k] === 1 ? CUENTA[k].replace(/das$/, 'da') : CUENTA[k]}`).join(', ');
    return [
      ['Motor', `${g.motor === 'claude' ? 'Con IA' : 'Guiado, sin IA de pago'}; ${g.modo === 'automatico' ? 'aplica solo' : 'espera su aprobación'}${g.listo === false ? '. Falta ANTHROPIC_API_KEY en Vercel' : ''}`, g.listo === false],
      ['WhatsApp', g.whatsapp ? 'Conectado' : 'Sin configurar; funciona el chat web'],
      ['Ejecutor', g.ejecutor.aviso ? 'Se le avisa al instante' : 'Falta GITHUB_DISPATCH_TOKEN en Vercel: solo corre cada cierto tiempo', !g.ejecutor.aviso],
      ['Datos de SAP', d ? `${d.enVivo ? 'En vivo; última copia completa del ' : ''}${fecha(d.generado)}, hace ${d.horas < 48 ? dura(Math.round(d.horas * 60) * 60000) : `${Math.round(d.horas / 24)} días`}${viejos ? '. Conviene «Enviar a Status RMD» desde el portal' : ''}` : 'No se pudieron leer; el RMD se ubica directo en SAP', !d || viejos],
      d && ['Contenido', `${n(d.masters)} masters, ${n(d.versiones)} versiones, ${n(d.ordenes)} órdenes y ${n(d.enFlujo)} en aprobación`],
      ['Últimos 7 días', `${n(g.semana.total)} ${g.semana.total === 1 ? 'solicitud' : 'solicitudes'}${pe ? `: ${pe}` : ''}`],
      g.semana.medianaSegundos !== null && ['Tiempo típico', `${segundos(g.semana.medianaSegundos)} de punta a punta`],
      ['En cola', g.cola.lista ? `${g.cola.lista}; la más antigua espera ${g.cola.masAntiguaMin} min` : 'Nada en espera', g.cola.masAntiguaMin > 20],
      g.ultima && ['Última atendida', `#${g.ultima.id}, ${g.ultima.estado === 'ejecutada' ? 'terminada' : 'sin aplicar'}: ${segundos(g.ultima.segundosEnSap)} en SAP, ${segundos(g.ultima.segundosTotal)} en total`],
    ].filter(Boolean);
  }

  function abrirAjustes() {
    const zona = el('div', 'vista-cuerpo'), diag = el('div', 'grupo', giro());
    const nodo = el('div', 'vista', el('div', 'vista-cab', el('div', 'hoja-barra', el('h2', '', 'Ajustes'), boton({ class: 'texto-btn listo', onclick: () => cerrarDetalle() }, 'Listo'))), zona);
    zona.addEventListener('scroll', () => nodo.classList.toggle('desplazada', zona.scrollTop > 2), { passive: true });
    const usuario = el('input', { value: leer('chatbotNombreAnalista'), placeholder: 'Su usuario', maxlength: 40, 'aria-label': 'Su usuario', onchange: (ev) => guardar('chatbotNombreAnalista', ev.target.value.trim()) });
    const avisar = interruptorAvisos('Avisarme de solicitudes nuevas', 'Aunque esté en otra ventana');
    zona.append(el('div', 'sol',
      titulo('Diagnóstico del asistente'), diag,
      titulo('Este equipo'), el('div', 'grupo',
        el('label', 'fila ajuste', el('span', 'fila-titulo', 'Su usuario'), usuario), avisar,
        el('div', 'fila ajuste', el('span', 'fila-cuerpo', el('span', 'fila-titulo', 'Apariencia')), selectorTema())),
      el('p', 'grupo-pie', 'Su usuario queda anotado en los cambios que apruebe.'),
      titulo('Acceso'), el('div', 'grupo',
        boton({ class: 'fila accion', onclick: copiarEnlace }, el('span', 'fila-cuerpo', 'Copiar enlace directo'), ico('copiar')),
        boton({ class: 'fila accion', onclick: () => pedirClave() }, el('span', 'fila-cuerpo', 'Cambiar la clave de analista'), ico('candado'))),
      el('p', 'grupo-pie', 'El enlace directo lleva la clave: guárdelo para usted y no lo comparta.')));
    api({ accion: 'diagnostico' }).then((g) => diag.replaceChildren(el('dl', 'datos', filasDiagnostico(g).map(([k, v, mal]) => el('div', `dato${mal ? ' mal' : ''}`, el('dt', '', k), el('dd', '', v))))))
      .catch((e) => diag.replaceChildren(el('p', 'texto-largo', `No se pudo leer: ${e.message}`)));
    if (esPc()) { elegida = 0; abierta = { id: 0, nodo, pintar() {} }; $('detalle').replaceChildren(nodo); pintarLista(); }
    else abrirHoja(nodo, { etiqueta: 'Ajustes' });
  }
  function copiarEnlace() { copiar(`${location.origin}${location.pathname}#analista=${encodeURIComponent(clave)}`, 'Enlace copiado; no lo comparta'); }

  // ---------------------------------------------------------------- acceso, carga y avisos

  function pedirClave(mensaje = '') {
    if (document.querySelector('.entrada')) return;
    const u = el('input', { name: 'usuario', autocomplete: 'username', placeholder: 'Su usuario', maxlength: 40, 'aria-label': 'Su usuario', value: leer('chatbotNombreAnalista') });
    const c = el('input', { type: 'password', name: 'clave', autocomplete: 'current-password', placeholder: 'Clave de analista', 'aria-label': 'Clave de analista', required: true });
    const mal = el('p', { class: 'mal', role: 'alert' }, mensaje), entrar = el('button', { class: 'btn lleno ancho' }, 'Entrar');
    const n = el('div', 'entrada', el('form', { onsubmit: async (ev) => {
      ev.preventDefault();
      const antes = clave;
      clave = c.value.trim(); entrar.disabled = true; mal.textContent = '';
      try {
        const r = await api({ accion: 'bandeja' });
        guardar('chatbotClaveAnalista', clave); guardar('chatbotNombreAnalista', u.value.trim());
        n.remove(); $('app').inert = false; recibir(r);
      } catch (e) { clave = antes; mal.textContent = e.status === 401 ? 'La clave no es correcta.' : 'No se pudo entrar. Revise su conexión e intente de nuevo.'; c.select(); } finally { entrar.disabled = false; }
    } }, tesela('bandeja', 'var(--tinte)'), el('h1', '', 'Bandeja del analista'), el('p', '', 'Solicitudes que llegan al asistente de RMD.'),
    el('div', 'grupo', el('label', 'fila', u), el('label', 'fila', c)), mal, entrar));
    $('app').inert = true;
    document.body.append(n);
    (u.value ? c : u).focus();
  }

  function recibir(r) {
    const antes = new Map(todas.map((s) => [s.id, s]));
    const nuevas = cargadaEn ? r.solicitudes.filter((s) => { const a = antes.get(s.id); return pendiente(s) && (!a || !pendiente(a) || (contesto(s) && s.hilo.length > (a.hilo || []).length)); }) : [];
    todas = r.solicitudes; cargadaEn = Date.now(); falla = '';
    pintarLista(); if (abierta) abierta.pintar(); completarDetalle();
    if (nuevas.length) avisarNuevas(nuevas);
  }
  function avisarNuevas(l) {
    const s = l[0], t = l.length > 1 ? `${l.length} solicitudes nuevas` : contesto(s) ? (s.nombre ? `${s.nombre} le contestó` : 'Le contestaron') : s.estado === 'revisar' ? 'No se pudo aplicar sola' : 'Solicitud nueva', d = contesto(s) ? contesto(s).texto : junto(nombreDe(s), donde(s) || quien(s));
    // La que ya se está viendo se actualiza sola en pantalla.
    if (document.hidden || !abierta || abierta.id !== s.id) aviso({ icono: 'bandeja', color: 'var(--alerta)', titulo: t, texto: d, de: s.id, alTocar: () => abrir(s.id) });
    if (!document.hidden || !avisaEquipo()) return;
    try { const n = new Notification(t, { body: d, icon: '/chatbot/icono-192.png', tag: `bandeja-${s.id}` }); n.onclick = () => { window.focus(); n.close(); abrir(s.id); }; } catch {}
  }
  async function cargar({ callado = false } = {}) {
    if (cargando || !clave) return;
    cargando = true;
    if (!cargadaEn) cuerpo.replaceChildren(giro());
    try { recibir(await api({ accion: 'bandeja' })); if (!callado) avisoCorto('Actualizado'); }
    catch (e) {
      if (e.status === 401) pedirClave(leer('chatbotClaveAnalista') ? 'La clave guardada ya no es correcta.' : '');
      else { falla = navigator.onLine ? 'Revise su conexión e intente de nuevo.' : 'No hay conexión.'; pintarLista(); if (!callado && cargadaEn) avisoCorto('No se pudo actualizar', 'alerta'); }
    } finally { cargando = false; }
  }

  pc.addEventListener('change', () => {
    cerrarMenu();
    while (pila.length) cerrarHoja(pila[0], { yaAnimado: true });
    abierta = null; firmaLista = ''; $('detalle').replaceChildren(); pintarLista(); completarDetalle();
  });
  document.addEventListener('keydown', (ev) => {
    const escribe = /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName);
    if (ev.key === '/' && !escribe && !document.querySelector('.entrada')) { ev.preventDefault(); buscar.focus(); return; }
    if (ev.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    if (hayMenu()) cerrarMenu(); else if (ev.target === buscar && buscar.value) { buscar.value = ''; pintarLista(); } else if (pila.length) cerrarHoja(pila.at(-1)); else return;
    ev.preventDefault();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) cargar({ callado: true }); });
  setInterval(() => { if (!document.hidden || avisaEquipo()) cargar({ callado: true }); }, 20000);

  if (clave) cargar({ callado: true }); else pedirClave();
})();
