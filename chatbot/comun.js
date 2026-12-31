// Lo que comparten el asistente (asistente.js) y la bandeja del analista (bandeja.js): elementos, íconos, textos, avisos,
// menús, hojas que se arrastran y controles. La página debe tener #app, #hojas y #avisos. Estilos: asistente.css.
const Comun = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const leer = (k, d = '') => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const leerJson = (k, d) => { try { return JSON.parse(leer(k)) ?? d; } catch { return d; } };
  const guardarJson = (k, v) => guardar(k, JSON.stringify(v));

  /** el('p', 'clase', ...hijos) o el('button', { class, onclick, ... }, ...hijos). Los hijos vacíos se ignoran. */
  function el(tag, attrs, ...hijos) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(typeof attrs === 'string' ? { class: attrs } : attrs || {})) {
      if (v === undefined || v === null || v === false || v === '') continue;
      if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    n.append(...hijos.flat(Infinity).filter((h) => h !== undefined && h !== null && h !== false && h !== ''));
    return n;
  }
  const boton = (attrs, ...hijos) => el('button', { type: 'button', ...(typeof attrs === 'string' ? { class: attrs } : attrs) }, ...hijos);

  const HOJA = '<path d="M7.5 3.5h6L19 9v9a2.5 2.5 0 0 1-2.500 2.500h-9A2.500 2.500 0 0 1 5 18V6a2.500 2.500 0 0 1 2.500-2.500z"/><path d="M13.200 3.800V9h5.400"/>';
  const ICONOS = {
    lupa: '<circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/>',
    bandeja: '<path d="M4 13.500 6.200 6.200a2.500 2.500 0 0 1 2.400-1.700h6.800a2.500 2.500 0 0 1 2.400 1.700L20 13.500V17a2.500 2.500 0 0 1-2.500 2.500h-11A2.500 2.500 0 0 1 4 17z"/><path d="M4.200 13.500h4.300l1.200 2.200h4.600l1.200-2.200h4.300"/>',
    nuevo: '<path d="M12 5H7.500A2.500 2.500 0 0 0 5 7.500v9A2.500 2.500 0 0 0 7.500 19h9a2.500 2.500 0 0 0 2.500-2.500V12"/><path d="m10 14 .6-2.800L18 3.800A1.560 1.560 0 0 1 20.200 6l-7.400 7.400z"/>',
    mas: '<path d="M12 5.500v13M5.500 12h13"/>',
    subir: '<path d="M12 19V5.500M6 11.500l6-6 6 6"/>',
    doc: `${HOJA}<path d="M8.500 13h7M8.500 16.500h4.500"/>`,
    pdf: `${HOJA}<path d="M12 11.700v5.500M9.600 15l2.400 2.300 2.400-2.300"/>`,
    candado: '<rect x="5.500" y="10.500" width="13" height="9.500" rx="2.300"/><path d="M8.500 10.300V7.600a3.500 3.500 0 0 1 6.800-1.200"/>',
    decimales: '<circle cx="4.800" cy="16.200" r="1.200" fill="currentColor" stroke="none"/><rect x="8" y="7" width="5" height="10" rx="2.500"/><rect x="15.700" y="7" width="5" height="10" rx="2.500"/>',
    consulta: '<path d="M12 4.500c4.700 0 8.500 3.100 8.500 7s-3.800 7-8.500 7c-1 0-2-.1-2.900-.4L4.900 20l1-3.300c-1.500-1.300-2.400-3.100-2.400-5.200 0-3.900 3.800-7 8.500-7z"/>',
    faq: '<circle cx="12" cy="12" r="8.500"/><path d="M9.700 9.700a2.400 2.400 0 1 1 3.400 2.200c-.7.4-1.100.9-1.100 1.700"/><circle cx="12" cy="16.400" r=".9" fill="currentColor" stroke="none"/>',
    copiar: '<rect x="8.500" y="8.500" width="11" height="11" rx="2.300"/><path d="M15.500 8.300V6.800a2.300 2.300 0 0 0-2.300-2.300H6.800a2.300 2.300 0 0 0-2.300 2.300v6.400a2.300 2.300 0 0 0 2.300 2.300h1.500"/>',
    compartir: '<path d="M12 14.500v-11M8.300 7 12 3.300 15.700 7"/><path d="M8 10.500H7A2.500 2.500 0 0 0 4.500 13v5A2.500 2.500 0 0 0 7 20.500h10a2.500 2.500 0 0 0 2.500-2.500v-5a2.500 2.500 0 0 0-2.500-2.500h-1"/>',
    check: '<path d="m5.500 12.500 4.300 4.500 8.700-10"/>',
    galon: '<path d="m9 5 7 7-7 7"/>',
    atras: '<path d="m15 5-7 7 7 7"/>',
    x: '<path d="m6.500 6.500 11 11M17.500 6.500l-11 11"/>',
    alerta: '<path d="M12 4.700 3.700 19h16.600z"/><path d="M12 10.300v3.900"/><circle cx="12" cy="16.500" r=".6" fill="currentColor"/>',
    calendario: '<rect x="4" y="5.500" width="16" height="14.500" rx="2.500"/><path d="M4 10.200h16M8.500 3.500v4M15.500 3.500v4"/>',
    sello: '<path d="m12 3.200 2.300 1.700 2.900-.1.800 2.700 2.400 1.600-1 2.700 1 2.700-2.400 1.600-.8 2.700-2.900-.1-2.300 1.700-2.300-1.700-2.900.1-.8-2.700-2.400-1.600 1-2.700-1-2.700L6 7.500l.8-2.700 2.900.1z"/><path d="m8.900 11.900 2.200 2.200 4.100-4.600"/>',
    lapiz: '<path d="m4.500 19.500.9-4L16 4.900a2.100 2.100 0 0 1 3 3L8.500 18.600z"/><path d="m14 7 3 3"/>',
    persona: '<circle cx="10" cy="8" r="3.500"/><path d="M3.500 19.500c.5-3.500 3.200-5.500 6.500-5.500 1.200 0 2.300.3 3.200.7"/><path d="m14.500 17.700 2 2 4-4.500"/>',
    firma: '<path d="M4 16.500c3-1 5-9.500 7-9.500s-1 8.500 1 8.500 2.500-3.500 4-3.500 1 2.500 4 2.500"/><path d="M4 20.300h16"/>',
    devuelto: '<path d="M8.700 5.500 4.500 9.700l4.200 4.200"/><path d="M4.700 9.700H15a4.600 4.600 0 0 1 0 9.200h-4.500"/>',
    pausa: '<path d="M9 6.500v11M15 6.500v11" stroke-width="2.600"/>',
    capas: '<path d="m12 3.800-8.200 4.400L12 12.600l8.200-4.400z"/><path d="m4.200 12.300 7.800 4.200 7.800-4.200M4.200 16.200l7.800 4.200 7.800-4.200"/>',
    campana: '<path d="M6.500 10.500a5.500 5.500 0 0 1 11 0c0 4.500 2 5.500 2 6.500h-15c0-1 2-2 2-6.500z"/><path d="M10 19.700a2.200 2.200 0 0 0 4 0"/>',
    sincronizar: '<path d="M19.500 12a7.500 7.500 0 0 1-13.300 4.800M4.500 12a7.500 7.500 0 0 1 13.300-4.800"/><path d="M18.300 3.500v4h-4M5.700 20.500v-4h4"/>',
    elegir: '<path d="M10.500 6.500H20M10.500 12H20M10.500 17.500H20"/><path d="m3.800 6.500 1.300 1.300 2.200-2.600M3.800 12l1.300 1.300 2.200-2.600M3.800 17.500l1.300 1.300 2.200-2.600"/>',
    tabla: '<rect x="4" y="5" width="16" height="14" rx="2.300"/><path d="M4 10h16M4 14.500h16M10 5v14"/>',
    puntos: '<g fill="currentColor" stroke="none"><circle cx="5.500" cy="12" r="1.900"/><circle cx="12" cy="12" r="1.900"/><circle cx="18.500" cy="12" r="1.900"/></g>',
    ficha: '<rect x="4.500" y="4.500" width="15" height="15" rx="3"/><path d="M8.500 9h7M8.500 12.500h7M8.500 16h4"/>',
  };
  const molde = document.createElement('template');
  function ico(n, clase = '') {
    molde.innerHTML = `<svg class="ico ${clase}" viewBox="0 0 24 24" aria-hidden="true">${ICONOS[n]}</svg>`;
    return molde.content.firstChild;
  }
  const tesela = (n, color) => el('span', { class: 'tesela', style: `--t:${color}` }, ico(n));

  const pc = matchMedia('(min-width: 900px)');
  const quieto = matchMedia('(prefers-reduced-motion: reduce)');
  const esPc = () => pc.matches;
  const tactil = matchMedia('(pointer: coarse)');

  async function pedirApi(cuerpo, { limite = 45000, cabeceras } = {}) {
    const corte = new AbortController(), t = setTimeout(() => corte.abort(), limite);
    try {
      const r = await fetch('/api/chatbot', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...cabeceras }, body: JSON.stringify(cuerpo), signal: corte.signal,
      });
      const d = await r.json().catch(() => ({ error: `Respuesta no válida (${r.status}).` }));
      if (!r.ok) throw Object.assign(new Error(d.error || `Error ${r.status}`), { status: r.status });
      return d;
    } finally { clearTimeout(t); }
  }

  // ---------------------------------------------------------------- textos

  const ETAPA = { FABRICACION: 'Fabricación', ENVASE: 'Envase', RECUBRIMIENTO: 'Recubrimiento', INSPECCION: 'Inspección', ACONDICIONADO: 'Acondicionado' };
  const TILDES = { solidos: 'sólidos', liquidos: 'líquidos', semisolidos: 'semisólidos', esteriles: 'estériles', esteril: 'estéril', oftalmicas: 'oftálmicas', betalactamicos: 'betalactámicos' };
  /** SAP guarda etapas y secciones en mayúsculas y sin tildes. */
  const oracion = (t) => ETAPA[t] || (t && t === t.toUpperCase() ? t.toLowerCase().replace(/[a-zñ]+/g, (w) => TILDES[w] || w).replace(/^./, (c) => c.toUpperCase()) : t || '');
  const enPlanta = (p) => (p ? `Planta ${p}` : '');
  const junto = (...partes) => partes.flat().filter(Boolean).join(' · ');
  const plural = (n, uno, varios) => `${n.toLocaleString('es-PE')} ${n === 1 ? uno : varios}`;

  const hora = (ts) => new Date(ts).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false });
  function dia(ts) {
    const d = new Date(ts), dias = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 864e5);
    if (dias <= 0) return 'Hoy';
    if (dias === 1) return 'Ayer';
    return d.toLocaleDateString('es-PE', dias < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());
  }
  function dura(ms) {
    const s = Math.max(0, Math.round(ms / 1000)), m = Math.floor(s / 60), r = s % 60;
    if (s < 60) return `${s} s`;
    return m < 60 ? `${m} min${r ? ` ${r} s` : ''}` : `${Math.floor(m / 60)} h ${m % 60} min`;
  }
  /** Separa los enlaces de descarga del texto que los trae. */
  const separar = (texto) => {
    const enlaces = String(texto || '').match(/https:\/\/\S+/g) || [];
    return { enlaces, texto: enlaces.reduce((t, e) => t.replace(e, ''), String(texto || '')).replace(/^Solicitud #\d+[.:]?\s*/, '').replace(/[ \t]*:\s*$/, '.').trim() };
  };
  const descargar = (url, texto = 'Descargar') => el('a', { class: 'btn lleno', href: url, target: '_blank', rel: 'noopener' }, texto);

  // ---------------------------------------------------------------- avisos, copiar y menú emergente

  function aviso({ icono, color = 'var(--ok)', titulo, texto, alTocar, de = '', dura: ms = 7000 }) {
    const n = el('div', { class: 'aviso', 'data-de': de, role: alTocar && 'button', tabindex: alTocar && '0' },
      tesela(icono, color), el('span', '', el('strong', '', titulo), texto && el('span', '', texto)));
    const irse = () => { clearTimeout(t); n.classList.add('sale'); setTimeout(() => n.remove(), 280); };
    let t = setTimeout(irse, ms), y0 = null;
    n.addEventListener('pointerdown', (ev) => { y0 = ev.clientY; n.setPointerCapture(ev.pointerId); });
    n.addEventListener('pointermove', (ev) => { if (y0 !== null) n.style.transform = `translateY(${Math.min(0, ev.clientY - y0)}px)`; });
    n.addEventListener('pointerup', (ev) => {
      const dy = ev.clientY - y0; y0 = null; n.style.transform = '';
      if (dy < -14) return irse();
      if (Math.abs(dy) < 8 && alTocar) { irse(); alTocar(); }
    });
    n.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && alTocar) { irse(); alTocar(); } });
    n.irse = irse;
    $('avisos').append(n);
  }
  /** Al abrir aquello de lo que avisaba, el aviso sobra. */
  const quitarAviso = (de) => $('avisos').querySelectorAll(`[data-de="${de}"]`).forEach((n) => n.irse());
  function avisoCorto(texto, icono = 'check') {
    $('avisos').querySelectorAll('.corto').forEach((x) => x.remove());
    const n = el('div', `aviso corto${icono === 'alerta' ? ' problema' : ''}`, ico(icono), texto);
    $('avisos').append(n);
    setTimeout(() => { n.classList.add('sale'); setTimeout(() => n.remove(), 280); }, 1700);
  }

  async function copiar(texto, dicho) {
    try { await navigator.clipboard.writeText(texto); }
    catch {
      const t = el('textarea', { style: 'position:fixed;opacity:0', readonly: true }); t.value = texto;
      document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
    }
    avisoCorto(dicho);
  }

  let menuVivo = null;
  /** Menú junto a lo que lo abrió (o en el puntero). opciones: { titulo, detalle, ico, tesela: [icono, color], hacer }. */
  function menu(origen, opciones, punto) {
    if (menuVivo) menuVivo();
    const cerrar = () => {
      menuVivo = null; fondo.remove(); origen.removeAttribute('aria-expanded');
      if (caja.contains(previo) || !previo || !previo.isConnected) return;
      if (!tactil.matches) previo.focus({ preventScroll: true });
    };
    const previo = document.activeElement;
    const caja = el('div', { class: `flotante menu${opciones.some((o) => o.tesela) ? ' con-tesela' : ''}`, role: 'menu' }, opciones.map((o) => boton(
      { class: 'fila', role: 'menuitem', onclick: () => { cerrar(); o.hacer(); } }, o.tesela && tesela(...o.tesela),
      el('span', 'fila-cuerpo', el('span', 'fila-titulo', o.titulo), o.detalle && el('span', 'fila-sub', o.detalle)), o.ico && ico(o.ico))));
    const fondo = el('div', { class: 'emergente', onclick: (ev) => { if (ev.target === fondo) cerrar(); }, oncontextmenu: (ev) => { ev.preventDefault(); if (ev.target === fondo) cerrar(); } }, caja);
    fondo.addEventListener('keydown', (ev) => {
      const filas = [...caja.children], i = filas.indexOf(document.activeElement);
      const paso = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
      if (paso) { ev.preventDefault(); filas[(i + paso + filas.length) % filas.length].focus(); }
      if (ev.key === 'Tab') { ev.preventDefault(); cerrar(); }
    });
    document.body.append(fondo);
    const r = punto ? { left: punto.x, right: punto.x, top: punto.y, bottom: punto.y, width: 0 } : origen.getBoundingClientRect();
    const w = caja.offsetWidth, h = caja.offsetHeight, m = 10, centro = r.left + r.width / 2;
    const x = Math.min(Math.max(m, centro < innerWidth / 2 || punto ? r.left : r.right - w), innerWidth - w - m);
    const abajo = r.bottom + 8 + h <= innerHeight - m;
    const y = abajo ? r.bottom + (punto ? 0 : 8) : Math.max(m, r.top - 8 - h);
    Object.assign(caja.style, { left: `${x}px`, top: `${y}px`, transformOrigin: `${Math.round(centro - x)}px ${abajo ? '0' : '100%'}` });
    origen.setAttribute('aria-expanded', 'true');
    menuVivo = cerrar;
    if (!tactil.matches) caja.firstChild.focus({ preventScroll: true });
  }

  const hayMenu = () => Boolean(menuVivo);
  const cerrarMenu = () => { if (menuVivo) menuVivo(); };

  /** Menú de una fila sin entrar a ella: clic derecho en la PC, mantener presionado en el celular. */
  function conMenu(nodo, opciones) {
    let t = 0, x0 = 0, y0 = 0, largo = false;
    const soltar = () => { clearTimeout(t); t = 0; };
    nodo.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      if (ev.pointerType === 'touch' || t || largo) return;
      menu(nodo, opciones(), ev.clientX || ev.clientY ? { x: ev.clientX, y: ev.clientY } : null);
    });
    nodo.addEventListener('touchstart', (ev) => {
      ({ clientX: x0, clientY: y0 } = ev.touches[0]); largo = false;
      t = setTimeout(() => { t = 0; largo = true; if (navigator.vibrate) navigator.vibrate(8); menu(nodo, opciones()); }, 460);
    }, { passive: true });
    nodo.addEventListener('touchmove', (ev) => { if (Math.abs(ev.touches[0].clientX - x0) + Math.abs(ev.touches[0].clientY - y0) > 10) soltar(); }, { passive: true });
    nodo.addEventListener('touchend', (ev) => { soltar(); if (largo) ev.preventDefault(); });
    nodo.addEventListener('touchcancel', soltar);
    return nodo;
  }

  // ---------------------------------------------------------------- movimiento: resorte, hojas y «atrás»

  /** Resorte sin rebote: parte del valor y la velocidad actuales, así que se puede interrumpir en cualquier momento. */
  function resorte({ desde, hasta, velocidad = 0, respuesta = 0.36, mover, fin }) {
    const w = (2 * Math.PI) / respuesta, a = desde - hasta, b = velocidad + w * a;
    let t0 = null, x = desde, v = velocidad, id = 0;
    const cuadro = (t) => {
      if (t0 === null) t0 = t - 12;
      const s = (t - t0) / 1000, e = Math.exp(-w * s);
      x = hasta + (a + b * s) * e; v = (b - w * (a + b * s)) * e;
      if (Math.abs(x - hasta) < 0.4 && Math.abs(v) < 12) { id = 0; mover(hasta); if (fin) fin(); return; }
      mover(x); id = requestAnimationFrame(cuadro);
    };
    if (quieto.matches) { mover(hasta); if (fin) fin(); } else id = requestAnimationFrame(cuadro);
    return { parar() { cancelAnimationFrame(id); return { x, v }; } };
  }

  // Lo que «atrás» va cerrando en el celular: cada hoja y cada ficha apilada es un nivel del historial.
  const niveles = [];
  function subirNivel(cerrar) {
    niveles.push(cerrar);
    history.pushState({ nivel: niveles.length }, '');
  }
  function bajarA(n) {
    const pasos = niveles.length - n;
    if (pasos > 0) { niveles.length = n; history.go(-pasos); }
  }
  addEventListener('popstate', (ev) => {
    const n = (ev.state && ev.state.nivel) || 0;
    if (n > niveles.length) return history.back(); // «adelante» no reabre lo que ya se cerró
    while (niveles.length > n) niveles.pop()(Boolean(ev.hasUAVisualTransition));
  });

  const app = $('app'), hojas = $('hojas');
  const pila = []; // hojas abiertas, de abajo hacia arriba

  function ubicar(capa, y) {
    capa.y = y;
    const p = Math.max(0, Math.min(1, 1 - y / capa.alto)), d = capa.detras;
    capa.hoja.style.transform = y ? `translate3d(0,${y}px,0)` : '';
    capa.velo.style.opacity = p;
    if (!d) return;
    d.style.transform = p ? `translate3d(0,${d === app ? `calc((var(--arriba) + 5px) * ${p})` : `${-8 * p}px`},0) scale(${1 - 0.06 * p})` : '';
    d.style.borderRadius = p ? `${14 * p}px` : '';
  }
  function soltarHoja(capa, hasta, velocidad, fin) {
    if (capa.anim) capa.anim.parar();
    let listo = false;
    const anim = resorte({ desde: capa.y, hasta, velocidad, mover: (y) => ubicar(capa, y), fin: () => { listo = true; capa.anim = null; if (fin) fin(); } });
    if (!listo) capa.anim = anim;
  }

  /** desde: cuánto recorre al entrar; por defecto, todo su alto. */
  function abrirHoja(vista, { etiqueta, alSalir, desde } = {}) {
    const velo = el('div', 'velo'), hoja = el('div', { class: 'hoja', role: 'dialog', 'aria-modal': 'true', 'aria-label': etiqueta, tabindex: '-1' }, vista);
    const capa = { velo, hoja, vista, alSalir, detras: pila.length ? pila.at(-1).hoja : app, anim: null, nivel: niveles.length, foco: document.activeElement };
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    hojas.append(velo, hoja);
    document.body.classList.add('con-hoja');
    capa.alto = hoja.offsetHeight + 24;
    pila.push(capa);
    capa.detras.inert = true;
    velo.addEventListener('click', () => cerrarHoja(capa));
    arrastrable(capa);
    if (desde) hoja.classList.add('surge');
    ubicar(capa, desde || capa.alto);
    soltarHoja(capa, 0, 0);
    subirNivel((yaAnimado) => cerrarHoja(capa, { deHistoria: true, yaAnimado }));
    hoja.focus({ preventScroll: true });
    return capa;
  }

  /** Cierra una hoja y las que tenga encima: se desliza la de arriba y las demás se quitan debajo de ella. */
  function cerrarHoja(capa, { velocidad = 0, deHistoria = false, yaAnimado = false } = {}) {
    const i = pila.indexOf(capa);
    if (i < 0) return;
    const fuera = pila.splice(i), cima = fuera.pop();
    if (document.activeElement && cima.hoja.contains(document.activeElement)) document.activeElement.blur();
    for (const c of fuera) { if (c.anim) c.anim.parar(); if (c.alSalir) c.alSalir(); c.velo.remove(); c.hoja.remove(); }
    cima.detras = capa.detras;
    capa.detras.inert = false;
    cima.hoja.inert = true;
    if (cima.alSalir) cima.alSalir();
    if (!deHistoria) bajarA(capa.nivel);
    const quitar = () => {
      ubicar(cima, cima.alto); cima.velo.remove(); cima.hoja.remove();
      if (!pila.length) document.body.classList.remove('con-hoja');
    };
    if (yaAnimado) { if (cima.anim) cima.anim.parar(); quitar(); } else soltarHoja(cima, cima.alto, velocidad, quitar);
    if (capa.foco && capa.foco.isConnected && !tactil.matches) capa.foco.focus({ preventScroll: true });
  }
  const cerrarHojas = () => { if (pila.length) cerrarHoja(pila[0]); };

  /** La hoja sigue al dedo y al soltarla va hacia donde la llevaba el impulso. */
  function arrastrable(capa) {
    const { hoja } = capa;
    let x0, y0, base, activo = false, descartado = false, zona = null, muestras = [];
    hoja.addEventListener('touchstart', (ev) => {
      descartado = ev.touches.length > 1; activo = false; muestras = [];
      ({ clientX: x0, clientY: y0 } = ev.touches[0]);
      zona = ev.target.closest('.vista-cuerpo, .pagina');
      if (capa.anim && pila.includes(capa)) { capa.anim.parar(); capa.anim = null; activo = true; base = capa.y; }
    }, { passive: true });
    hoja.addEventListener('touchmove', (ev) => {
      if (descartado) return;
      const t = ev.touches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      if (!activo) {
        const hacia = dy > 0 && dy > Math.abs(dx) && (!zona || zona.scrollTop <= 0);
        if (hacia && ev.cancelable) ev.preventDefault(); // antes de que el navegador empiece su propio rebote
        if (Math.abs(dx) + Math.abs(dy) < 8) return;
        if (!hacia) { descartado = true; return; }
        activo = true; base = 0; y0 = t.clientY;
        if (document.activeElement && hoja.contains(document.activeElement)) document.activeElement.blur();
      }
      if (ev.cancelable) ev.preventDefault();
      muestras = [...muestras.filter((m) => ev.timeStamp - m.t < 90), { t: ev.timeStamp, y: t.clientY }];
      const y = base + t.clientY - y0;
      ubicar(capa, y >= 0 ? y : (y * 0.5 * 90) / (90 - 0.5 * y));
    }, { passive: false });
    const soltar = () => {
      if (!activo) return;
      activo = false;
      const a = muestras[0], z = muestras.at(-1), v = a && z.t > a.t ? ((z.y - a.y) / (z.t - a.t)) * 1000 : 0;
      if (capa.y + v * 0.4 > capa.alto * 0.45) cerrarHoja(capa, { velocidad: Math.max(0, v) });
      else soltarHoja(capa, 0, v);
    };
    hoja.addEventListener('touchend', soltar);
    hoja.addEventListener('touchcancel', soltar);
  }

  // ---------------------------------------------------------------- piezas comunes

  /** Control segmentado. opciones: [clave, nombre]. */
  function segmentos(nodo, opciones, valor, alCambiar, { rol = 'radio', etiqueta } = {}) {
    const marca = rol === 'tab' ? 'aria-selected' : 'aria-checked';
    nodo.classList.add('segmentos');
    nodo.setAttribute('role', rol === 'tab' ? 'tablist' : 'radiogroup');
    if (etiqueta) nodo.setAttribute('aria-label', etiqueta);
    nodo.style.setProperty('--n', opciones.length);
    const botones = opciones.map(([k, nombre]) => boton({ role: rol, onclick: () => { poner(k); alCambiar(k); } }, nombre));
    nodo.replaceChildren(...botones);
    function poner(k) {
      const i = opciones.findIndex((o) => o[0] === k);
      nodo.style.setProperty('--i', i);
      botones.forEach((b, j) => { b.setAttribute(marca, String(i === j)); b.tabIndex = i === j ? 0 : -1; });
    }
    nodo.addEventListener('keydown', (ev) => {
      const paso = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
      if (!paso) return;
      ev.preventDefault();
      const b = botones[(botones.indexOf(document.activeElement) + paso + botones.length) % botones.length];
      b.click(); b.focus();
    });
    poner(valor);
    return { nodo, poner };
  }

  const TEMAS = [['auto', 'Auto'], ['claro', 'Claro'], ['oscuro', 'Oscuro']];
  const controlesTema = [];
  function selectorTema() {
    const c = segmentos(el('div', 'tema'), TEMAS, window.aplicarTema(), (k) => {
      guardar('chatbotTema', k); window.aplicarTema(); controlesTema.forEach((x) => x.poner(k));
    }, { etiqueta: 'Apariencia' });
    controlesTema.push(c);
    return c.nodo;
  }

  const estado = (etiqueta, tono, detalle) => el('span', `est ${tono || ''}`, el('span', '', etiqueta, detalle && el('em', '', ` · ${detalle}`)));
  const titulo = (t) => el('h3', 'grupo-titulo', t);
  const filaAccion = (icono, texto, hacer) => boton({ class: 'fila accion', onclick: hacer }, el('span', 'fila-cuerpo', texto), ico(icono));
  const giro = () => el('div', { class: 'giro', role: 'progressbar', 'aria-label': 'Cargando' });

  /** Interruptor para que el navegador avise aunque se esté en otra ventana (solo PC). null si no se puede. */
  const avisaEquipo = () => leer('chatbotAvisos') === '1' && 'Notification' in window && Notification.permission === 'granted';
  function interruptorAvisos(texto, detalle) {
    if (!esPc() || !('Notification' in window) || Notification.permission === 'denied') return null;
    const b = boton({ class: 'interruptor', role: 'switch', 'aria-checked': String(avisaEquipo()), 'aria-label': texto, onclick: async () => {
      if (avisaEquipo()) guardar('chatbotAvisos', '0');
      else if ((await Notification.requestPermission()) === 'granted') guardar('chatbotAvisos', '1');
      b.setAttribute('aria-checked', String(avisaEquipo()));
    } });
    return el('div', 'fila', el('span', 'fila-cuerpo', el('span', 'fila-titulo', texto), el('span', 'fila-sub', detalle)), b);
  }

  /** Pregunta antes de algo que no se deshace solo. Devuelve true si se acepta. */
  function confirmar({ titulo, texto, si }) {
    return new Promise((listo) => {
      const d = el('dialog', { class: 'pregunta', 'aria-label': titulo },
        el('div', 'pregunta-texto', el('strong', '', titulo), el('p', '', texto)),
        el('div', 'pregunta-botones', boton({ onclick: () => d.close('') }, 'Cancelar'), boton({ class: 'si', onclick: () => d.close('si') }, si)));
      d.addEventListener('close', () => { d.remove(); listo(d.returnValue === 'si'); });
      document.body.append(d); d.showModal();
    });
  }

  // El teclado del celular tapa la página en lugar de achicarla (iOS): se mide lo que queda a la vista.
  const vista = window.visualViewport;
  function medir() {
    const teclado = Boolean(vista) && innerHeight - vista.height > 120 && vista.scale < 1.05, raiz = document.documentElement.style;
    raiz.setProperty('--alto', teclado ? `${Math.round(vista.height)}px` : '100dvh');
    raiz.setProperty('--corrido', teclado ? `${Math.round(vista.offsetTop)}px` : '0px');
    document.body.classList.toggle('con-teclado', teclado);
  }
  if (vista) { vista.addEventListener('resize', medir); vista.addEventListener('scroll', medir); }

  return {
    $, leer, guardar, leerJson, guardarJson, el, boton, ico, tesela, pc, quieto, esPc, tactil, pedirApi,
    ETAPA, oracion, enPlanta, junto, plural, hora, dia, dura, separar, descargar, aviso, quitarAviso, avisoCorto, copiar, menu, conMenu, hayMenu, cerrarMenu,
    resorte, niveles, subirNivel, bajarA, app, pila, abrirHoja, cerrarHoja, cerrarHojas, segmentos, selectorTema, avisaEquipo, interruptorAvisos, confirmar, estado, titulo, filaAccion, giro,
  };
})();
