// Servidor local para probar el chat web sin Vercel:
//   node herramientas/chatbot/servidor_local.mjs [--simulado [--datos | --demo [--copias n]] [--bandeja] [--ejecutor]] [--puerto 3000]
// Con --simulado no hace falta ninguna clave (Supabase en memoria). --datos carga los pocos RMD de prueba que usan las
// pruebas automáticas y --demo un maestro inventado más grande, para ver el explorador lleno (--copias lo multiplica).
// --ejecutor imita al ejecutor de GitHub Actions, para ver el seguimiento en vivo del chat: toma las solicitudes «lista»,
// avisa el avance y las termina (un paso que empieza con 9 falla). --bandeja deja solicitudes en todos los estados.
// --vivo imita al lector de SAP: cada 12 s autoriza o devuelve una versión Ingresada, para ver la pantalla cambiar sola.
// Sin --simulado usa las variables de entorno reales.
// Abre http://localhost:3000/asistente (bandeja: http://localhost:3000/chatbot/index.html#analista=analista)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
if (process.argv.includes('--simulado')) {
  process.env.CHATBOT_CLAVE_ANALISTA ||= 'analista';
  const sim = await import('./simulado.mjs');
  sim.instalar();
  const datos = await import('./datos_prueba.mjs');
  if (process.argv.includes('--datos')) sim.tablas.rmd_dashboard_kv.push(...datos.kvDePrueba());
  if (process.argv.includes('--demo')) sim.tablas.rmd_dashboard_kv.push(...datos.kvDeDemostracion({ copias: Number(arg('--copias', 1)) }));
  if (process.argv.includes('--bandeja')) sim.sembrar(datos.solicitudesDeMuestra());
  if (process.argv.includes('--vivo')) {
    const { descomprimir, FILA, PULSO } = await import('../../api/_chatbot/vivo.js'), leer = (k) => descomprimir(sim.tablas.rmd_dashboard_kv.find((f) => f.key === k).value);
    const det = new Map(leer('val_rmd_autorizados_detalle').map((d) => [`${d.codigo}|${d.version}`, d])), enCurso = leer('val_rmd_preciso').filas.filter((f) => f[3] === 'Ingresado'), filas = [];
    const guardar = (contacto, mensajes) => { const t = sim.tablas.chatbot_conversaciones, actualizado = new Date().toISOString(), f = t.find((x) => x.contacto === contacto); if (f) Object.assign(f, { mensajes, actualizado }); else t.push({ contacto, mensajes, actualizado }); };
    setInterval(() => guardar(PULSO, {}), 5000);
    setInterval(() => {
      const f = enCurso.shift(); if (!f) return;
      const d = det.get(`${f[0]}|${f[2]}`) || {};
      filas.push({ codigo: f[0], solicitud: f[10] || '', version: f[2], etapa: f[4], estado: 'Autorizado', anterior: '', principal: '', material: f[6], desc: f[7], recetas: f[8], fechaRegistro: f[9], fechaAutorizacion: new Date().toISOString().slice(0, 10),
        planta: d.planta || '', seccion: d.seccion || '', observacion: d.observacion || '', produccionEstado: 'APROBADO', flujo: null });
      guardar(FILA, { v: 1, generado: new Date().toISOString(), filas, quitadas: [] });
      console.log('autorizado', f[0], f[7]);
    }, 12000);
  }
  if (process.argv.includes('--ejecutor')) {
    setInterval(() => {
      const ahora = Date.now();
      for (const s of sim.tablas.chatbot_solicitudes) {
        if (s.estado === 'lista' && ahora - Date.parse(s.aprobado_en || s.creado) > 4000) {
          Object.assign(s, { estado: 'ejecutando', ejecucion_inicio: new Date().toISOString(),
            resultado: `Ubiqué el RMD ${s.rmd || '2202609013'} v8 Autorizado: PRODUCTO PRUEBA 500MG TAB GRANEL. Estoy preparando lo pedido.` });
        } else if (s.estado === 'ejecutando' && ahora - Date.parse(s.ejecucion_inicio) > 9000) {
          const falla = (s.cambios || []).find((c) => /^9\./.test(c.numero || '') || c.nombre), rmd = `RMD ${s.rmd || '2202609013'} v8 Autorizado (${s.producto || 'PRODUCTO PRUEBA 500MG TAB GRANEL'})`;
          const ops = [{ num: '4.4.9.2', texto: 'ESPESOR DE COMPRESION' }, { num: '4.4.12.1', texto: 'ESPESOR FINAL' }];
          if (falla) s.cambios = s.cambios.map((c) => (c === falla ? { ...c, error: c.nombre ? `hay 2 pasos con «${c.nombre}»` : `no hay un paso ${c.numero} en este RMD`, campo: 'numero', opciones: ops } : c));
          Object.assign(s, { estado: falla ? 'corregir' : 'ejecutada', ejecutado_en: new Date().toISOString(),
            resultado: s.tipo === 'documento' ? 'Plantilla lista: https://ejemplo.supabase.co/storage/v1/object/sign/chatbot-archivos/plantilla.html?token=x'
              : s.tipo === 'estado' ? 'El RMD 2202609013 está en la versión 8 (Autorizado), autorizada el 10/12/2026.'
                : falla ? `${rmd}.\nNo se pudo aplicar solo:\n ✗ 1. ${falla.accion}: ${falla.nombre ? `hay 2 pasos con «${falla.nombre}»` : `no hay un paso ${falla.numero} en este RMD`} [error]` : `${rmd}.\n ✓ 1. quitar_cc: paso 4.4.11, se quitó la casilla Estado CC [ok]\nActualizado en línea.` });
        }
      }
    }, 1000);
  }
}
const { default: chatbot } = await import('../../api/chatbot.js');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/chatbot') {
    let crudo = ''; for await (const t of req) crudo += t;
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (d) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(d)); return res; };
    req.body = crudo ? JSON.parse(crudo) : {};
    return chatbot(req, res);
  }
  const ruta = url.pathname === '/asistente' ? '/chatbot/whatsapp.html' : url.pathname; // como el rewrite de vercel.json
  const archivo = path.join(raiz, ruta.endsWith('/') ? ruta + 'index.html' : ruta);
  if (!archivo.startsWith(raiz) || !fs.existsSync(archivo)) { res.statusCode = 404; return res.end('No existe'); }
  res.setHeader('Content-Type', TIPOS[path.extname(archivo)] || 'text/plain; charset=utf-8');
  fs.createReadStream(archivo).pipe(res);
}).listen(Number(arg('--puerto', 3000)), () => console.log(`http://localhost:${arg('--puerto', 3000)}/asistente`));
