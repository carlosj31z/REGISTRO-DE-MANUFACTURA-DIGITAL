// Asistente RMD: explorador del maestro, fichas, conversación y seguimiento de solicitudes.
// Página: chatbot/whatsapp.html (dirección corta /asistente). API: api/chatbot.js. Sin dependencias.
(() => {
  'use strict';

  // ---------------------------------------------------------------- utilidades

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

  // Este equipo se identifica con un código al azar; con él se guardan la conversación y las solicitudes.
  let contacto = leer('chatbotContacto');
  if (!/^web:[\w-]{8,64}$/.test(contacto)) {
    contacto = 'web:' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
    guardar('chatbotContacto', contacto);
  }
  // El enlace que entrega Documentación Técnica puede traer la clave en el ancla (#clave=…): se guarda y se quita de la barra.
  let clave = leer('chatbotClave');
  const ancla = new URLSearchParams(location.hash.slice(1));
  if (ancla.get('clave')) { clave = ancla.get('clave').trim(); guardar('chatbotClave', clave); }

  async function api(cuerpo, limite = 45000) {
    const corte = new AbortController(), t = setTimeout(() => corte.abort(), limite);
    try {
      const r = await fetch('/api/chatbot', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(clave && { 'x-clave': clave }) }, body: JSON.stringify(cuerpo), signal: corte.signal,
      });
      const d = await r.json().catch(() => ({ error: `Respuesta no válida (${r.status}).` }));
      if (!r.ok) throw Object.assign(new Error(d.error || `Error ${r.status}`), { status: r.status });
      return d;
    } finally { clearTimeout(t); }
  }

  // Consultas de solo lectura: se recuerdan 3 minutos y no se repite la que ya está en camino.
  const memoria = new Map(), enCamino = new Map();
  function recordado(c) {
    const m = memoria.get(JSON.stringify(c));
    return m && Date.now() - m.ts < 180000 ? m.d : null;
  }
  function consulta(c) {
    const k = JSON.stringify(c), m = recordado(c);
    if (m) return Promise.resolve(m);
    if (!enCamino.has(k)) {
      enCamino.set(k, api(c, 25000).then((d) => {
        if (!d.sinDatos) { memoria.set(k, { d, ts: Date.now() }); if (memoria.size > 240) memoria.delete(memoria.keys().next().value); }
        return d;
      }).finally(() => enCamino.delete(k)));
    }
    return enCamino.get(k);
  }

  const ETAPA = { FABRICACION: 'Fabricación', ENVASE: 'Envase', RECUBRIMIENTO: 'Recubrimiento', INSPECCION: 'Inspección', ACONDICIONADO: 'Acondicionado' };
  const TILDES = { solidos: 'sólidos', liquidos: 'líquidos', semisolidos: 'semisólidos', esteriles: 'estériles', esteril: 'estéril', oftalmicas: 'oftálmicas', betalactamicos: 'betalactámicos' };
  /** Pie de la barra lateral: «Datos de SAP al 31/12/2026 01:20.» en corto, con el texto completo al pasar el mouse. */
  const pieLateral = (t) => {
    const pie = $('lateral-frescura'); if (!pie) return;
    pie.textContent = t.replace(/^Datos de /, '').replace(/\/\d{4}\b/, '').replace(/\.$/, ''); pie.title = t;
  };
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

  // ---------------------------------------------------------------- avisos, copiar y menú emergente

  function aviso({ icono, color = 'var(--ok)', titulo, texto, alTocar, dura: ms = 7000 }) {
    const n = el('div', { class: 'aviso', role: alTocar && 'button', tabindex: alTocar && '0' },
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
    $('avisos').append(n);
  }
  function avisoCorto(texto, icono = 'check') {
    $('avisos').querySelectorAll('.corto').forEach((x) => x.remove());
    const n = el('div', 'aviso corto', ico(icono), texto);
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

  /** El menú de un RMD sin entrar a su ficha: clic derecho en la PC, mantener presionado en el celular. */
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
    const c = segmentos(el('div', 'tema'), TEMAS, leer('chatbotTema', 'auto'), (k) => {
      guardar('chatbotTema', k); window.aplicarTema(); controlesTema.forEach((x) => x.poner(k));
    }, { etiqueta: 'Apariencia' });
    controlesTema.push(c);
    return c.nodo;
  }

  const estado = (etiqueta, tono, detalle) => el('span', `est ${tono || ''}`, el('span', '', etiqueta, detalle && el('em', '', ` · ${detalle}`)));
  const titulo = (t) => el('h3', 'grupo-titulo', t);
  const filaAccion = (icono, texto, hacer) => boton({ class: 'fila accion', onclick: hacer }, el('span', 'fila-cuerpo', texto), ico(icono));
  const giro = () => el('div', { class: 'giro', role: 'progressbar', 'aria-label': 'Cargando' });

  /** El texto de lo que se le pide al asistente desde una ficha o el explorador. */
  function frase(que, r) {
    const et = r.etapa ? `, ${oracion(r.etapa).toLowerCase()}` : '';
    return {
      plantilla: `Plantilla del RMD ${r.rmd}${et}`, pdf: `PDF del RMD ${r.rmd}${et}`,
      habilitar: `Habilitar un paso del RMD ${r.rmd}${et}`, decimales: `Cambiar decimales en el RMD ${r.rmd}${et}`,
      sap: `Confirmar en SAP el estado del RMD ${r.rmd}${et}`, consulta: `Consultar al analista sobre el RMD ${r.rmd}${et}`,
    }[que];
  }
  const soloSuspendido = (r) => /^Suspendid/.test(r.etiqueta || '');
  const opcionesRmd = (r) => [
    { titulo: 'Ver ficha', ico: 'ficha', hacer: () => abrirFicha(r) },
    ...(soloSuspendido(r) ? [] : [
      { titulo: 'Plantilla para Producción', ico: 'doc', hacer: () => pedir(frase('plantilla', r)) },
      { titulo: 'PDF del master', ico: 'pdf', hacer: () => pedir(frase('pdf', r)) },
      { titulo: 'Habilitar un paso', ico: 'candado', hacer: () => pedir(frase('habilitar', r)) },
      { titulo: 'Cambiar decimales', ico: 'decimales', hacer: () => pedir(frase('decimales', r)) },
    ]),
    { titulo: 'Copiar código', ico: 'copiar', hacer: () => copiar(r.rmd, `${r.rmd} copiado`) },
  ];

  /** Fila de un RMD. sub: segunda línea; alTocar(item, fila). */
  function filaRmd(it, { sub, alTocar, marca = false }) {
    const detalle = (it.detalleEstado ?? '').replace(/^v\d+ /, '');
    const n = boton({ class: 'fila', 'data-linaje': it.linaje, onclick: () => alTocar(it, n), onpointerdown: () => { if (it.linaje) consulta({ accion: 'ficha', linaje: it.linaje }).catch(() => {}); } },
      marca && el('span', 'marca', ico('check')),
      el('span', 'fila-cuerpo', el('span', 'fila-titulo', it.titulo), sub && el('span', 'fila-sub', sub), it.etiqueta && estado(it.etiqueta, it.tono, detalle)), ico('galon', 'galon'));
    return it.rmd ? conMenu(n, () => opcionesRmd(it)) : n;
  }

  // ---------------------------------------------------------------- Excel

  let hojaDeCalculo = null; // la librería se baja la primera vez que se pide un Excel
  const conLibreria = () => {
    hojaDeCalculo ||= new Promise((bien, mal) => {
      document.head.append(el('script', { src: '/vendor/xlsx-js-style-1.2.0.bundle.js', onload: () => bien(window.XLSX), onerror: () => { hojaDeCalculo = null; mal(new Error('sin librería')); } }));
    });
    return hojaDeCalculo;
  };
  const colorEstado = (t) => (/^Vigente/.test(t) ? '15803D' : /^Suspendid/.test(t) ? '6B7280' : /devuelta|^Sin RMD/.test(t) ? 'B91C1C' : '1E40AF');

  /** Los bytes del libro: títulos fijos, filtros y fechas de verdad; la hoja «Consulta» dice qué se pidió y de cuándo son los datos. */
  function libro(X, d) {
    const hoja = X.utils.aoa_to_sheet([d.columnas.map((c) => c.t), ...d.filas.map((r) => r.map((v, j) => (v === '' ? null : d.columnas[j].t === 'Sección' ? oracion(v) : v)))]), wb = X.utils.book_new(), fuente = { name: 'Calibri', sz: 10 };
    const celda = { font: fuente, alignment: { vertical: 'top' }, numFmt: 'General' }, fecha = { ...celda, numFmt: 'dd/mm/yyyy' }, estilos = {};
    const cabeza = { font: { ...fuente, bold: true, color: { rgb: 'FFFFFF' } }, fill: { patternType: 'solid', fgColor: { rgb: '1F2937' } }, alignment: { vertical: 'center', wrapText: true } };
    d.columnas.forEach((c, j) => {
      hoja[X.utils.encode_cell({ r: 0, c: j })].s = cabeza;
      for (let i = 0; i < d.filas.length; i++) {
        const n = hoja[X.utils.encode_cell({ r: i + 1, c: j })], v = d.filas[i][j];
        if (!n) continue;
        n.s = c.f ? fecha : celda;
        if (c.f) Object.assign(n, { t: 'n', v: Date.UTC(+v.slice(0, 4), v.slice(5, 7) - 1, +v.slice(8, 10)) / 864e5 + 25569 });
        if (/^Estado/.test(c.t)) n.s = estilos[colorEstado(v)] ||= { ...celda, font: { ...fuente, bold: true, color: { rgb: colorEstado(v) } } };
      }
    });
    Object.assign(hoja, { '!cols': d.columnas.map((c) => ({ wch: c.a })), '!rows': [{ hpt: 30 }], '!autofilter': { ref: hoja['!ref'] } });
    X.utils.book_append_sheet(wb, hoja, 'RMD');
    const datos = X.utils.aoa_to_sheet([['Consulta', d.titulo], ['Filas', d.filas.length], ['Datos', d.frescura], ['Descargado', `${new Date().toLocaleDateString('es-PE')} ${hora(Date.now())}`], ['Origen', location.origin + location.pathname]]);
    for (const k of Object.keys(datos)) if (k[0] !== '!') datos[k].s = { font: { ...fuente, bold: k[0] === 'A' }, alignment: { horizontal: 'left' } };
    datos['!cols'] = [{ wch: 14 }, { wch: 70 }];
    X.utils.book_append_sheet(wb, datos, 'Consulta');
    // La librería no escribe filas fijas: se agregan en el XML de la primera hoja.
    const zip = X.CFB.read(new Uint8Array(X.write(wb, { type: 'array', bookType: 'xlsx', bookSST: true, compression: true })), { type: 'array' });
    const x = zip.FileIndex[zip.FullPaths.findIndex((p) => p.endsWith('xl/worksheets/sheet1.xml'))];
    x.content = new TextEncoder().encode(new TextDecoder().decode(x.content).replace(/<sheetView workbookViewId="0"\s*\/>/, '<sheetView workbookViewId="0" tabSelected="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>'));
    return new Uint8Array(X.CFB.write(zip, { type: 'array', fileType: 'zip', compression: true }));
  }

  /** Descarga en Excel, con todas sus columnas, los RMD u órdenes de ese filtro. */
  async function descargarExcel(filtro) {
    const espera = setTimeout(() => avisoCorto('Preparando el Excel…', 'sincronizar'), 400);
    try {
      const [d, X] = await Promise.all([api({ accion: 'exportar', filtro }), conLibreria()]);
      clearTimeout(espera);
      if (d.sinDatos) return avisoCorto('Sin datos de SAP por ahora', 'alerta');
      const url = URL.createObjectURL(new Blob([libro(X, d)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      el('a', { href: url, download: `${d.titulo.replace(/[^\wáéíóúñÁÉÍÓÚÑ.,%() -]+/g, ' ').slice(0, 90)} ${new Date().toLocaleDateString('sv-SE')}.xlsx` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      avisoCorto(`Excel con ${plural(d.filas.length, 'fila', 'filas')}`);
    } catch {
      clearTimeout(espera);
      avisoCorto('No se pudo descargar el Excel', 'alerta');
    }
  }

  // ---------------------------------------------------------------- explorador

  const SITUACIONES = [
    { k: '', nombre: 'Todos', icono: 'capas', color: 'var(--grafito)', campo: 'total' },
    { k: 'vigentes', nombre: 'Autorizados', icono: 'sello', color: 'var(--ok)' },
    { k: 'curso', nombre: 'Ingresados', icono: 'lapiz', color: 'var(--curso)' },
    { k: 'suspendidos', nombre: 'Suspendidos', icono: 'pausa', color: 'var(--texto-3)' },
    { k: 'aprobacion', nombre: 'En aprobación', icono: 'persona', color: 'var(--alerta)' },
    { k: 'autorizar', nombre: 'Por autorizar', icono: 'firma', color: 'var(--verdeazul)' },
    { k: 'devueltos', nombre: 'Devueltos', icono: 'devuelto', color: 'var(--error)' },
    { k: 'ordenes', nombre: 'Próximas órdenes', corto: 'Órdenes', icono: 'calendario', color: 'var(--marron)' },
  ];
  const MAX_LOTE = 20;

  const explorador = (() => {
    const f = { texto: '', situacion: '', etapa: '', planta: '' };
    let ultimo = null, turno = 0, puestos = 0, faltan = 0, trayendo = false, grupo = null, elegidos = null, tecla = 0, altura = 0, reintentos = 0, ordenes = null;

    const campo = el('input', { type: 'search', placeholder: 'Producto, código, lote o CC', 'aria-label': 'Buscar por producto, código de RMD, material, lote, orden o control de cambio', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search' });
    const limpiar = boton({ class: 'limpiar', 'aria-label': 'Borrar la búsqueda', hidden: true, onclick: () => { campo.value = ''; escrito(true); campo.focus(); } }, ico('x'));
    const chips = el('div', { class: 'situaciones', role: 'radiogroup', 'aria-label': 'Situación en SAP' });
    const total = el('span', { class: 'total', role: 'status' });
    const capsula = (nombre, clave) => {
      const s = el('select', { 'aria-label': nombre, onchange: () => { f[clave] = s.value; cargar(); } }), n = el('span', { class: 'capsula', hidden: true }, s, ico('galon'));
      return { n, poner(opciones) {
        n.hidden = !opciones; if (!opciones) return;
        s.replaceChildren(el('option', { value: '' }, nombre), ...opciones.map(([v, t]) => el('option', { value: v, selected: v === f[clave] }, t)));
        n.classList.toggle('activa', Boolean(f[clave]));
      } };
    };
    const etapa = capsula('Etapa', 'etapa'), planta = capsula('Planta', 'planta');
    const botonLista = boton({ class: 'ib chico', 'aria-label': 'Más opciones de la lista', 'aria-haspopup': 'menu', hidden: true, onclick: () => (elegidos ? elegir(false) : menu(botonLista, [
      { titulo: 'Elegir varios', detalle: 'Para pedir sus plantillas o PDF', ico: 'elegir', hacer: () => elegir(true) },
      { titulo: 'Descargar en Excel', detalle: total.textContent, ico: 'tabla', hacer: () => descargarExcel(filtros()) },
    ])) }, ico('puntos'));
    const filtros = () => ({ texto: f.texto, situacion: f.situacion, etapas: f.etapa ? [f.etapa] : [], planta: f.planta });
    const cuerpo = el('div', 'vista-cuerpo resultados');
    const cuantos = el('strong');
    const accionLote = (texto, clase, hacer) => boton({ class: `btn ${clase}`, onclick: hacer }, texto);
    const botonTodos = accionLote('Elegir todos', 'gris', () => { cuerpo.querySelectorAll('.fila[data-linaje]').forEach((n) => { if (n.getAttribute('aria-pressed') !== 'true' && elegidos.size < MAX_LOTE) n.click(); }); });
    const conElegidos = [
      accionLote('Plantillas', 'lleno', () => pedirLote('plantilla')), accionLote('PDF', '', () => pedirLote('pdf')),
      boton({ class: 'ib chico', 'aria-label': 'Excel', title: 'Llevar a Excel', 'aria-haspopup': 'menu', onclick: (ev) => menu(ev.currentTarget, [
        { titulo: 'Descargar en Excel', ico: 'tabla', hacer: () => descargarExcel({ rmds: [...elegidos.keys()] }) },
        { titulo: 'Copiar como tabla', ico: 'copiar', hacer: copiarTabla },
      ]) }, ico('tabla')),
    ];
    const barra = el('div', { class: 'seleccion', hidden: true }, cuantos, botonTodos, conElegidos);
    const nodo = el('div', 'vista explorador',
      el('div', 'vista-cab',
        el('div', 'hoja-barra', el('h2', '', 'Explorar RMD'), boton({ class: 'texto-btn listo', onclick: () => cerrarVista(nodo) }, 'Listo')),
        el('div', 'buscador', ico('lupa'), campo, limpiar), chips, el('div', 'filtros', total, etapa.n, planta.n, botonLista)),
      cuerpo, barra);

    const centinela = el('div', 'centinela');
    new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting) && faltan && !trayendo) cargar(puestos); }, { root: cuerpo, rootMargin: '600px' }).observe(centinela);
    cuerpo.addEventListener('scroll', () => { altura = cuerpo.scrollTop; nodo.classList.toggle('desplazada', altura > 2); }, { passive: true });

    function pintarChips(s) {
      const pie = { ...(s || ultimo || {}), ordenes };
      if (s) ultimo = s;
      chips.replaceChildren(...SITUACIONES.filter((x) => x.k === f.situacion || x.k === '' || x.k === 'ordenes' || pie[x.k]).map((x) => {
        const n = x.k === '' ? pie.todos : pie[x.k];
        return boton({ class: 'chip', role: 'radio', 'aria-checked': String(x.k === f.situacion), onclick: (ev) => {
          f.situacion = x.k; pintarChips(); cargar();
          const c = chips.querySelector('[aria-checked="true"]');
          if (c) { chips.scrollTo({ left: c.offsetLeft - chips.clientWidth / 2 + c.offsetWidth / 2, behavior: 'smooth' }); if (ev.detail === 0) c.focus(); }
        } }, x.corto || x.nombre, Number.isInteger(n) && el('span', '', n.toLocaleString('es-PE')));
      }));
    }
    const conCuenta = (c, nombre) => c && Object.entries(c).sort((a, b) => Object.keys(ETAPA).indexOf(a[0]) - Object.keys(ETAPA).indexOf(b[0])).map(([k, n]) => [k, `${nombre(k)} (${n})`]);

    /** Sin lista que mostrar porque no hubo respuesta: tampoco hay nada que filtrar. */
    function sinLista(...a) { total.textContent = ''; etapa.poner(null); planta.poner(null); botonLista.hidden = true; vacio(...a); }
    function vacio(icono, t, texto, accion) {
      cuerpo.replaceChildren(el('div', 'vacio', ico(icono), el('strong', '', t), el('span', '', texto), accion && boton({ class: 'btn', onclick: accion[1] }, accion[0])));
      grupo = null;
    }
    function tocar(it, n) {
      if (!elegidos) return it.linaje || it.rmd ? abrirFicha(it) : avisoCorto('Esa orden no tiene un RMD en SAP', 'alerta');
      if (!it.rmd) return;
      const ya = elegidos.has(it.rmd);
      if (!ya && elegidos.size >= MAX_LOTE) return avisoCorto(`Máximo ${MAX_LOTE} a la vez`, 'alerta');
      if (ya) elegidos.delete(it.rmd); else elegidos.set(it.rmd, it);
      n.setAttribute('aria-pressed', String(!ya)); contarElegidos();
    }
    function agregar(r) {
      const orden = f.situacion === 'ordenes';
      for (const g of r.grupos) {
        if (!grupo || grupo.titulo !== g.titulo) {
          grupo = { titulo: g.titulo, nodo: el('div', 'grupo') };
          centinela.before(el('section', '', titulo(g.titulo), grupo.nodo));
        }
        const porEtapa = Object.values(ETAPA).includes(g.titulo);
        for (const it of g.items) {
          const lugar = junto(!porEtapa && oracion(it.etapa), !f.planta && it.planta);
          const n = filaRmd({ ...it, detalleEstado: orden ? '' : it.detalle }, { sub: orden ? junto(it.detalle, oracion(it.etapa)) : junto(`RMD ${it.rmd}`, lugar), alTocar: tocar, marca: true });
          if (elegidos) n.setAttribute('aria-pressed', String(elegidos.has(it.rmd)));
          if (it.linaje && it.linaje === marcado) n.setAttribute('aria-current', 'true');
          grupo.nodo.append(n);
        }
      }
    }

    async function cargar(desde = 0) {
      const t = ++turno, c = { accion: 'explorar', ...filtros(), offset: desde, limite: 40 };
      trayendo = true;
      const espera = recordado(c) ? 0 : setTimeout(() => { if (!desde) { cuerpo.replaceChildren(giro()); grupo = null; } }, puestos && !desde ? 700 : 250);
      try {
        const r = await consulta(c);
        if (t !== turno) return;
        clearTimeout(espera);
        if (r.sinDatos) {
          if (reintentos++ < 3) { setTimeout(() => { if (t === turno) cargar(); }, 2500); if (!cuerpo.querySelector('.giro')) cuerpo.replaceChildren(giro()); return; }
          return sinLista('sincronizar', 'Sin datos de SAP por ahora', 'El asistente igual puede atender sus pedidos en el chat.', ['Reintentar', () => { reintentos = 0; cargar(); }]);
        }
        reintentos = 0;
        if (!desde) {
          puestos = 0; grupo = null; cuerpo.replaceChildren(centinela); cuerpo.scrollTop = 0;
          total.textContent = plural(r.total, f.situacion === 'ordenes' ? 'orden' : 'RMD', f.situacion === 'ordenes' ? 'órdenes' : 'RMD');
          if (f.situacion === 'ordenes' && !f.texto && !f.etapa) ordenes = r.total;
          pintarChips(r.situaciones);
          etapa.poner(conCuenta(r.etapas, oracion) || (f.situacion === 'ordenes' ? Object.entries(ETAPA) : null)); planta.poner(conCuenta(r.plantas, (p) => p));
          botonLista.hidden = !r.total;
          if (r.frescura) pieLateral(r.frescura);
          if (!r.total) {
            const filtrado = f.situacion || f.etapa || f.planta;
            return vacio('lupa', 'Sin resultados', filtrado ? 'No hay RMD con esos filtros.' : 'Revise el nombre o pruebe con el código del material, el lote o el RMD.', filtrado && ['Quitar los filtros', () => aplicar({ texto: f.texto })]);
          }
          if (r.parecidos) centinela.before(el('p', 'nota-lista', 'No hay coincidencias exactas; estos son los más parecidos.'));
          if (r.sinVigente) centinela.before(el('p', 'nota-lista alerta', r.sinVigente === 1 ? '1 orden todavía no tiene su RMD vigente.' : `${r.sinVigente} órdenes todavía no tienen su RMD vigente.`));
        }
        agregar(r);
        puestos = desde + r.grupos.reduce((n, g) => n + g.items.length, 0); faltan = r.mas;
        if (elegidos) contarElegidos();
      } catch {
        if (t !== turno) return;
        clearTimeout(espera);
        if (!desde) sinLista('sincronizar', 'No se pudo cargar', 'Revise su conexión e intente de nuevo.', ['Reintentar', () => cargar()]);
        else faltan = 0;
      } finally { if (t === turno) trayendo = false; }
    }

    function escrito(ya) {
      limpiar.hidden = !campo.value;
      clearTimeout(tecla);
      tecla = setTimeout(() => { const v = campo.value.trim(); if (v !== f.texto) { f.texto = v; cargar(); } }, ya ? 0 : 130);
    }
    campo.addEventListener('input', () => escrito());
    campo.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      if (esPc()) { const p = cuerpo.querySelector('.fila'); if (p) p.click(); } else campo.blur();
    });
    nodo.addEventListener('keydown', (ev) => {
      const paso = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
      if (!paso || ev.target.tagName === 'SELECT' || chips.contains(ev.target)) return;
      ev.preventDefault();
      const filas = [...cuerpo.querySelectorAll('.fila')], i = filas.indexOf(document.activeElement) + paso;
      if (i < 0) return campo.focus();
      const n = filas[Math.min(i, filas.length - 1)];
      if (!n) return;
      n.focus();
      if (panel && !elegidos) { clearTimeout(tecla); tecla = setTimeout(() => n.click(), 110); } // con la ficha abierta, las flechas la van cambiando
    });

    function elegir(si) {
      elegidos = si ? new Map() : null;
      botonLista.setAttribute('aria-pressed', String(si));
      botonLista.setAttribute('aria-label', si ? 'Dejar de elegir' : 'Más opciones de la lista');
      botonLista.replaceChildren(ico(si ? 'x' : 'puntos'));
      cuerpo.classList.toggle('eligiendo', si); barra.hidden = !si;
      cuerpo.querySelectorAll('.fila').forEach((n) => { if (si) n.setAttribute('aria-pressed', 'false'); else n.removeAttribute('aria-pressed'); });
      if (si) contarElegidos();
    }
    function contarElegidos() {
      const n = elegidos.size;
      cuantos.textContent = n ? (n === 1 ? '1 elegido' : `${n} elegidos`) : 'Toque los RMD que necesita';
      botonTodos.hidden = n > 0 || !puestos || puestos + faltan > MAX_LOTE;
      conElegidos.forEach((b) => { b.hidden = !n; });
    }
    function pedirLote(que) {
      const l = [...elegidos.values()];
      elegir(false);
      pedir(l.length === 1 ? frase(que, l[0]) : `${que === 'pdf' ? 'PDF' : 'Plantillas'} de:\n${l.map((r) => `RMD ${r.rmd}${r.etapa ? `, ${oracion(r.etapa).toLowerCase()}` : ''}`).join('\n')}`);
    }
    function copiarTabla() {
      const filas = [...elegidos.values()].map((r) => [r.rmd, r.titulo, oracion(r.etapa), r.planta, r.etiqueta, r.detalle].join('\t'));
      copiar([['RMD', 'Descripción', 'Etapa', 'Planta', 'Estado', 'Detalle'].join('\t'), ...filas].join('\n'), plural(filas.length, 'fila copiada', 'filas copiadas'));
    }

    function aplicar(op) {
      Object.assign(f, { texto: '', situacion: '', etapa: '', planta: '' }, op);
      campo.value = f.texto; limpiar.hidden = !f.texto;
      if (elegidos) elegir(false);
      pintarChips(); cargar();
    }
    let marcado = '';
    return {
      nodo, aplicar, cargado: () => puestos > 0 || trayendo,
      elegir, eligiendo: () => Boolean(elegidos),
      enfocar: () => { campo.focus({ preventScroll: true }); campo.select(); },
      reponer: () => { cuerpo.scrollTop = altura; },
      ordenes: (n) => { ordenes = n; },
      marcar(linaje) {
        marcado = linaje || '';
        cuerpo.querySelectorAll('[aria-current]').forEach((n) => n.removeAttribute('aria-current'));
        if (linaje) for (const n of cuerpo.querySelectorAll('.fila')) if (n.dataset.linaje === linaje) n.setAttribute('aria-current', 'true');
      },
    };
  })();

  // ---------------------------------------------------------------- ficha de un RMD

  const recientes = { lista: leerJson('chatbotRecientes', []) };
  recientes.sumar = (r) => {
    recientes.lista = [{ linaje: r.linaje, rmd: r.rmd, titulo: r.titulo, etapa: r.etapa, planta: r.planta }, ...recientes.lista.filter((x) => x.linaje !== r.linaje)].slice(0, 5);
    guardarJson('chatbotRecientes', recientes.lista);
  };

  function resumenFicha(r) {
    const ver = (v) => junto(`v${v.version}, ${v.fecha || v.estado}`, v.fase, v.aplicados.length && `CC ${v.aplicados.join(', ')}`);
    return [
      `RMD ${r.rmd} - ${r.titulo}`, junto(oracion(r.etapa), enPlanta(r.planta), oracion(r.seccion)),
      r.vigente && `Vigente: ${ver(r.vigente)}`, r.curso && `Ingresada: ${ver(r.curso)}. ${r.curso.nota}`, !r.vigente && r.suspendida && `Suspendida: ${ver(r.suspendida)}${r.suspendida.motivo ? `, ${r.suspendida.motivo}` : ''}`,
      r.materiales.length && `Material: ${r.materiales.map((m) => m.codigo).join(', ')}`,
      r.ordenes.length && `Próximas órdenes: ${r.ordenes.map((o) => `${o.orden}${o.lote ? ` (lote ${o.lote})` : ''} ${o.inicio}`).join('; ')}`, r.frescura,
    ].filter(Boolean).join('\n');
  }
  async function compartir(r) {
    const url = `${location.origin}${location.pathname}#rmd=${encodeURIComponent(r.rmd)}`;
    if (navigator.share && tactil.matches) { try { await navigator.share({ title: `RMD ${r.rmd}`, text: `RMD ${r.rmd} - ${r.titulo}`, url }); } catch {} return; }
    copiar(url, 'Enlace copiado');
  }

  function crearFicha(alCerrar) {
    const paginas = el('div', 'paginas'), hojasFicha = [];
    const atras = boton({ class: 'atras', hidden: true, onclick: () => volver() }, ico('atras'), 'Atrás');
    const rotulo = el('span', 'rotulo');
    const nodo = el('div', 'vista ficha',
      el('div', 'hoja-barra', el('span', 'izq', atras, rotulo), el('span', 'der',
        boton({ class: 'ib', 'aria-label': 'Compartir esta ficha', title: 'Compartir', onclick: () => compartir(hojasFicha.at(-1).r) }, ico('compartir')),
        boton({ class: 'cerrar', 'aria-label': 'Cerrar', onclick: () => alCerrar() }, ico('x')))), paginas);

    const dato = (k, v) => v && el('div', 'dato', el('dt', '', k), el('dd', '', v));
    const codigosCc = (l, pend) => l.length > 0 && el('span', 'cc', l.map((c) => boton({ class: pend && 'pend', title: `Ver los RMD con ${c}`, onclick: () => abrirExplorador({ texto: c }) }, c)));
    function datosVersion(v, conVersion) {
      const filas = [conVersion && dato('Versión', `v${v.version}, ${v.fecha || v.estado.toLowerCase()}`), dato('Fase', v.fase), conVersion && v.motivo && dato('Motivo', v.motivo.replace(/^./, (x) => x.toUpperCase())), dato('CC aplicados', codigosCc(v.aplicados)), dato('CC pendientes', codigosCc(v.pendientes, true))].filter(Boolean);
      return filas.length > 0 && el('dl', 'datos', filas);
    }
    const grupo = (t, ...hijos) => { const h = hijos.flat().filter(Boolean); return h.length ? [titulo(t), el('div', 'grupo', h)] : []; };
    const TONO_VERSION = { Autorizada: 'ok', Ingresada: 'curso', Suspendida: '' };

    function menuOrden(o, r, n) {
      const lote = o.lote || o.orden, et = `, ${oracion(r.etapa).toLowerCase()}`;
      menu(n, [
        ...(soloSuspendido(r) ? [] : [
          { titulo: 'Habilitar un paso', detalle: 'De esta orden', ico: 'candado', hacer: () => pedir(`Habilitar un paso del lote ${lote}${et}`) },
          { titulo: 'Cambiar decimales', detalle: 'De esta orden', ico: 'decimales', hacer: () => pedir(`Cambiar los decimales de un dato del lote ${lote}${et}`) },
        ]),
        o.lote && { titulo: 'Copiar lote', ico: 'copiar', hacer: () => copiar(o.lote, `Lote ${o.lote} copiado`) },
        { titulo: 'Copiar orden', ico: 'copiar', hacer: () => copiar(o.orden, `Orden ${o.orden} copiada`) },
      ].filter(Boolean));
    }

    function secciones(r) {
      const c = r.curso;
      const versiones = r.versiones.map((v) => {
        const mas = junto(v.fase, v.aplicados.length && v.aplicados.join(', '), v.motivo !== 'por una nueva versión' && v.motivo && `suspendida ${v.motivo}`);
        return el('div', 'fila', el('span', 'fila-cuerpo', estado(`v${v.version} ${v.estado}`, TONO_VERSION[v.estado], v.fecha), mas && el('span', 'fila-sub', mas)));
      });
      const VISTAS = 4, resto = versiones.slice(VISTAS);
      const masVersiones = resto.length > 0 && boton({ class: 'fila mas-filas', onclick: (ev) => ev.currentTarget.replaceWith(...resto) }, `Ver las ${r.versiones.length} versiones`);
      return [
        c && grupo(`En curso: v${c.version}`,
          el('ol', 'flujo', c.pasos.map((p) => el('li', p.estado, el('span', 'nudo', p.estado === 'hecho' ? ico('check') : p.estado === 'devuelta' && ico('devuelto')),
            el('b', '', p.titulo, el('span', 'lector', { hecho: ' (hecho)', actual: ' (en este paso)', falta: ' (falta)', devuelta: ' (devuelta)' }[p.estado])), (p.detalle || p.estado === 'devuelta') && el('small', '', p.estado === 'devuelta' ? c.nota : p.detalle)))),
          datosVersion(c)),
        r.vigente && grupo('Versión vigente', datosVersion(r.vigente, true)),
        !r.vigente && r.suspendida && grupo('Versión suspendida', datosVersion(r.suspendida, true)),
        grupo('Próximas órdenes', r.ordenes.map((o) => { const n = boton({ class: 'fila', onclick: () => menuOrden(o, r, n) }, el('span', 'fila-cuerpo', el('span', 'fila-titulo', o.lote ? `Lote ${o.lote}` : `Orden ${o.orden}`), o.lote && el('span', 'fila-sub', `Orden ${o.orden}`)), el('span', 'fila-valor', o.inicio)); return n; }),
          r.masOrdenes > 0 && el('div', 'fila fila-sub', `Y ${r.masOrdenes} más`)),
        grupo(r.materiales.length > 1 ? 'Materiales' : 'Material', r.materiales.map((m) => boton({ class: 'fila', title: 'Copiar el código', onclick: () => copiar(m.codigo, `${m.codigo} copiado`) },
          el('span', 'fila-cuerpo', el('span', 'fila-titulo', m.codigo), m.desc && m.desc !== r.titulo && el('span', 'fila-sub', m.desc)), ico('copiar', 'tenue'))), r.masMateriales > 0 && el('div', 'fila fila-sub', `Y ${r.masMateriales} más`)),
        grupo('Versiones', versiones.slice(0, VISTAS), masVersiones),
        r.otras.length > 0 && grupo(`Otros RMD de ${r.producto}`, r.otras.slice(0, 6).map((x) => filaRmd(x, { sub: junto(oracion(x.etapa), `RMD ${x.rmd}`), alTocar: (it) => empujar(it) })),
          r.otras.length > 6 && boton({ class: 'fila mas-filas', onclick: () => abrirExplorador({ texto: r.producto }) }, `Ver los ${r.otras.length + 1} RMD de ${r.producto}`)),
        [el('h3', 'grupo-titulo', 'Más'), el('div', 'grupo',
          filaAccion('sincronizar', 'Confirmar su estado en SAP ahora', () => pedir(frase('sap', r))), filaAccion('consulta', 'Consultar al analista', () => pedir(frase('consulta', r))),
          filaAccion('copiar', 'Copiar el resumen', () => copiar(resumenFicha(r), 'Resumen copiado')))],
        el('p', 'frescura', r.frescura),
      ];
    }

    function pintar(p) {
      const r = p.r, rapida = (que, icono, texto) => boton({ class: 'rapida', onclick: () => pedir(frase(que, r)) }, ico(icono), texto);
      p.h2 = el('h2', '', r.titulo || `RMD ${r.rmd}`);
      p.nodo.replaceChildren(
        el('div', 'ficha-cab', el('span', 'donde', junto(oracion(r.etapa), enPlanta(r.planta), oracion(r.seccion))), p.h2,
          el('div', 'ficha-cod', boton({ class: 'copiable', title: 'Copiar el código', onclick: () => copiar(r.rmd, `${r.rmd} copiado`) }, `RMD ${r.rmd}`, ico('copiar')), r.etiqueta && estado(r.etiqueta, r.tono))),
        ...(r.titulo && !soloSuspendido(r) ? [el('div', 'rapidas', rapida('plantilla', 'doc', 'Plantilla'), rapida('pdf', 'pdf', 'PDF'), rapida('habilitar', 'candado', 'Habilitar'), rapida('decimales', 'decimales', 'Decimales'))] : []),
        p.completa ? el('div', p.tarde ? 'entra' : '', secciones(r)) : p.error ? el('div', 'vacio', ico('alerta'), el('strong', '', 'No se pudo abrir'), el('span', '', p.error), boton({ class: 'btn', onclick: () => traer(p) }, 'Reintentar')) : giro());
      rotulo.textContent = r.titulo || `RMD ${r.rmd}`;
    }
    async function traer(p) {
      const c = p.r.linaje ? { accion: 'ficha', linaje: p.r.linaje } : { accion: 'ficha', rmd: p.r.rmd };
      p.error = ''; p.tarde = !recordado(c);
      if (p.tarde) pintar(p);
      try {
        const r = await consulta(c);
        if (r.sinDatos) throw new Error('Los datos de SAP no están disponibles por ahora.');
        Object.assign(p, { r, completa: true });
        recientes.sumar(r);
        if (hojasFicha.length === 1) explorador.marcar(panel ? r.linaje : '');
      } catch (e) { p.error = e.status === 404 ? e.message : e.status ? e.message : 'Revise su conexión e intente de nuevo.'; }
      pintar(p);
    }
    function crear(it) {
      const p = { r: it, nodo: el('div', 'pagina'), completa: false, h2: null };
      p.nodo.addEventListener('scroll', () => { if (p === hojasFicha.at(-1)) barra(p); }, { passive: true });
      traer(p);
      return p;
    }
    function barra(p) {
      atras.hidden = hojasFicha.length < 2;
      nodo.classList.toggle('con-atras', hojasFicha.length > 1);
      nodo.classList.toggle('desplazada', p.nodo.scrollTop > 2);
      nodo.classList.toggle('con-rotulo', Boolean(p.h2) && p.nodo.scrollTop > Math.max(8, p.h2.offsetTop + p.h2.offsetHeight - 8));
      rotulo.textContent = p.r.titulo || '';
    }
    let anim = null;
    function deslizar(nueva, previa, entra, fin) {
      if (anim) anim();
      const w = paginas.clientWidth || 1;
      const mover = (x) => {
        nueva.nodo.style.transform = x ? `translate3d(${x}px,0,0)` : '';
        previa.nodo.style.transform = x < w ? `translate3d(${-0.28 * (w - x)}px,0,0)` : '';
        previa.nodo.style.opacity = 1 - 0.35 * (1 - x / w);
      };
      const cerrar = () => { anim = null; nueva.nodo.classList.remove('encima'); previa.nodo.style.transform = previa.nodo.style.opacity = ''; if (fin) fin(); };
      nueva.nodo.classList.add('encima'); previa.nodo.hidden = false;
      mover(entra ? w : 0);
      let listo = false;
      const r = resorte({ desde: entra ? w : 0, hasta: entra ? 0 : w, respuesta: 0.38, mover, fin: () => { listo = true; cerrar(); } });
      if (!listo) anim = () => { r.parar(); mover(entra ? 0 : w); cerrar(); };
    }
    function empujar(it) {
      const previa = hojasFicha.at(-1), nueva = crear(it);
      hojasFicha.push(nueva); paginas.append(nueva.nodo); barra(nueva);
      deslizar(nueva, previa, true, () => { previa.nodo.hidden = true; });
      if (!esPc()) subirNivel((yaAnimado) => volver(true, yaAnimado));
    }
    function volver(deHistoria = false, yaAnimado = false) {
      if (hojasFicha.length < 2) return;
      const sale = hojasFicha.pop(), queda = hojasFicha.at(-1);
      queda.nodo.hidden = false; barra(queda);
      if (yaAnimado) { sale.nodo.remove(); queda.nodo.style.transform = queda.nodo.style.opacity = ''; } else deslizar(sale, queda, false, () => sale.nodo.remove());
      if (!deHistoria && !esPc()) bajarA(niveles.length - 1);
    }
    function mostrar(it) {
      const p = crear(it);
      hojasFicha.length = 0; hojasFicha.push(p); paginas.replaceChildren(p.nodo); barra(p);
    }
    return { nodo, mostrar, volver, profunda: () => hojasFicha.length > 1, linaje: () => (hojasFicha[0] ? hojasFicha[0].r.linaje : '') };
  }

  // ---------------------------------------------------------------- solicitudes y su seguimiento

  const FINALES = ['ejecutada', 'revisar', 'rechazada', 'resuelta', 'cancelada'];
  const ESPERA = { documento: ['Suele tardar de 2 a 4 minutos', 200], estado: ['Suele tardar de 2 a 3 minutos', 170], cambio: ['Suele tardar de 3 a 5 minutos', 260] };
  const VIGENCIA_ENLACE = 7 * 864e5;
  const segs = new Map(Object.entries(leerJson('chatbotWaSeg', {})).map(([k, v]) => [Number(k), v]));
  const guardarSegs = () => guardarJson('chatbotWaSeg', Object.fromEntries([...segs.values()].sort((a, b) => b.id - a.id).slice(0, 40).map((s) => [s.id, s])));
  const abiertas = () => [...segs.values()].filter((s) => !FINALES.includes(s.estado) && Date.now() - Date.parse(s.creado || 0) < 7 * 864e5);
  const oyentes = new Map(); // id → tarjetas que lo muestran

  const separar = (texto) => {
    const enlaces = String(texto || '').match(/https:\/\/\S+/g) || [];
    return { enlaces, texto: enlaces.reduce((t, e) => t.replace(e, ''), String(texto || '')).replace(/^Solicitud #\d+[.:]?\s*/, '').replace(/[ \t]*:\s*$/, '.').trim() };
  };
  const enlaceDe = (s) => (s.estado === 'ejecutada' && Date.now() - Date.parse(s.fin || 0) < VIGENCIA_ENLACE ? separar(s.aviso).enlaces : []);
  const descargar = (url, texto = 'Descargar') => el('a', { class: 'btn lleno', href: url, target: '_blank', rel: 'noopener' }, texto);

  function vistaSeg(s) {
    const tipo = ['documento', 'estado'].includes(s.tipo) ? s.tipo : s.tipo === 'consulta' || s.tipo === 'incidencia' ? 'consulta' : 'cambio';
    const fin = { documento: 'Lista', estado: 'Respondida', consulta: 'Respondida', cambio: 'Aplicada' }[tipo], n = tipo === 'consulta' ? 3 : 4;
    const [actual, etiqueta, tono] = {
      nueva: [1, 'Con el analista', 'alerta'], lista: [1, 'En cola', 'curso'], ejecutando: [2, 'En SAP', 'curso'], ejecutada: [n, fin, 'ok'],
      resuelta: [n, tipo === 'consulta' ? 'Respondida' : 'Resuelta', 'ok'], revisar: [n - 1, 'La revisa el analista', 'alerta'], rechazada: [n - 1, 'Rechazada', 'error'], cancelada: [0, 'Cancelada', ''],
    }[s.estado] || [0, 'Registrada', 'curso'];
    return { tipo, n, actual, etiqueta, tono };
  }
  function relojSeg(s) {
    const ahora = Date.now();
    if (s.estado === 'ejecutando' && s.inicio) return `hace ${dura(ahora - Date.parse(s.inicio))}`;
    if (s.estado === 'lista' && s.creado) return `hace ${dura(ahora - Date.parse(s.creado))}`;
    if (s.estado === 'ejecutada' && s.fin && s.creado) return `en ${dura(Date.parse(s.fin) - Date.parse(s.creado))}`;
    return '';
  }
  /** Cuánto va del paso actual, según lo que suele tardar (nunca llega a completarlo solo). */
  function fraccion(s) {
    const desde = Date.parse((s.estado === 'ejecutando' && s.inicio) || s.creado || 0), tipico = (ESPERA[vistaSeg(s).tipo] || [])[1];
    return tipico && ['lista', 'ejecutando'].includes(s.estado) ? Math.min(0.94, 1 - Math.exp((-1.6 * (Date.now() - desde)) / 1000 / tipico)) : 0.5;
  }
  function seguir(ids, nodo, pintar) {
    for (const id of ids) { if (!oyentes.has(id)) oyentes.set(id, new Set()); oyentes.get(id).add({ nodo, pintar, desde: Date.now() }); }
    pintar();
    return nodo;
  }
  /** Cada segundo avanzan solo el reloj y el tramo en curso: rehacer la tarjeta cortaría un clic o una selección. */
  function latido(id) {
    const s = segs.get(id);
    for (const { nodo } of oyentes.get(id) || []) {
      if (!nodo.isConnected || (nodo.dataset.reloj && Number(nodo.dataset.reloj) !== id)) continue;
      const r = nodo.querySelector('.reloj'), a = nodo.querySelector('.avance .actual');
      if (r) r.textContent = relojSeg(s);
      if (a) a.style.setProperty('--f', fraccion(s).toFixed(3));
    }
  }
  function avisarCambio(s) {
    const o = oyentes.get(s.id);
    if (o) for (const x of o) { if (!x.nodo.isConnected && Date.now() - x.desde > 3000) o.delete(x); else x.pintar(); }
    pintarCuenta();
  }
  const segmento = (i, v, s) => el('i', { class: i < v.actual ? 'hecho' : i === v.actual && s.estado !== 'cancelada' ? 'actual' : '', style: i === v.actual ? `--f:${fraccion(s).toFixed(3)}` : '' });

  /** Tarjeta de una solicitud. completa: con lo que se escribió (en la lista de solicitudes, donde no se ve la conversación). */
  function nodoSeg(id, { completa = false } = {}) {
    const n = el('article', { class: 'seg', 'data-seg': id, 'data-reloj': id });
    return seguir([id], n, () => {
      const s = segs.get(id) || { id, estado: 'lista' }, v = vistaSeg(s), a = separar(s.aviso), enlaces = enlaceDe(s), final = FINALES.includes(s.estado);
      const pieza = (clase, t) => t && el('p', clase, t);
      const texto = s.respuesta_analista ? '' : s.estado === 'ejecutada' && v.tipo === 'documento' ? (enlaces.length ? 'El enlace vence en 7 días.' : 'El enlace de descarga ya venció: puede pedirla de nuevo.') : final ? a.texto : s.avance || (s.estado !== 'nueva' && ESPERA[v.tipo] ? `${ESPERA[v.tipo][0]}.` : '');
      const accion = (t, mensaje, clase = 'gris') => boton({ class: `btn ${clase}`, onclick: () => pedir(mensaje, t) }, t);
      n.className = `seg ${v.tono}`;
      n.replaceChildren(...[
        el('div', 'seg-cab', el('h3', '', s.titulo || s.resumen || 'Solicitud'), el('span', '', `#${id}`)),
        pieza('seg-que', s.producto), pieza('seg-sub', junto(oracion(s.etapa), s.rmd ? `RMD ${s.rmd}` : s.material && `Material ${s.material}`, s.lote && `Lote ${s.lote}`)),
        (completa || v.tipo === 'cambio') && pieza('seg-det', v.tipo === 'cambio' && s.detalle === s.titulo ? '' : s.detalle),
        s.estado !== 'cancelada' && el('div', { class: 'avance', 'aria-hidden': 'true' }, Array.from({ length: v.n }, (_, i) => segmento(i, v, s))),
        el('div', 'seg-pie', estado(v.etiqueta, v.tono), el('span', 'reloj', relojSeg(s))),
        pieza('seg-det', texto), s.respuesta_analista && el('p', 'seg-det voz', s.respuesta_analista),
        el('div', 'seg-acc', enlaces.map((e, i) => descargar(e, enlaces.length > 1 ? `Descargar ${i + 1}` : 'Descargar')),
          s.estado === 'ejecutada' && ['documento', 'estado'].includes(v.tipo) && accion('Pedir de nuevo', `repetir ${id}`), ['nueva', 'lista'].includes(s.estado) && accion('Cancelar', `cancelar ${id}`)),
      ].filter(Boolean));
    });
  }

  /** Varias solicitudes pedidas juntas: una sola tarjeta con el avance y la descarga de cada una. */
  function nodoLote(nombre, ids) {
    const n = el('article', { class: 'seg', 'data-seg': ids[0] });
    return seguir(ids, n, () => {
      const lista = ids.map((id) => segs.get(id) || { id, estado: 'lista' }), vs = lista.map(vistaSeg);
      const listas = lista.filter((s) => s.estado === 'ejecutada').length, faltan = lista.filter((s) => !FINALES.includes(s.estado)).length;
      const enlaces = lista.flatMap(enlaceDe), enSap = lista.find((s) => s.estado === 'ejecutando');
      const [etiqueta, tono] = !faltan ? [listas === ids.length ? 'Todas listas' : `${listas} de ${ids.length} listas`, listas === ids.length ? 'ok' : 'alerta'] : enSap ? ['En SAP', 'curso'] : ['En cola', 'curso'];
      n.className = `seg ${tono}`; n.dataset.reloj = enSap ? enSap.id : -1;
      n.replaceChildren(
        el('div', 'seg-cab', el('h3', '', nombre), el('span', '', `${listas} de ${ids.length}`)),
        el('div', { class: 'avance', 'aria-hidden': 'true' }, lista.map((s, i) => el('i', { class: s.estado === 'ejecutada' ? 'hecho' : s.estado === 'ejecutando' ? 'actual' : '', style: `--f:${fraccion(s).toFixed(3)}` + (vs[i].tono === 'alerta' ? ';--c:var(--alerta)' : '') }))),
        el('div', 'seg-pie', estado(etiqueta, tono), el('span', 'reloj', enSap ? relojSeg(enSap) : '')),
        el('div', 'seg-lote', lista.map((s, i) => {
          const url = enlaceDe(s)[0], cuerpo = [el('span', 'fila-cuerpo', el('span', 'fila-titulo', s.producto || s.resumen || `Solicitud #${s.id}`), el('span', 'fila-sub', junto(oracion(s.etapa), s.rmd && `RMD ${s.rmd}`))),
            url ? el('span', 'fila-valor enlace', 'Descargar') : estado(vs[i].etiqueta, vs[i].tono)];
          return url ? el('a', { class: 'fila', href: url, target: '_blank', rel: 'noopener' }, cuerpo) : el('div', 'fila', cuerpo);
        })),
        el('div', 'seg-acc', !faltan && enlaces.length > 1 && boton({ class: 'btn lleno', onclick: () => enlaces.forEach((e, i) => setTimeout(() => { const a = descargar(e); document.body.append(a); a.click(); a.remove(); }, i * 700)) }, `Descargar las ${enlaces.length}`)));
    });
  }

  const solicitudes = (() => {
    const cuerpo = el('div', 'vista-cuerpo');
    const nodo = el('div', 'vista solicitudes', el('div', 'vista-cab', el('div', 'hoja-barra', el('h2', '', 'Mis solicitudes'), boton({ class: 'texto-btn listo', onclick: () => cerrarVista(nodo) }, 'Listo'))), cuerpo);
    let firma = '';
    cuerpo.addEventListener('scroll', () => nodo.classList.toggle('desplazada', cuerpo.scrollTop > 2), { passive: true });

    function avisosEquipo() {
      if (!esPc() || !('Notification' in window) || Notification.permission === 'denied') return null;
      const si = () => leer('chatbotAvisos') === '1' && Notification.permission === 'granted';
      const b = boton({ class: 'interruptor', role: 'switch', 'aria-checked': String(si()), 'aria-label': 'Avisarme en este equipo cuando terminen', onclick: async () => {
        if (si()) guardar('chatbotAvisos', '0');
        else if ((await Notification.requestPermission()) === 'granted') guardar('chatbotAvisos', '1');
        b.setAttribute('aria-checked', String(si()));
      } });
      return el('div', 'grupo avisos-equipo', el('div', 'fila', el('span', 'fila-cuerpo', el('span', 'fila-titulo', 'Avisarme al terminar'), el('span', 'fila-sub', 'Aunque esté en otra ventana')), b));
    }
    function pintar() {
      const todas = [...segs.values()].sort((a, b) => b.id - a.id), nueva = todas.map((s) => `${s.id}${FINALES.includes(s.estado)}`).join();
      if (nueva === firma && cuerpo.childElementCount) return;
      firma = nueva;
      if (!todas.length) {
        return cuerpo.replaceChildren(el('div', 'vacio', ico('bandeja'), el('strong', '', 'Sin solicitudes'), el('span', '', 'Cuando pida una plantilla, un PDF o un cambio, aquí verá cómo va y podrá descargarlo.')));
      }
      const grupos = new Map();
      for (const s of todas) { const t = FINALES.includes(s.estado) ? dia(Date.parse(s.creado) || Date.now()) : 'En curso'; if (!grupos.has(t)) grupos.set(t, []); grupos.get(t).push(s); }
      const orden = [...grupos].sort((a, b) => Number(b[0] === 'En curso') - Number(a[0] === 'En curso'));
      cuerpo.replaceChildren(...[...orden.flatMap(([t, l]) => [titulo(t), el('div', 'pilas', l.map((s) => nodoSeg(s.id, { completa: true })))]), avisosEquipo()].filter(Boolean));
    }
    return { nodo, pintar, alAbrir() { firma = ''; pintar(); programar(0); } };
  })();

  // ---------------------------------------------------------------- dónde va cada vista: hojas en el celular, columnas en la PC

  let panel = null, enLateral = '';
  function mostrarLateral(cual) {
    enLateral = cual; segLateral.poner(cual);
    const v = cual === 'solicitudes' ? solicitudes : explorador;
    $('lateral-cuerpo').replaceChildren(v.nodo);
    if (v === solicitudes) solicitudes.alAbrir(); else explorador.reponer();
  }
  function abrirExplorador(op) {
    const { buscar, ...filtros } = op || {};
    if (Object.keys(filtros).length) explorador.aplicar(filtros); else if (!explorador.cargado()) explorador.aplicar({});
    if (esPc()) { mostrarLateral('explorar'); if (buscar) explorador.enfocar(); return; }
    const i = pila.findIndex((c) => c.vista === explorador.nodo);
    if (i < 0) { abrirHoja(explorador.nodo, { etiqueta: 'Explorar RMD', desde: buscar && 72 }); explorador.reponer(); }
    else if (pila[i + 1]) cerrarHoja(pila[i + 1]);
    if (buscar) explorador.enfocar();
  }
  function abrirSolicitudes() {
    if (esPc()) return mostrarLateral('solicitudes');
    if (pila.some((c) => c.vista === solicitudes.nodo)) return;
    solicitudes.alAbrir();
    abrirHoja(solicitudes.nodo, { etiqueta: 'Mis solicitudes' });
  }
  function abrirFicha(it) {
    if (!esPc()) {
      const f = crearFicha(() => cerrarHoja(capa));
      f.mostrar(it);
      const capa = abrirHoja(f.nodo, { etiqueta: 'Ficha del RMD' });
      return;
    }
    if (panel) { if (panel.ficha.linaje() !== it.linaje || panel.ficha.profunda()) panel.ficha.mostrar(it); }
    else {
      const ficha = crearFicha(cerrarPanel), nodo = el('aside', { class: 'panel', 'aria-label': 'Ficha del RMD' }, ficha.nodo);
      panel = { ficha, nodo };
      correrChat(() => { app.append(nodo); app.classList.add('con-panel'); });
      ficha.mostrar(it);
    }
    explorador.marcar(it.linaje);
  }
  function cerrarPanel() {
    if (!panel) return;
    const { nodo } = panel;
    panel = null; explorador.marcar('');
    correrChat(() => app.classList.remove('con-panel'));
    nodo.classList.add('sale'); setTimeout(() => nodo.remove(), 260);
  }
  /** El chat se desliza a su nuevo centro en lugar de saltar cuando la ficha abre o cierra su columna. */
  function correrChat(cambiar) {
    const partes = [$('columna'), $('redactor')], antes = partes.map((n) => n.getBoundingClientRect().left);
    cambiar();
    if (quieto.matches) return;
    partes.forEach((n, i) => { const dx = antes[i] - n.getBoundingClientRect().left; if (dx) n.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.32,.72,0,1)' }); });
  }
  function cerrarVista(nodo) { const c = pila.find((x) => x.vista === nodo); if (c) cerrarHoja(c); }

  // ---------------------------------------------------------------- conversación

  const ACCIONES = {
    plantilla: { titulo: 'Pedir plantillas para Producción', detalle: 'Una o varias a la vez', icono: 'doc', color: 'var(--curso)' },
    pdf: { titulo: 'Pedir el PDF del master', detalle: 'De la versión vigente', icono: 'pdf', color: 'var(--error)' },
    habilitar: { titulo: 'Habilitar un paso', detalle: 'Que lo registre Producción o que se registre antes', icono: 'candado', color: 'var(--ok)' },
    decimales: { titulo: 'Cambiar los decimales de un dato', detalle: 'Por el número del paso o el nombre del parámetro', icono: 'decimales', color: 'var(--alerta)' },
    consulta: { titulo: 'Consultar al analista', detalle: 'Un problema del portal o una duda', icono: 'consulta', color: 'var(--verdeazul)' },
    faq: { titulo: 'Preguntas frecuentes', detalle: 'Vigente, predecesor, decimales y más', icono: 'faq', color: 'var(--grafito)' },
    buscar: { titulo: 'Explorar los RMD de SAP', detalle: 'Por producto, código, lote o control de cambio', icono: 'lupa', color: 'var(--marron)', hacer: () => abrirExplorador({ buscar: true }) },
    mis: { titulo: 'Ver mis solicitudes', detalle: 'Cómo van las que ya pidió', icono: 'bandeja', color: 'var(--texto-3)', hacer: () => abrirSolicitudes() },
  };
  const hacerAccion = (k) => (ACCIONES[k].hacer ? ACCIONES[k].hacer() : pedir(ACCIONES[k].titulo));
  const filaMenu = (k) => boton({ class: 'fila', onclick: () => hacerAccion(k) }, tesela(ACCIONES[k].icono, ACCIONES[k].color),
    el('span', 'fila-cuerpo', el('span', 'fila-titulo', ACCIONES[k].titulo), el('span', 'fila-sub', ACCIONES[k].detalle)), ico('galon', 'galon'));

  const mensajes = $('mensajes'), charla = $('charla'), inicio = $('inicio');
  let pegado = true; // si se estaba leyendo el final, se sigue ahí cuando cambia el alto (teclado, varias líneas)
  const bajar = (suave) => { pegado = true; mensajes.scrollTo({ top: mensajes.scrollHeight, behavior: suave && !quieto.matches ? 'smooth' : 'auto' }); };
  mensajes.addEventListener('scroll', () => {
    pegado = mensajes.scrollHeight - mensajes.scrollTop - mensajes.clientHeight < 90;
    $('chat').classList.toggle('con-scroll', mensajes.scrollTop > 4);
  }, { passive: true });

  let animar = false, ultimaHora = 0;
  const poner = (n) => { if (animar) n.classList.add('entra'); charla.append(n); return n; };
  function marcarHora(ts) {
    if (ts - ultimaHora > 15 * 60e3) poner(el('div', 'hora', el('b', '', dia(ts)), ` ${hora(ts)}`));
    ultimaHora = ts;
  }

  /** Separa el texto del asistente en cuerpo y opciones numeradas («1. …», «0. Volver al menú»). */
  function partir(texto) {
    const cuerpo = [], opciones = [];
    for (const l of String(texto || '').split('\n')) { const m = /^\s*(\d{1,2})\.\s+(.+)$/.exec(l); if (m) opciones.push({ valor: m[1], texto: m[2].trim() }); else cuerpo.push(l); }
    return { cuerpo: cuerpo.join('\n').replace(/\n{3,}/g, '\n\n').trim(), opciones };
  }
  function parrafos(texto) {
    const { enlaces, texto: limpio } = separar(texto), salida = [];
    let ul = null, p = null;
    for (const linea of limpio.split('\n')) {
      const m = /^\s*-\s+(.*)$/.exec(linea);
      if (m) { p = null; if (!ul) salida.push(ul = el('ul')); ul.append(el('li', '', m[1])); continue; }
      const t = linea.trim();
      if (ul && t && /^\s{2,}/.test(linea)) { ul.lastChild.append(el('small', '', t)); continue; }
      ul = null;
      if (!t) p = null; else if (p) p.append(el('br'), t); else salida.push(p = el('p', '', t));
    }
    return [...salida, ...enlaces.map((e) => descargar(e))];
  }

  function tarjetaRmd(b) {
    const m = /^RMD (\S+) - (.+)$/.exec(b.titulo || '') || [null, b.rmd || '', b.titulo || ''];
    return el('div', 'bloque', el('div', 'rmd',
      el('div', 'rmd-cab', el('h3', '', m[2]), el('span', 'fila-sub', junto(m[1] && `RMD ${m[1]}`, (b.subtitulo || '').split(' · ').map(oracion))), b.etiqueta && estado(b.etiqueta, b.tono)),
      (b.filas || []).length > 0 && el('dl', 'datos', b.filas.map(([k, v]) => el('div', 'dato', el('dt', '', k), el('dd', '', v)))),
      b.linaje && boton({ class: 'fila', onclick: () => abrirFicha({ linaje: b.linaje, rmd: b.rmd || m[1], titulo: m[2], etiqueta: b.etiqueta, tono: b.tono, etapa: (b.subtitulo || '').split(' · ')[0] }) }, el('span', 'fila-cuerpo', 'Ver la ficha completa'), ico('galon', 'galon'))));
  }
  function listaRmd(b, vivo) {
    return el('div', 'bloque lista', b.grupos.map((g) => [g.titulo && titulo(oracion(g.titulo)), el('div', 'grupo', g.items.map((it) => filaRmd({ ...it, detalleEstado: '' }, {
      sub: junto((it.detalle || '').split(' · ').map((t) => ETAPA[t] || t)), alTocar: () => { if (b.elegir && vivo.si) enviar(String(it.n), it.titulo); else if (it.linaje || it.rmd) abrirFicha(it); },
    }))), g.nota && el('p', 'grupo-pie', g.nota)]), b.filtro && pieLista(b));
  }
  /** Al pie de un listado del chat: el mismo en Excel o, si el explorador tiene esos filtros, completo en el explorador. */
  function pieLista({ filtro, total, excel }) {
    const { texto, cc, situacion = '', etapas = [], planta = '', revisor, desde } = filtro;
    return el('div', 'ops', boton({ class: `btn${excel ? ' lleno' : ''}`, onclick: () => descargarExcel(filtro) }, 'Descargar en Excel'),
      !revisor && !desde && etapas.length <= 1 && total > 1 && boton({ class: 'btn', onclick: () => abrirExplorador({ texto: texto || cc || '', situacion, etapa: etapas[0] || '', planta }) }, 'Ver en el explorador'));
  }
  function botones(opciones, vivo) {
    const volver = opciones.find((o) => o.valor === '0'), resto = opciones.filter((o) => o !== volver), nodos = [];
    const elegir = (o) => { if (vivo.si) enviar(o.valor, o.texto.replace(/\s*\([^()]*\)$/, '')); };
    const principal = (o) => o === resto[0] && /^(confirmar|s[ií]\b|pedir (la|las|el|los) )/i.test(o.texto);
    if (resto.length && resto.every((o) => o.texto.length <= 44) && resto.length <= 7) nodos.push(el('div', 'bloque ops', resto.map((o) => boton({ class: `btn${principal(o) ? ' lleno' : ''}`, onclick: () => elegir(o) }, o.texto))));
    else if (resto.length) {
      nodos.push(el('div', 'bloque ops-lista', el('div', 'grupo', resto.map((o) => {
        const m = /^(.*?)\s*\((.+)\)$/.exec(o.texto) || [null, o.texto, ''];
        return boton({ class: 'fila', onclick: () => elegir(o) }, el('span', 'fila-cuerpo', el('span', 'fila-titulo', m[1]), m[2] && el('span', 'fila-sub', m[2].replace(/^./, (c) => c.toUpperCase()))));
      }))));
    }
    if (volver) nodos.push(boton({ class: 'volver', onclick: () => elegir(volver) }, volver.texto));
    return nodos;
  }

  let vivas = { si: false, nodos: [] }; // las opciones del último mensaje; al responder se retiran
  function respuesta(r, conOpciones) {
    const bloques = Array.isArray(r.bloques) && r.bloques.length ? r.bloques : [{ tipo: 'texto', texto: r.texto }], vivo = { si: conOpciones, nodos: [] };
    bloques.forEach((b, i) => {
      if (b.tipo === 'tarjeta') return poner(tarjetaRmd(b));
      if (b.tipo === 'lista') return poner(listaRmd(b, vivo));
      if (b.tipo === 'nota') return poner(el('p', 'nota', b.texto));
      if (b.tipo === 'menu') return poner(el('div', 'bloque', el('div', 'grupo con-tesela', b.opciones.filter((o) => ACCIONES[o.clave]).map((o) => filaMenu(o.clave)))));
      const p = partir(b.texto);
      if (p.cuerpo) poner(el('div', 'burbuja bot', parrafos(p.cuerpo)));
      if (conOpciones && i === bloques.length - 1) vivo.nodos = botones(p.opciones, vivo).map(poner);
    });
    vivas = vivo;
  }

  // Lo que se ve de la conversación se guarda en este equipo; la conversación real la lleva el servidor.
  let visibles = leerJson('chatbotWaVisibles', []), anterior = leerJson('chatbotAnterior', []);
  if (!Array.isArray(visibles) || leer('chatbotVersion') !== '2') { visibles = []; guardar('chatbotVersion', '2'); }
  const recordar = () => guardarJson('chatbotWaVisibles', visibles.slice(-120));
  const anotar = (m) => { visibles.push(m); recordar(); };
  function archivar() {
    if (visibles.length) { anterior = visibles; guardarJson('chatbotAnterior', anterior.slice(-120)); }
    visibles = []; recordar();
  }

  function ponerTarjeta(n) {
    const c = poner(el('div', 'bloque', n));
    if (vivas.nodos[0]) vivas.nodos[0].before(c);
  }
  function repintar() {
    animar = false; ultimaHora = 0; charla.replaceChildren();
    visibles.forEach((m, i) => {
      if (m.ts) marcarHora(m.ts);
      if (m.q === 'yo') poner(el('div', 'burbuja yo', m.t));
      else if (m.q === 'seg') ponerTarjeta(nodoSeg(m.id));
      else if (m.q === 'grupo') ponerTarjeta(nodoLote(m.titulo, m.ids));
      else respuesta(m.r || { texto: m.t }, !m.vieja && !visibles.slice(i + 1).some((x) => x.q === 'yo' || x.q === 'bot'));
    });
    animar = true;
  }

  const avisoEstado = (texto, clase = '') => { $('estado').textContent = texto || 'Documentación Técnica'; $('estado').className = clase; };
  let ocupado = false;
  const enEspera = [];
  async function enviar(valor, mostrado = valor) {
    if (ocupado) { enEspera.push([valor, mostrado]); return; }
    ocupado = true;
    inicio.hidden = true; charla.hidden = false;
    vivas.si = false; vivas.nodos.forEach((n) => n.remove());
    const ts = Date.now();
    marcarHora(ts);
    const mia = poner(el('div', 'burbuja yo', mostrado));
    anotar({ q: 'yo', t: mostrado, ts }); bajar(true);
    let puntos = null;
    const t = setTimeout(() => { puntos = poner(el('div', { class: 'escribiendo', 'aria-label': 'Escribiendo' }, el('i'), el('i'), el('i'))); avisoEstado('Escribiendo…'); bajar(true); }, 260);
    const listo = () => { clearTimeout(t); if (puntos) puntos.remove(); };
    try {
      const r = await api({ accion: 'mensaje', contacto, texto: valor });
      listo(); avisoEstado();
      const antes = charla.childElementCount;
      respuesta(r, true);
      anotar({ q: 'bot', r: { texto: r.texto, bloques: r.bloques }, ts: Date.now() });
      const nuevas = (r.solicitudes || []).filter((s) => s && Number.isInteger(s.id));
      for (const s of nuevas) segs.set(s.id, { ...segs.get(s.id), ...s });
      const lote = r.grupo && r.grupo.ids.length > 1 ? r.grupo : null;
      if (lote) { ponerTarjeta(nodoLote(lote.titulo, lote.ids)); anotar({ q: 'grupo', titulo: lote.titulo, ids: lote.ids, ts: Date.now() }); }
      for (const s of nuevas) if (!lote || !lote.ids.includes(s.id)) { ponerTarjeta(nodoSeg(s.id)); anotar({ q: 'seg', id: s.id, ts: Date.now() }); }
      if (nuevas.length) { guardarSegs(); nuevas.forEach(avisarCambio); solicitudes.pintar(); programar(1500); }
      encuadrar(mia, charla.children[antes]);
    } catch {
      listo(); avisoEstado('Sin conexión', 'sin-red');
      const f = poner(el('p', { class: 'fallo', role: 'alert' }, 'No se pudo enviar. ', boton({ onclick: () => {
        f.remove(); mia.remove();
        const i = visibles.findIndex((m) => m.ts === ts && m.q === 'yo'); if (i >= 0) visibles.splice(i, 1);
        recordar(); enviar(valor, mostrado);
      } }, 'Reintentar')));
      bajar(true);
    } finally {
      ocupado = false;
      if (enEspera.length) enviar(...enEspera.shift());
    }
  }
  /** Si la respuesta no cabe, se ve desde su inicio; si cabe, se baja hasta el final. */
  function encuadrar(mia, primero) {
    if (!primero) return;
    const alto = mensajes.clientHeight - $('barra').offsetHeight - $('pie').offsetHeight;
    const de = mia.offsetHeight < alto * 0.3 ? mia : primero;
    if (charla.offsetTop + charla.offsetHeight - de.offsetTop <= alto) return bajar(true);
    pegado = false;
    mensajes.scrollTo({ top: de.offsetTop - $('barra').offsetHeight - 12, behavior: quieto.matches ? 'auto' : 'smooth' });
  }
  /** Un pedido hecho desde otra vista: vuelve al chat y lo envía. */
  function pedir(texto, mostrado) { cerrarHojas(); enviar(texto, mostrado); }

  async function nuevaConversacion() {
    archivar(); enEspera.length = 0; avisoEstado();
    api({ accion: 'reiniciar', contacto }).catch(() => {});
    pintarInicio(); charla.replaceChildren(); ultimaHora = 0; charla.hidden = true; inicio.hidden = false; mensajes.scrollTop = 0;
    if (esPc()) $('texto').focus();
  }

  // ---------------------------------------------------------------- inicio

  let panorama = leerJson('chatbotPanorama', null);
  const filaCurso = el('div'), temaInicio = el('span', 'solo-celular', selectorTema());
  function pintarInicio() {
    const h = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Lima', hour: 'numeric', hour12: false })) % 24;
    const saludo = h >= 5 && h < 12 ? 'Buenos días' : h >= 12 && h < 19 ? 'Buenas tardes' : 'Buenas noches';
    const cifras = el('div', { class: 'cifras', hidden: panorama && panorama.sinDatos });
    const pintarCifras = () => cifras.replaceChildren(...SITUACIONES.map((s) => {
      const n = panorama && panorama[s.campo || s.k];
      return boton({ class: 'cifra', onclick: () => abrirExplorador({ situacion: s.k }) }, tesela(s.icono, s.color), el('b', '', Number.isInteger(n) ? n.toLocaleString('es-PE') : '\u00a0'), el('span', '', s.nombre));
    }));
    const pie = el('span', '', panorama && panorama.frescura ? panorama.frescura.replace(/\.$/, '') : '');
    pintarCifras();
    inicio.replaceChildren(...[
      el('h1', '', saludo), el('p', 'inicio-sub', '¿Qué RMD necesita ver o qué le preparo?'),
      boton({ class: 'buscador solo-celular', onclick: () => abrirExplorador({ buscar: true }) }, ico('lupa'), 'Producto, código, lote o CC'),
      filaCurso, cifras,
      titulo('Pedir al asistente'), el('div', 'grupo con-tesela acciones', ['plantilla', 'pdf', 'habilitar', 'decimales', 'consulta', 'faq'].map(filaMenu)),
      ...(recientes.lista.length ? [titulo('Vistos hace poco'), el('div', 'grupo', recientes.lista.slice(0, 3).map((r) => filaRmd(r, { sub: junto(oracion(r.etapa), `RMD ${r.rmd}`), alTocar: abrirFicha })))] : []),
      anterior.length > 1 && boton({ class: 'volver', onclick: () => { visibles = anterior.map((m) => (m.q === 'bot' ? { ...m, vieja: true } : m)); anterior = []; guardarJson('chatbotAnterior', []); recordar(); repintar(); inicio.hidden = true; charla.hidden = false; bajar(); } }, 'Ver la conversación anterior'),
      el('div', 'inicio-pie', pie, temaInicio),
    ].filter(Boolean));
    pintarCuenta();
    consulta({ accion: 'resumen' }).then((d) => {
      panorama = d; guardarJson('chatbotPanorama', d);
      if (d.sinDatos) { cifras.hidden = true; return; }
      explorador.ordenes(d.ordenes); cifras.hidden = false; pie.textContent = d.frescura.replace(/\.$/, ''); pintarCifras();
      pieLateral(d.frescura);
    }).catch(() => {});
  }

  // ---------------------------------------------------------------- redactor

  const texto = el('textarea', { id: 'texto', rows: '1', placeholder: 'Escriba lo que necesita', 'aria-label': 'Mensaje', enterkeyhint: 'send', autocomplete: 'off' });
  const botonEnviar = boton({ class: 'enviar', 'aria-label': 'Enviar', 'data-vacio': true, onclick: mandar, onpointerdown: (ev) => ev.preventDefault() }, ico('subir'));
  const botonMas = boton({ class: 'mas', 'aria-label': 'Más opciones', 'aria-haspopup': 'menu', onclick: () => menu(botonMas, ['buscar', 'plantilla', 'pdf', 'habilitar', 'decimales', 'consulta', 'faq'].map((k) => ({ titulo: ACCIONES[k].titulo, tesela: [ACCIONES[k].icono, ACCIONES[k].color], hacer: () => hacerAccion(k) }))) }, ico('mas'));
  const sugerencias = el('div', { class: 'flotante sugerencias', role: 'listbox', 'aria-label': 'Sugerencias', hidden: true });
  $('redactor').append(sugerencias, botonMas, el('label', 'campo', texto, botonEnviar));

  const ajustarTexto = () => { texto.style.height = 'auto'; texto.style.height = `${Math.min(texto.scrollHeight, 136)}px`; botonEnviar.toggleAttribute('data-vacio', !texto.value.trim()); };
  function mandar() {
    const t = texto.value.trim();
    if (!t) return;
    texto.value = ''; ajustarTexto(); sugerir([]);
    enviar(t);
    if (esPc()) texto.focus();
  }
  let elegida = -1, turnoSug = 0, tSug = 0;
  function sugerir(lista) {
    elegida = -1;
    if (!lista.length) turnoSug++;
    sugerencias.hidden = !lista.length;
    sugerencias.replaceChildren(...lista.map((s) => boton({ class: 'fila', role: 'option', 'aria-selected': 'false', tabindex: '-1', onpointerdown: (ev) => ev.preventDefault(), onclick: () => {
      texto.value = ''; ajustarTexto(); sugerir([]);
      enviar(s.rmd ? `RMD ${s.rmd}${s.etapa ? `, ${oracion(s.etapa).toLowerCase()}` : ''}` : s.envia, s.titulo);
    } }, el('span', 'fila-cuerpo', el('span', 'fila-titulo', s.titulo), el('span', 'fila-sub', s.rmd ? junto(oracion(s.etapa), `RMD ${s.rmd}`) : s.detalle)), estado(s.etiqueta, s.tono))));
  }
  const marcar = (i) => { const f = [...sugerencias.children]; elegida = (i + f.length) % f.length; f.forEach((n, j) => n.setAttribute('aria-selected', String(j === elegida))); f[elegida].scrollIntoView({ block: 'nearest' }); };
  texto.addEventListener('input', () => {
    ajustarTexto(); clearTimeout(tSug);
    const v = texto.value.trim(), t = ++turnoSug;
    if (v.length < 3 || v.includes('\n') || v.length > 60) return sugerir([]);
    tSug = setTimeout(() => consulta({ accion: 'sugerir', texto: v }).then((r) => { if (t === turnoSug && texto.value.trim() === v) sugerir(r.sugerencias || []); }).catch(() => {}), 170);
  });
  texto.addEventListener('keydown', (ev) => {
    if (!sugerencias.hidden && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) { ev.preventDefault(); return marcar(elegida < 0 ? (ev.key === 'ArrowDown' ? 0 : -1) : elegida + (ev.key === 'ArrowDown' ? 1 : -1)); }
    if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing) return;
    ev.preventDefault();
    if (elegida >= 0 && !sugerencias.hidden) sugerencias.children[elegida].click(); else mandar();
  });
  texto.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== texto) sugerir([]); }, 150));

  // ---------------------------------------------------------------- seguimiento: consulta el avance y avisa al terminar

  let reloj = 0, revisando = false, sinVer = 0;
  function intervalo() {
    const l = abiertas(), reciente = (s) => Date.now() - Date.parse(s.creado || 0) < 15 * 60e3;
    if (!l.length) return 0;
    const ms = l.some((s) => s.estado === 'ejecutando') ? 4000 : l.some((s) => s.estado === 'lista' && reciente(s)) ? 6000 : l.some((s) => s.estado === 'lista') ? 20000 : 30000;
    return document.hidden ? Math.max(ms, 15000) : ms;
  }
  function programar(ms) {
    clearTimeout(reloj);
    const espera = ms ?? intervalo();
    if (espera || ms === 0) reloj = setTimeout(revisar, espera);
  }
  async function revisar() {
    if (revisando) return;
    revisando = true;
    try {
      const { solicitudes: lista } = await api({ accion: 'mis_solicitudes', contacto }, 20000);
      for (const n of lista || []) {
        const s = segs.get(n.id), antes = s ? s.estado : '';
        if (s && ['estado', 'avance', 'aviso', 'respuesta_analista', 'inicio', 'fin', 'producto'].every((k) => s[k] === n[k])) continue;
        const nueva = { ...s, ...n };
        segs.set(n.id, nueva);
        const termino = FINALES.includes(n.estado) && n.estado !== 'cancelada';
        if (termino && antes && antes !== n.estado && !nueva.notificado) { nueva.notificado = true; avisarFin(nueva); }
        avisarCambio(nueva);
      }
      guardarSegs(); solicitudes.pintar();
    } catch {}
    revisando = false;
    programar();
  }
  function avisarFin(s) {
    const v = vistaSeg(s), visible = [...document.querySelectorAll(`[data-seg="${s.id}"]`)].some((n) => {
      const r = n.getBoundingClientRect(), x = r.left + r.width / 2, y = Math.min(r.bottom - 12, innerHeight - 90), quien = document.elementFromPoint(x, Math.max(y, 80));
      return r.bottom > 80 && r.top < innerHeight - 90 && quien && n.contains(quien);
    });
    const que = junto(s.producto, oracion(s.etapa)) || s.resumen;
    const t = v.tipo === 'consulta' || s.respuesta_analista ? 'El analista le respondió' : `${s.titulo || 'Solicitud'}: ${v.etiqueta.toLowerCase()}`;
    if (navigator.vibrate && !document.hidden) navigator.vibrate(12);
    if (!visible) aviso({ icono: v.tono === 'ok' ? 'check' : 'alerta', color: `var(--${v.tono || 'tenue'})`, titulo: t, texto: que, alTocar: abrirSolicitudes });
    if (!document.hidden) return;
    sinVer++; document.title = `(${sinVer}) Asistente RMD`;
    if (leer('chatbotAvisos') === '1' && 'Notification' in window && Notification.permission === 'granted') {
      try { const n = new Notification(t, { body: que, icon: '/chatbot/icono-192.png', tag: `rmd-${s.id}` }); n.onclick = () => { window.focus(); n.close(); abrirSolicitudes(); }; } catch {}
    }
  }
  setInterval(() => {
    if (document.hidden) return;
    abiertas().forEach((s) => latido(s.id));
    pintarFilaCurso();
  }, 1000);

  const insignia = el('span', { class: 'punto', hidden: true }), cuentaLateral = el('span', { class: 'cuenta', hidden: true });
  function pintarCuenta() {
    const n = abiertas().length;
    for (const x of [insignia, cuentaLateral]) { x.hidden = !n; x.textContent = n; }
    pintarFilaCurso();
  }
  function pintarFilaCurso() {
    if (inicio.hidden) return;
    const l = abiertas();
    if (!l.length) { if (filaCurso.childElementCount) filaCurso.replaceChildren(); return; }
    const s = l.find((x) => x.estado === 'ejecutando') || l[0], v = vistaSeg(s), sub = junto(v.etiqueta, relojSeg(s)), t = l.length > 1 ? `${l.length} solicitudes en curso` : s.titulo || s.resumen;
    const f = filaCurso.querySelector('.fila');
    if (f) { f.querySelector('.fila-titulo').textContent = t; f.querySelector('.fila-sub').textContent = sub; return; }
    filaCurso.replaceChildren(el('div', 'grupo con-tesela en-curso', boton({ class: 'fila', onclick: abrirSolicitudes }, tesela('sincronizar', 'var(--curso)'), el('span', 'fila-cuerpo', el('span', 'fila-titulo', t), el('span', 'fila-sub', sub)), ico('galon', 'galon'))));
  }

  // ---------------------------------------------------------------- armado y arranque

  const segLateral = segmentos($('segmentos'), [['explorar', 'Explorar'], ['solicitudes', 'Mis solicitudes']], 'explorar', mostrarLateral, { rol: 'tab', etiqueta: 'Vista' });
  $('segmentos').lastChild.append(cuentaLateral);
  document.querySelector('.lateral-pie').append(selectorTema());
  $('barra').append(
    boton({ class: 'ib solo-celular', 'aria-label': 'Explorar los RMD', onclick: () => abrirExplorador() }, ico('lupa')),
    boton({ class: 'ib solo-celular', 'aria-label': 'Mis solicitudes', onclick: abrirSolicitudes }, ico('bandeja'), insignia),
    boton({ class: 'ib', 'aria-label': 'Nueva conversación', title: 'Nueva conversación', onclick: nuevaConversacion }, ico('nuevo')));

  function acomodar() {
    if (menuVivo) menuVivo();
    if (esPc()) { while (pila.length) cerrarHoja(pila[0], { yaAnimado: true }); mostrarLateral(enLateral || 'explorar'); if (!explorador.cargado()) explorador.aplicar({}); }
    else { if (panel) { panel.nodo.remove(); panel = null; app.classList.remove('con-panel'); } $('lateral-cuerpo').replaceChildren(); }
  }
  pc.addEventListener('change', acomodar);

  // El teclado del celular tapa la página en lugar de achicarla (iOS): se mide lo que queda a la vista.
  const vista = window.visualViewport;
  function medir() {
    const teclado = Boolean(vista) && innerHeight - vista.height > 120 && vista.scale < 1.05, raiz = document.documentElement.style;
    raiz.setProperty('--alto', teclado ? `${Math.round(vista.height)}px` : '100dvh');
    raiz.setProperty('--corrido', teclado ? `${Math.round(vista.offsetTop)}px` : '0px');
    document.body.classList.toggle('con-teclado', teclado);
  }
  if (vista) { vista.addEventListener('resize', medir); vista.addEventListener('scroll', medir); }
  const alCambiarAlto = new ResizeObserver(() => { $('chat').style.setProperty('--pie', `${$('pie').offsetHeight}px`); if (pegado && !charla.hidden) bajar(); });
  [$('pie'), mensajes].forEach((n) => alCambiarAlto.observe(n));

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (menuVivo) menuVivo();
      else if (!sugerencias.hidden) sugerir([]);
      else if (explorador.eligiendo()) explorador.elegir(false);
      else if (pila.length) cerrarHoja(pila.at(-1));
      else if (panel) { if (panel.ficha.profunda()) panel.ficha.volver(); else cerrarPanel(); }
      else return;
      ev.preventDefault();
      return;
    }
    if (!esPc()) return;
    const escribe = /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName);
    if ((ev.key === '/' && !escribe) || (ev.key.toLowerCase() === 'k' && (ev.ctrlKey || ev.metaKey))) { ev.preventDefault(); abrirExplorador({ buscar: true }); }
    // Escribir sin haber elegido dónde: va al mensaje.
    else if (!escribe && !menuVivo && /^[\p{L}\d]$/u.test(ev.key) && !ev.ctrlKey && !ev.metaKey && !ev.altKey) texto.focus();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { sinVer = 0; document.title = 'Asistente RMD'; if (abiertas().length) programar(0); } });
  addEventListener('online', () => avisoEstado());
  addEventListener('offline', () => avisoEstado('Sin conexión', 'sin-red'));

  function porEnlace() {
    const rmd = new URLSearchParams(location.hash.slice(1)).get('rmd');
    if (location.hash) history.replaceState({ nivel: niveles.length }, '', location.pathname + location.search);
    if (rmd) abrirFicha({ rmd: rmd.trim() });
  }
  addEventListener('hashchange', porEnlace);

  history.replaceState({ nivel: 0 }, '', location.href);
  // Una conversación a medias se retoma; pasadas 2 horas el asistente ya la olvidó y se empieza por el inicio.
  if (visibles.length && Date.now() - (visibles.at(-1).ts || 0) > 2 * 3600e3) archivar();
  charla.hidden = !visibles.length; inicio.hidden = visibles.length > 0;
  pintarInicio();
  if (visibles.length) { repintar(); bajar(); }
  animar = true;
  acomodar();
  porEnlace();
  if (segs.size || leer('chatbotWaPendientes')) programar(0);
})();
