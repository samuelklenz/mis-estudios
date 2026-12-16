// Mis Estudios — lógica de la app (Supabase: cuentas, datos, fotos y la IA)
{
const SUPABASE_URL = 'https://wzftwyqpwjmfumaypank.supabase.co';
const SUPABASE_KEY = 'sb_publishable_7kuC7WE3RB4gl6xQU2rvQw_S6IvVXsh'; // clave pública (es segura en el navegador)
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const BUCKET = 'estudio-fotos';

/* ---------- utilidades ---------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const hoyStr = () => ymd(new Date());
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
const diasHasta = s => Math.round((parseD(s) - parseD(hoyStr())) / 864e5);
const DIAS = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const MESES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const fechaBonita = s => { const d = parseD(s); return DIAS[d.getDay()] + ' ' + d.getDate() + ' ' + MESES[d.getMonth()]; };
const fechaCorta = s => { const d = parseD(s); return d.getDate() + ' ' + MESES[d.getMonth()]; };
const diaRel = s => { const n = diasHasta(s); return n === 0 ? 'Hoy' : n === 1 ? 'Mañana' : n === -1 ? 'Ayer' : fechaBonita(s); };
const faltan = s => { const n = diasHasta(s); return n === 0 ? '¡Hoy!' : n === 1 ? 'Mañana' : n < 0 ? 'Pasado' : 'En ' + n + ' días'; };
const localDayStart = s => parseD(s).toISOString();
const esDeDia = (iso, s) => iso && ymd(new Date(iso)) === s;

function toast(t, ms = 3200) { const e = $('#toast'); e.textContent = t; e.classList.remove('hide'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.add('hide'), ms); }
function busy(t, s = '') { if (t === false) { $('#busy').classList.add('hide'); return; } $('#busyT').textContent = t; $('#busyS').textContent = s; $('#busy').classList.remove('hide'); }
function openModal(html) { $('#sheet').onclick = null; $('#sheet').innerHTML = html; $('#modal').classList.remove('hide'); $('#sheet').scrollTop = 0; }
function closeModal() { $('#modal').classList.add('hide'); $('#sheet').innerHTML = ''; $('#sheet').onclick = null; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
async function q(p) { const { data, error } = await p; if (error) { toast('No se pudo guardar: ' + error.message); throw error; } return data; }

/* ---------- Markdown + fórmulas ---------- */
marked.setOptions({ gfm: true, breaks: false });
function md(text) {
  const maths = [];
  const keep = (tex, display) => { maths.push({ tex, display }); return 'ZQMATH' + (maths.length - 1) + 'ZQ'; };
  // Las fórmulas se buscan solo fuera del código (así «V$DATABASE» o «$1» en SQL no se toman por fórmulas)
  const formulas = x => x.replace(/\$\$([\s\S]+?)\$\$/g, (_, y) => keep(y, true))
       .replace(/\\\[([\s\S]+?)\\\]/g, (_, y) => keep(y, true))
       .replace(/\\\(([\s\S]+?)\\\)/g, (_, y) => keep(y, false))
       .replace(/(^|[^\\$\p{L}\p{N}_])\$(?!\s)([^\n$]+?)(?<!\s)\$(?![\p{L}\p{N}_])/gu, (_, a, y) => a + keep(y, false));
  let t = String(text || '').split(/(```[\s\S]*?```|`[^`\n]+`)/g).map((x, i) => i % 2 ? x : formulas(x)).join('');
  let html = DOMPurify.sanitize(marked.parse(t), { ADD_TAGS: ['details', 'summary'] });
  html = html.replace(/ZQMATH(\d+)ZQ/g, (_, i) => {
    const m = maths[+i];
    try { return katex.renderToString(m.tex, { displayMode: m.display, throwOnError: false, output: 'html' }); }
    catch { return esc(m.tex); }
  });
  return html;
}

/* ---------- estado ---------- */
let user = null;
let S = { asigs: [], temas: [], fotos: [], plan: [], tests: [], expl: [] };
const asigOf = id => S.asigs.find(a => a.id === id);
const temaOf = id => S.temas.find(t => t.id === id);
const temasDe = aid => S.temas.filter(t => t.asignatura_id === aid).sort((a, b) => a.orden - b.orden || a.created_at.localeCompare(b.created_at));
const fotosDe = tid => S.fotos.filter(f => f.tema_id === tid).sort((a, b) => a.orden - b.orden || a.created_at.localeCompare(b.created_at));

async function loadAll() {
  const r = await Promise.all([
    sb.from('estudio_asignaturas').select('*').order('created_at'),
    sb.from('estudio_temas').select('*').order('orden'),
    sb.from('estudio_fotos').select('id,asignatura_id,tema_id,path,estado,orden,created_at,tipo,nombre').order('created_at'),
    sb.from('estudio_plan').select('*').order('fecha'),
    sb.from('estudio_tests').select('id,fecha,tipo,asignatura_id,titulo,aciertos,total,created_at').order('created_at', { ascending: false }).limit(150),
    sb.from('estudio_explicaciones').select('id,asignatura_id,tema_id,tipo,pregunta,fotos,created_at,clave,origen_id').order('created_at', { ascending: false }).limit(400),
  ]);
  const err = r.find(x => x.error);
  if (err) { toast('Sin conexión: ' + err.error.message); return; }
  [S.asigs, S.temas, S.fotos, S.plan, S.tests, S.expl] = r.map(x => x.data);
}

/* ---------- fotos: comprimir, subir, ver ---------- */
async function compress(file, max = 1700, quality = 0.82) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  }
  const w = bmp.width, h = bmp.height, k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(res => c.toBlob(res, 'image/jpeg', quality));
}
const blobB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(b); });
async function upload(blob, carpeta) {
  const path = `${user.id}/${carpeta}/${uid()}.jpg`;
  const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) { toast('No se pudo subir la foto: ' + error.message); throw error; }
  return path;
}
const urlCache = new Map();
async function urls(paths) {
  const now = Date.now(), falta = paths.filter(p => { const c = urlCache.get(p); return !c || c.exp < now; });
  if (falta.length) {
    for (let i = 0; i < falta.length; i += 100) {
      const { data } = await sb.storage.from(BUCKET).createSignedUrls(falta.slice(i, i + 100), 3600);
      for (const d of data || []) if (d.signedUrl) urlCache.set(d.path, { url: d.signedUrl, exp: now + 3300e3 });
    }
  }
  const out = {}; for (const p of paths) out[p] = urlCache.get(p)?.url || ''; return out;
}
async function fetchB64(path) {
  const { data, error } = await sb.storage.from(BUCKET).download(path);
  if (error) throw error; return await blobB64(data);
}
async function borrarArchivos(paths) {
  paths = paths.filter(Boolean);
  for (let i = 0; i < paths.length; i += 100) await sb.storage.from(BUCKET).remove(paths.slice(i, i + 100));
}
// Elegir fotos (cámara o galería). Se llama directamente desde el clic.
function pickFiles(modo) {
  return new Promise(res => {
    const inp = modo === 'cam' ? $('#fileCam') : $('#fileGal');
    inp.value = '';
    inp.onchange = () => res([...inp.files]);
    inp.click();
  });
}

/* ---------- IA ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Las fotos (rutas) y los apuntes (ctx) los lee la función en el servidor: las peticiones son pequeñas.
async function ai(prompt, { fotos = [], ctx = [], json = false, max = 12000 } = {}) {
  // Temas muy largos: antes se prepara su esquema completo (solo una vez por tema)
  for (const c of ctx) if (c.t === 'apuntes' && c.aid) await prepararApuntes(c.aid, c.temas);
  for (let intento = 0; intento < 5; intento++) {
    const r = await Promise.race([
      sb.functions.invoke('estudio-ia', { body: { prompt, fotos, ctx, json, max_tokens: max } }),
      sleep(145000).then(() => ({ timeout: true })),
    ]);
    if (r.timeout) { if (intento < 1) continue; throw { code: 'tiempo' }; }
    const { data, error } = r;
    if (error) {
      let code = 'ia';
      try { const b = await error.context.json(); code = b.error || code; } catch {}
      if (code === 'sesion') { toast('Tu sesión ha caducado, vuelve a entrar'); await sb.auth.signOut(); }
      throw { code };
    }
    if (data?.error === 'limite' && intento < 4) {
      const s = $('#busyS'); for (let k = 30; k > 0; k--) { if (s) s.textContent = 'La IA gratuita está saturada, reintento en ' + k + ' s…'; await sleep(1000); }
      continue;
    }
    if (data?.error) throw { code: data.error };
    return data?.text || '';
  }
  throw { code: 'limite' };
}
/* ---------- temas muy largos: esquema completo guardado (la IA gratuita admite poco texto de golpe) ---------- */
const CABE = 13000;          // letras de apuntes que caben en una petición a la IA gratuita
const TROZO = 9000;          // tamaño de cada trozo al condensar
function firmaApuntes(fs) {  // igual que en el servidor
  const s = fs.filter(f => f.texto.trim()).sort((a, b) => a.id.localeCompare(b.id)).map(f => `${f.id}:${f.texto.length}`).join('|');
  let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(16) + '-' + s.length;
}
function trocear(texto, tam) {
  const partes = []; let resto = texto;
  while (resto.length > tam) {
    let corte = resto.lastIndexOf('\n---', tam);
    if (corte < tam * 0.5) corte = resto.lastIndexOf('\n\n', tam);
    if (corte < tam * 0.5) corte = resto.lastIndexOf('\n', tam);
    if (corte < tam * 0.5) corte = tam;
    partes.push(resto.slice(0, corte)); resto = resto.slice(corte);
  }
  if (resto.trim()) partes.push(resto);
  return partes;
}
async function condensar(texto, nombre, avisa) {
  let actual = texto, ronda = 0;
  while (actual.length > CABE - 1500 && ronda < 3) {
    ronda++;
    const trozos = trocear(actual, TROZO);
    const objetivo = Math.max(1500, Math.floor((CABE - 2000) / trozos.length));
    const salida = [];
    for (const [i, tr] of trozos.entries()) {
      avisa(`Parte ${i + 1} de ${trozos.length}${ronda > 1 ? ' (repaso)' : ''}`);
      const r = await ai(`Estos son los apuntes de un estudiante del tema «${nombre}» (parte ${i + 1} de ${trozos.length}):

${tr}

===============
Conviértelos en un ESQUEMA DE ESTUDIO completo para poder estudiar sin el original:
- Conserva TODAS las definiciones, clasificaciones, tipos, comandos y su sintaxis, fórmulas, datos importantes y un ejemplo clave de cada cosa.
- Quita relleno, repeticiones, índices, portadas y textos legales.
- Markdown con títulos ### y listas, frases muy cortas.
- Extensión máxima: unas ${Math.round(objetivo / 6)} palabras.
Devuelve SOLO el esquema.`, { max: 2500 });
      salida.push(r.trim());
    }
    actual = salida.join('\n\n');
  }
  return actual;
}
async function prepararApuntes(aid, temaIds) {
  const temas = temasDe(aid).filter(t => !temaIds || temaIds.includes(t.id));
  if (!temas.length) return;
  const { data, error } = await sb.from('estudio_fotos').select('id,tema_id,texto,orden,created_at,tipo,nombre').in('tema_id', temas.map(t => t.id)).eq('estado', 'ok');
  if (error || !data) return;
  const total = data.reduce((n, f) => n + f.texto.length, 0);
  if (total <= CABE) return;   // cabe todo: no hace falta preparar nada
  const reparto = Math.max(3000, Math.floor(CABE / temas.length));
  const tituloAntes = $('#busyT').textContent, subAntes = $('#busyS').textContent, visible = !$('#busy').classList.contains('hide');
  try {
    for (const t of temas) {
      const fs = data.filter(f => f.tema_id === t.id && f.texto.trim()).sort((a, b) => a.orden - b.orden || a.created_at.localeCompare(b.created_at));
      const largo = fs.reduce((n, f) => n + f.texto.length, 0);
      if (largo <= reparto) continue;
      const fir = firmaApuntes(fs);
      if (t.condensado && t.condensado_firma === fir) continue;   // ya preparado y al día
      const texto = fs.map(f => f.tipo === 'documento' ? `\n--- Documento: ${f.nombre} ---\n${f.texto.trim()}\n` : `\n--- Página ---\n${f.texto.trim()}\n`).join('');
      const cond = await condensar(texto, t.nombre, paso => busy(`Preparando tus apuntes de «${t.nombre}»…`, `Son muy largos para la IA gratuita, así que hago un esquema completo. Solo se hace una vez. ${paso}`));
      await sb.from('estudio_temas').update({ condensado: cond, condensado_firma: fir }).eq('id', t.id);
      t.condensado = cond; t.condensado_firma = fir;
    }
  } finally { if (visible) busy(tituloAntes, subAntes); else busy(false); }
}
function parseJSON(t) {
  t = String(t).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < 0) throw new Error('sin json');
  return JSON.parse(t.slice(a, b + 1));
}
function aiErr(e) {
  const c = e && e.code;
  toast(c === 'sin_clave' ? 'La IA todavía no está activada.' :
        c === 'limite' ? 'La IA gratuita ha llegado a su límite por ahora. Prueba en un rato.' :
        c === 'imagen_grande' ? 'Las fotos son demasiado grandes, prueba con menos.' :
        c === "sesion" ? "Vuelve a iniciar sesión." : c === "clave_mala" ? "La clave de la IA no es válida." : c === "pago" ? "La IA pide créditos de pago." : c === 'tiempo' ? 'La IA está tardando demasiado, prueba otra vez' : 'No se pudo, prueba otra vez', 4500);
}
// ¿Hay páginas ya leídas en estos temas?
function hayApuntes(aid, temaIds) {
  return S.fotos.some(f => f.asignatura_id === aid && f.estado === 'ok' && (!temaIds || temaIds.includes(f.tema_id)));
}

// Texto de los apuntes (lo que la IA leyó de las fotos), por temas
async function apuntesDe(aid, temaIds) {
  const temas = temasDe(aid).filter(t => !temaIds || temaIds.includes(t.id));
  if (!temas.length) return '';
  const { data, error } = await sb.from('estudio_fotos').select('tema_id,texto,orden,created_at,tipo,nombre').in('tema_id', temas.map(t => t.id)).eq('estado', 'ok');
  if (error) throw { code: 'red' };
  let out = '';
  for (const t of temas) {
    const fs = data.filter(f => f.tema_id === t.id && f.texto.trim()).sort((a, b) => a.orden - b.orden || a.created_at.localeCompare(b.created_at));
    if (!fs.length) continue;
    out += `\n\n=============== TEMA: ${t.nombre} ===============\n`;
    fs.forEach((f, i) => { out += f.tipo === 'documento' ? `\n--- Documento: ${f.nombre} ---\n${f.texto.trim()}\n` : `\n--- Página ${i + 1} ---\n${f.texto.trim()}\n`; });
  }
  return out.slice(0, 220000);
}

/* ---------- leer fotos de apuntes (transcripción) ---------- */
const P_TRANSCRIBIR = `Esta foto es una página de los apuntes de un estudiante.
Transcribe FIELMENTE todo su contenido a Markdown, en el mismo orden en que aparece:
- Mantén títulos, apartados, listas, numeraciones, tablas y lo subrayado o destacado (en **negrita**).
- Fórmulas y expresiones matemáticas en LaTeX ($...$ o $$...$$).
- Si hay dibujos, esquemas, mapas conceptuales, gráficas o diagramas, descríbelos con detalle útil para estudiar entre corchetes: [Esquema: ...].
- Si una palabra no se lee, escribe [ilegible]. No resumas, no expliques, no añadas nada que no esté.
- Si la foto no tiene apuntes (está en blanco o es otra cosa), responde solo: [Sin apuntes en esta foto]
Devuelve SOLO la transcripción.`;
let leyendo = false;
async function leerPendientes(ids) {
  if (leyendo) return; leyendo = true;
  try {
    const cola = S.fotos.filter(f => f.tipo !== 'documento' && (ids ? ids.includes(f.id) : f.estado === 'pendiente'));
    let n = 0;
    for (const f of cola) {
      n++;
      busy('Leyendo tus apuntes…', `Foto ${n} de ${cola.length}. La IA pasa la foto a texto para poder explicártela.`);
      try {
        const texto = await ai(P_TRANSCRIBIR, { fotos: [f.path], max: 8000 });
        await q(sb.from('estudio_fotos').update({ texto, estado: 'ok' }).eq('id', f.id));
        f.estado = 'ok';
      } catch (e) {
        await sb.from('estudio_fotos').update({ estado: 'error' }).eq('id', f.id);
        f.estado = 'error';
        if (e && e.code === 'limite') { aiErr(e); break; }
      }
      if (cur().v === 'tema') render();
    }
  } finally { leyendo = false; busy(false); render(); }
  const malas = S.fotos.filter(f => f.estado === 'error').length;
  if (malas) toast(malas + ' foto(s) no se pudieron leer. Tócalas para reintentar.');
}

/* ---------- navegación ---------- */
let stack = [{ v: 'hoy' }];
const cur = () => stack[stack.length - 1];
function go(v, o = {}) { stack.push({ v, ...o }); history.pushState({ n: stack.length }, ''); render(); window.scrollTo(0, 0); }
function tab(v) { stack = [{ v }]; render(); window.scrollTo(0, 0); }
window.addEventListener('popstate', () => {
  if (!$('#viewer').classList.contains('hide')) { $('#viewer').classList.add('hide'); return; }
  if (!$('#modal').classList.contains('hide')) { closeModal(); history.pushState({ n: stack.length }, ''); return; }
  if (stack.length > 1) { stack.pop(); render(); }
});
$('#backBtn').onclick = () => history.back();
$('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) tab(b.dataset.tab); });

function setTop(title, back) {
  $('#topTitle').textContent = title;
  $('#backBtn').classList.toggle('hide', !back);
  const raiz = stack[0].v;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === raiz));
}

function render() {
  const c = cur(), V = $('#view');
  document.body.classList.toggle('ancho', c.v === 'lector');
  if (c.v === 'asig' && !asigOf(c.id)) { stack.pop(); return render(); }
  if (c.v === 'tema' && !temaOf(c.id)) { stack.pop(); return render(); }
  ({ hoy: vHoy, asigs: vAsigs, asig: vAsig, tema: vTema, tests: vTests, lector: vLector, test: vTest })[c.v](V, c);
}

/* ================= VISTA: HOY ================= */
function actividadDe(dia) {
  return S.fotos.filter(f => esDeDia(f.created_at, dia)).length +
         S.expl.filter(x => esDeDia(x.created_at, dia)).length +
         S.plan.filter(p => p.hecho && esDeDia(p.hecho_at, dia)).length;
}
function taskHTML(p, conAsig = true) {
  const a = asigOf(p.asignatura_id) || {}, t = temaOf(p.tema_id);
  const ico = { estudiar: '📖', repasar: '🔁', ejercicios: '✏️', simulacro: '🎯', examen: '🏁' }[p.tipo] || '📖';
  return `<div class="task ${p.hecho ? 'done' : ''}" style="--c:${esc(a.color)}">
    ${p.tipo === 'examen' ? '<span style="font-size:24px">🏁</span>' : `<input type="checkbox" data-act="toggleTask" data-id="${p.id}" ${p.hecho ? 'checked' : ''} aria-label="Hecho">`}
    <div class="tt tap" data-act="openTask" data-id="${p.id}">${ico} ${esc(p.texto)}${conAsig ? `<small>${esc(a.emoji || '')} ${esc(a.nombre || '')}${t ? '' : ''}</small>` : ''}</div>
  </div>`;
}
function vHoy(V) {
  setTop('Hoy', false);
  const hoy = hoyStr(), h = new Date().getHours();
  const nombre = (user.user_metadata?.nombre || '').split(' ')[0];
  const saludo = h < 13 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches';
  if (!S.asigs.length) {
    V.innerHTML = `<h2 style="font-size:26px">${saludo}${nombre ? ', ' + esc(nombre) : ''} 👋</h2>
      <div class="card stack" style="margin-top:16px">
        <h3>Empecemos 📚</h3>
        <p style="margin:0">1. Crea tus <b>asignaturas</b> y pon la fecha del examen.<br>2. Dentro de cada una, crea los <b>temas</b> y sube <b>fotos de tus apuntes</b>.<br>3. Pide <b>resúmenes</b> o que te <b>explique</b> lo que no entiendas, sube tus <b>ejercicios</b> y haz el <b>test del día</b>.</p>
        <button class="btn p" data-act="newAsig">➕ Crear mi primera asignatura</button>
      </div>`;
    return;
  }
  const examenes = S.asigs.filter(a => a.examen && diasHasta(a.examen) >= 0).sort((a, b) => a.examen.localeCompare(b.examen));
  const deHoy = S.plan.filter(p => p.fecha === hoy).sort((a, b) => a.hecho - b.hecho);
  const atras = S.plan.filter(p => p.fecha < hoy && !p.hecho && p.tipo !== 'examen');
  const hechas = deHoy.filter(p => p.hecho).length;

  // Test del día
  const testHoy = S.tests.find(t => t.tipo === 'diario' && t.fecha === hoy);
  const actHoy = actividadDe(hoy), ayer = addDays(hoy, -1);
  const actAyer = actividadDe(ayer), testAyer = S.tests.find(t => t.tipo === 'diario' && t.fecha === ayer);
  let tc;
  if (testHoy && testHoy.total != null && testHoy.aciertos != null) {
    tc = `<div class="testcard calm"><h3>✅ Test de hoy hecho</h3><p style="margin:0 0 12px">Has sacado <b>${testHoy.aciertos}/${testHoy.total}</b>. ${testHoy.aciertos / testHoy.total >= .8 ? '¡Muy bien!' : 'Repasa lo que fallaste.'}</p>
      <div class="row"><button class="btn sm" data-act="openTest" data-id="${testHoy.id}">Ver resultado</button><button class="btn sm p" data-act="testDia" data-dia="${hoy}">Hacer otro</button></div></div>`;
  } else if (testHoy) {
    tc = `<div class="testcard"><h3>📝 Test del día a medias</h3><p style="margin:0 0 12px">Termina el test de hoy para repasar lo que has estudiado.</p><button class="btn" data-act="openTest" data-id="${testHoy.id}">Continuar el test</button></div>`;
  } else {
    const tarde = h >= 17;
    tc = `<div class="testcard ${actHoy || tarde ? '' : 'calm'}"><h3>📝 Test del día</h3>
      <p style="margin:0 0 12px">${actHoy ? `Hoy has hecho <b>${actHoy}</b> ${actHoy === 1 ? 'cosa' : 'cosas'} (apuntes, explicaciones, tareas). ${tarde ? '¡Es buen momento para repasarlo con un test!' : 'Cuando termines de estudiar, haz el test para fijarlo.'}` : 'Cuando estudies algo hoy, aquí tendrás un test tipo test para repasarlo. Si quieres, puedes hacer ya uno de repaso.'}</p>
      <button class="btn" data-act="testDia" data-dia="${hoy}">${actHoy ? 'Hacer el test de hoy' : 'Test de repaso'}</button></div>`;
  }
  if (!testAyer && actAyer) tc += `<div class="item" style="margin-top:10px"><span style="font-size:24px">⏰</span><div class="tx"><b>Te quedó el test de ayer</b><span class="mute">Repasa lo que hiciste ayer</span></div><button class="btn sm p" data-act="testDia" data-dia="${ayer}">Hacer</button></div>`;

  V.innerHTML = `
    <h2 style="font-size:26px">${saludo}${nombre ? ', ' + esc(nombre) : ''} 👋</h2>
    <p class="mute" style="margin:2px 0 14px">${fechaBonita(hoy)[0].toUpperCase() + fechaBonita(hoy).slice(1)}</p>
    ${examenes.length ? `<div class="exams">${examenes.map(a => `<div class="exam tap ${diasHasta(a.examen) <= 3 ? 'near' : ''}" style="--c:${esc(a.color)}" data-act="openAsig" data-id="${a.id}"><span class="mute">${esc(a.emoji)} ${esc(a.nombre)}</span><b>${faltan(a.examen)}</b><span class="mute">Examen · ${fechaCorta(a.examen)}</span></div>`).join('')}</div>` : ''}
    <div style="margin-top:14px">${tc}</div>
    <h3 class="sec">📅 Para hoy ${deHoy.length ? `<span class="chip ${hechas === deHoy.length ? 'ok' : ''}">${hechas}/${deHoy.length}</span>` : ''}</h3>
    ${deHoy.length ? `<div class="list">${deHoy.map(p => taskHTML(p)).join('')}</div>` :
      `<div class="card mute">No tienes tareas para hoy. ${S.asigs.some(a => a.examen) ? 'Puedes crear el plan de estudio desde cada asignatura (pestaña «Plan»).' : 'Pon la fecha del examen en tus asignaturas y te preparo un plan de estudio día a día.'}</div>`}
    ${atras.length ? `<h3 class="sec">⚠️ Pendientes de otros días <span class="chip warn">${atras.length}</span></h3><div class="list">${atras.map(p => taskHTML(p)).join('')}</div>` : ''}
  `;
}

/* ================= VISTA: ASIGNATURAS ================= */
const EMOJIS = ['📘','📗','📕','📙','🧮','🔬','🧪','🧬','🌍','🏛️','💻','🗄️','📊','⚖️','🎨','🎵','🗣️','✍️','🧠','⚙️','💼','🩺','📐','⚽'];
const COLORES = ['#3b4cca','#2f9e6a','#e0533d','#e8a317','#8b4fd8','#1f8fb8','#d6407f','#5a6577'];
function vAsigs(V) {
  setTop('Asignaturas', false);
  V.innerHTML = `
    <div class="list">${S.asigs.map(a => {
      const nt = temasDe(a.id).length, nf = S.fotos.filter(f => f.asignatura_id === a.id).length;
      const pl = S.plan.filter(p => p.asignatura_id === a.id && p.tipo !== 'examen'), ph = pl.filter(p => p.hecho).length;
      return `<div class="card asig tap" style="--c:${esc(a.color)}" data-act="openAsig" data-id="${a.id}">
        <div class="em">${esc(a.emoji)}</div>
        <div class="grow"><h3>${esc(a.nombre)}</h3>
          <div class="mute">${nt} ${nt === 1 ? 'tema' : 'temas'} · ${nf} ${nf === 1 ? 'foto' : 'fotos'}${pl.length ? ` · plan ${Math.round(ph / pl.length * 100)}%` : ''}</div>
          ${a.examen ? `<span class="chip ${diasHasta(a.examen) <= 3 && diasHasta(a.examen) >= 0 ? 'warn' : ''}" style="margin-top:6px">🗓️ Examen ${fechaCorta(a.examen)} · ${faltan(a.examen)}</span>` : ''}
        </div><span style="font-size:22px;color:var(--mute)">›</span></div>`;
    }).join('') || `<div class="empty"><b>📚</b>Aún no tienes asignaturas.</div>`}</div>
    <button class="btn p full" style="margin-top:16px" data-act="newAsig">➕ Nueva asignatura</button>`;
}
function formAsig(a) {
  a = a || { nombre: '', emoji: '📘', color: COLORES[0], examen: '' };
  openModal(`<h3>${a.id ? 'Editar asignatura' : 'Nueva asignatura'}</h3>
    <label>Nombre<input id="fNom" maxlength="60" value="${esc(a.nombre)}" placeholder="Ej: Bases de Datos"></label>
    <div><b style="font-size:15px">Icono</b><div class="pick" id="fEmo" style="margin-top:6px">${EMOJIS.map(e => `<button type="button" class="${e === a.emoji ? 'on' : ''}">${e}</button>`).join('')}</div></div>
    <div><b style="font-size:15px">Color</b><div class="pick col" id="fCol" style="margin-top:6px">${COLORES.map(c => `<button type="button" data-c="${c}" class="${c === a.color ? 'on' : ''}" style="background:${c}" aria-label="Color"></button>`).join('')}</div></div>
    <label>Fecha del examen <span class="mute" style="font-weight:600">(opcional, la puedes poner luego)</span><input id="fExa" type="date" value="${esc(a.examen || '')}" min="${hoyStr()}"></label>
    <button class="btn p" id="fOk">${a.id ? 'Guardar' : 'Crear asignatura'}</button>
    ${a.id ? `<button class="btn ghost" id="fDel" style="color:var(--bad)">🗑️ Borrar asignatura</button>` : ''}`);
  let emo = a.emoji, col = a.color;
  $('#fEmo').onclick = e => { const b = e.target.closest('button'); if (!b) return; emo = b.textContent; $('#fEmo').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); };
  $('#fCol').onclick = e => { const b = e.target.closest('button'); if (!b) return; col = b.dataset.c; $('#fCol').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); };
  $('#fNom').focus();
  $('#fOk').onclick = async () => {
    const nombre = $('#fNom').value.trim(); if (!nombre) { $('#fNom').focus(); return; }
    const examen = $('#fExa').value || null;
    const row = { nombre, emoji: emo, color: col, examen };
    if (a.id) {
      const cambiaExamen = (a.examen || null) !== examen;
      await q(sb.from('estudio_asignaturas').update(row).eq('id', a.id)); Object.assign(a, row); closeModal(); render();
      if (cambiaExamen && examen && S.plan.some(p => p.asignatura_id === a.id)) {
        openModal(`<h3>Has cambiado la fecha del examen</h3><p style="margin:0">¿Rehago el plan de estudio para que llegue bien a la nueva fecha? (Lo que ya hayas marcado como hecho se queda.)</p>
          <div class="row"><button class="btn grow" id="xNo">No</button><button class="btn p grow" id="xSi">Sí, rehacer</button></div>`);
        $('#xNo').onclick = closeModal; $('#xSi').onclick = () => { closeModal(); generarPlan(a); };
      }
    } else {
      const d = await q(sb.from('estudio_asignaturas').insert(row).select().single());
      S.asigs.push(d); closeModal(); go('asig', { id: d.id, sub: 'apuntes' });
      toast('Ahora crea los temas y sube fotos de tus apuntes');
    }
  };
  if (a.id) $('#fDel').onclick = () => {
    openModal(`<h3>¿Borrar «${esc(a.nombre)}»?</h3><p style="margin:0">Se borrarán sus temas, fotos de apuntes, explicaciones, plan y tests. No se puede deshacer.</p>
      <div class="row"><button class="btn grow" id="xNo">Cancelar</button><button class="btn p grow" id="xSi" style="background:var(--bad)">Borrar</button></div>`);
    $('#xNo').onclick = closeModal;
    $('#xSi').onclick = async () => {
      busy('Borrando…');
      try {
        const paths = S.fotos.filter(f => f.asignatura_id === a.id).map(f => f.path).concat(S.expl.filter(x => x.asignatura_id === a.id).flatMap(x => x.fotos || []));
        await q(sb.from('estudio_asignaturas').delete().eq('id', a.id));
        await borrarArchivos(paths).catch(() => {});
        await loadAll(); closeModal(); tab('asigs'); toast('Asignatura borrada');
      } finally { busy(false); }
    };
  };
}

/* ================= VISTA: UNA ASIGNATURA ================= */
function vAsig(V, c) {
  const a = asigOf(c.id); setTop(a.nombre, true);
  const sub = c.sub || 'apuntes';
  const temas = temasDe(a.id);
  let body = '';
  if (sub === 'apuntes') {
    body = `
      ${temas.length ? `<div class="acts" style="margin-bottom:14px">
        <button class="act" data-act="explicar" data-modo="resumen" data-asig="${a.id}"><b>📄</b><strong>Resumen</strong><span>De toda la asignatura o de los temas que elijas</span></button>
        <button class="act" data-act="explicar" data-modo="explicacion" data-asig="${a.id}"><b>🧠</b><strong>Explícame algo</strong><span>Lo que no entiendas, muy bien explicado</span></button>
      </div>` : ''}
      <div class="list">${temas.map((t, i) => {
        const fs = fotosDe(t.id), pend = fs.filter(f => f.estado !== 'ok').length;
        return `<div class="item tap" data-act="openTema" data-id="${t.id}">
          <span class="chip" style="min-width:34px;justify-content:center">${i + 1}</span>
          <div class="tx"><b>${esc(t.nombre)}</b><span class="mute">${fs.length} ${fs.length === 1 ? 'foto' : 'fotos'}${pend ? ` · ${pend} sin leer` : ''}</span></div>
          <button class="btn sm ghost" data-act="delTema" data-id="${t.id}" aria-label="Borrar tema" title="Borrar tema" style="color:var(--bad);font-size:18px">🗑️</button>
          <span style="font-size:22px;color:var(--mute)">›</span></div>`;
      }).join('') || `<div class="empty"><b>🗂️</b>Crea los temas de la asignatura (Tema 1, Tema 2…) y dentro sube las fotos de tus apuntes.</div>`}</div>
      <button class="btn p full" style="margin-top:14px" data-act="newTema" data-asig="${a.id}">➕ Nuevo tema</button>`;
  } else if (sub === 'ejercicios') {
    const ej = S.expl.filter(x => x.asignatura_id === a.id && (x.tipo === 'ejercicio' || x.tipo === 'correccion'));
    body = `<div class="card stack"><h3>✏️ Ayuda con ejercicios</h3>
        <p style="margin:0" class="mute">Haz una foto al ejercicio que no entiendas y te lo explico paso a paso usando tus apuntes. Si ya lo has hecho, sube también tu solución y te lo corrijo.</p>
        <button class="btn p" data-act="newEjer" data-asig="${a.id}">📷 Subir un ejercicio</button></div>
      <h3 class="sec">Tus ejercicios</h3>
      <div class="list">${ej.map(x => histItem(x)).join('') || '<p class="mute">Aún no has subido ejercicios.</p>'}</div>`;
  } else if (sub === 'plan') {
    const pl = S.plan.filter(p => p.asignatura_id === a.id), hoy = hoyStr();
    const vis = pl.filter(p => p.fecha >= hoy || !p.hecho);
    const dias = [...new Set(vis.map(p => p.fecha))].sort();
    const tot = pl.filter(p => p.tipo !== 'examen'), hech = tot.filter(p => p.hecho).length;
    body = `<div class="card stack">
        <label>🗓️ Fecha del examen<input type="date" id="pExa" value="${esc(a.examen || '')}" min="${hoy}"></label>
        ${a.examen ? `<p style="margin:0"><b>${faltan(a.examen)}</b> · ${fechaBonita(a.examen)}</p>` : '<p class="mute" style="margin:0">Pon la fecha y te reparto los temas día a día hasta el examen, con repasos y un simulacro al final.</p>'}
        <button class="btn p" data-act="genPlan" data-asig="${a.id}">${pl.length ? '🔄 Rehacer el plan' : '✨ Crear mi plan de estudio'}</button>
        ${tot.length ? `<div><div class="mute">Progreso del plan: ${hech}/${tot.length}</div><div class="prog"><i style="width:${Math.round(hech / tot.length * 100)}%"></i></div></div>` : ''}
      </div>
      ${dias.map(d => `<h3 class="sec">${d < hoy ? '⚠️ ' : ''}${diaRel(d)} ${d !== hoy && diasHasta(d) > 1 ? '' : `<span class="mute" style="font-weight:600;font-size:14px">${fechaCorta(d)}</span>`}</h3>
        <div class="list">${vis.filter(p => p.fecha === d).map(p => taskHTML(p, false)).join('')}</div>`).join('')}`;
  } else {
    const hs = S.expl.filter(x => x.asignatura_id === a.id && x.tipo !== 'ejercicio' && x.tipo !== 'correccion');
    const ts = S.tests.filter(t => t.asignatura_id === a.id);
    body = `<h3 class="sec">📄 Resúmenes y explicaciones</h3><div class="list">${hs.map(x => histItem(x)).join('') || '<p class="mute">Todavía nada.</p>'}</div>
      <h3 class="sec">📝 Tests</h3><div class="list">${ts.map(t => testItem(t)).join('') || '<p class="mute">Todavía no has hecho tests de esta asignatura.</p>'}</div>
      <button class="btn full" style="margin-top:14px" data-act="simulacro" data-asig="${a.id}">🎯 Simulacro de examen</button>`;
  }
  V.innerHTML = `
    <div class="hero" style="--c:${esc(a.color)}"><span class="em">${esc(a.emoji)}</span>
      <h2>${esc(a.nombre)}</h2>
      <div class="row" style="margin-top:8px">${a.examen ? `<span class="chip">🗓️ Examen ${fechaCorta(a.examen)} · ${faltan(a.examen)}</span>` : `<span class="chip tap" data-act="editAsig" data-id="${a.id}">➕ Poner fecha de examen</span>`}
      <span class="chip tap" data-act="editAsig" data-id="${a.id}">✏️ Editar</span></div>
    </div>
    <div class="subtabs" id="subtabs">${[['apuntes', '🗂️ Apuntes'], ['ejercicios', '✏️ Ejercicios'], ['plan', '🗓️ Plan'], ['historial', '🕘 Historial']].map(([k, l]) => `<button data-sub="${k}" class="${k === sub ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div style="margin-top:10px">${body}</div>`;
  $('#subtabs').onclick = e => { const b = e.target.closest('button'); if (b) { c.sub = b.dataset.sub; render(); } };
  const pe = $('#pExa');
  if (pe) pe.onchange = async () => { a.examen = pe.value || null; await q(sb.from('estudio_asignaturas').update({ examen: a.examen }).eq('id', a.id)); render(); };
}
const TIPOS = { resumen: ['📄', 'Resumen'], resumen_parte: ['✂️', 'Resumen de una parte'], explicacion: ['🧠', 'Explicación'], ejercicio: ['✏️', 'Ejercicio explicado'], correccion: ['✅', 'Ejercicio corregido'], duda: ['❓', 'Duda'] };
function histItem(x) {
  const t = TIPOS[x.tipo] || ['📄', ''], tema = temaOf(x.tema_id);
  return `<div class="item tap" data-act="openExpl" data-id="${x.id}"><span style="font-size:24px">${t[0]}</span>
    <div class="tx"><b>${esc(x.pregunta || t[1])}</b><span class="mute">${t[1]}${tema ? ' · ' + esc(tema.nombre) : ''} · ${diaRel(ymd(new Date(x.created_at)))}</span></div><span style="color:var(--mute)">›</span></div>`;
}
function testItem(t) {
  const a = asigOf(t.asignatura_id);
  const nota = t.total ? Math.round(t.aciertos / t.total * 100) / 10 : null;
  return `<div class="item tap" data-act="openTest" data-id="${t.id}"><span style="font-size:24px">${t.tipo === 'diario' ? '📅' : t.tipo === 'simulacro' ? '🎯' : '📝'}</span>
    <div class="tx"><b>${esc(t.titulo || 'Test')}</b><span class="mute">${a ? esc(a.emoji + ' ' + a.nombre) + ' · ' : ''}${diaRel(t.fecha)}</span></div>
    ${nota != null ? `<span class="chip ${nota >= 5 ? 'ok' : 'warn'}">${t.aciertos}/${t.total}</span>` : '<span class="chip">Sin terminar</span>'}</div>`;
}

/* ---------- temas ---------- */
function formTema(aid, t) {
  openModal(`<h3>${t ? 'Editar tema' : 'Nuevo tema'}</h3>
    <label>Nombre del tema<input id="tNom" maxlength="80" value="${esc(t ? t.nombre : '')}" placeholder="Ej: Tema 3 · Normalización"></label>
    <button class="btn p" id="tOk">${t ? 'Guardar' : 'Crear tema'}</button>
    ${t ? `<div class="row"><button class="btn grow" id="tUp">⬆️ Subir</button><button class="btn grow" id="tDown">⬇️ Bajar</button></div><button class="btn ghost" id="tDel" style="color:var(--bad)">🗑️ Borrar tema</button>` : ''}`);
  $('#tNom').focus();
  $('#tOk').onclick = async () => {
    const nombre = $('#tNom').value.trim(); if (!nombre) return;
    if (t) { await q(sb.from('estudio_temas').update({ nombre }).eq('id', t.id)); t.nombre = nombre; closeModal(); render(); }
    else {
      const orden = Math.max(0, ...temasDe(aid).map(x => x.orden)) + 1;
      const d = await q(sb.from('estudio_temas').insert({ asignatura_id: aid, nombre, orden }).select().single());
      S.temas.push(d); closeModal(); go('tema', { id: d.id });
    }
  };
  if (!t) return;
  const mover = async dir => {
    const ts = temasDe(aid), i = ts.findIndex(x => x.id === t.id), j = i + dir;
    if (j < 0 || j >= ts.length) return;
    ts.forEach((x, k) => x.orden = k); [ts[i].orden, ts[j].orden] = [ts[j].orden, ts[i].orden];
    await Promise.all(ts.map(x => sb.from('estudio_temas').update({ orden: x.orden }).eq('id', x.id)));
    toast(dir < 0 ? 'Tema subido' : 'Tema bajado');
  };
  $('#tUp').onclick = () => mover(-1); $('#tDown').onclick = () => mover(1);
  $('#tDel').onclick = () => borrarTema(t.id);
}
// Borrar un tema (desde la lista, desde dentro del tema o desde «Editar»)
function borrarTema(tid) {
  const t = temaOf(tid); if (!t) return;
  const n = fotosDe(tid).length;
  openModal(`<h3>🗑️ ¿Borrar «${esc(t.nombre)}»?</h3><p style="margin:0">Se borrarán también ${n === 1 ? 'su foto o documento de apuntes' : n ? `sus ${n} fotos y documentos de apuntes` : 'sus apuntes'}. Los resúmenes y tests que ya hiciste se quedan en el Historial. No se puede deshacer.</p>
    <div class="row"><button class="btn grow" id="xNo">Cancelar</button><button class="btn p grow" id="xSi" style="background:var(--bad)">Borrar tema</button></div>`);
  $('#xNo').onclick = closeModal;
  $('#xSi').onclick = async () => {
    const paths = fotosDe(tid).map(f => f.path);
    await q(sb.from('estudio_temas').delete().eq('id', tid));
    borrarArchivos(paths).catch(() => {});
    S.temas = S.temas.filter(x => x.id !== tid); S.fotos = S.fotos.filter(f => f.tema_id !== tid);
    S.plan.forEach(p => { if (p.tema_id === tid) p.tema_id = null; });
    closeModal();
    if (cur().v === 'tema' && cur().id === tid) history.back(); else render();
    toast('Tema borrado');
  };
}

/* ================= VISTA: UN TEMA ================= */
async function vTema(V, c) {
  const t = temaOf(c.id), a = asigOf(t.asignatura_id); setTop(t.nombre, true);
  const fs = fotosDe(t.id), ok = fs.filter(f => f.estado === 'ok').length;
  V.innerHTML = `
    <div class="row" style="justify-content:space-between"><span class="chip" style="background:color-mix(in srgb,${esc(a.color)} 18%,transparent)">${esc(a.emoji)} ${esc(a.nombre)}</span>
      <button class="btn sm" data-act="editTema" data-id="${t.id}">✏️ Editar</button></div>
    <h3 class="sec">📸 Apuntes <span class="chip">${fs.length}</span></h3>
    <div class="addph" style="grid-template-columns:1fr 1fr 1fr"><button class="btn p" data-act="addFotos" data-modo="cam">📷 Foto</button><button class="btn" data-act="addFotos" data-modo="gal">🖼️ Galería</button><button class="btn" data-act="addDocs">📄 Documento</button></div>
    <p class="mute" style="margin:6px 0 0">Documentos: PDF, Word (.docx), PowerPoint (.pptx) o texto (.txt).</p>
    <div class="photos" id="phs" style="margin-top:12px">${fs.map((f, i) => f.tipo === 'documento'
      ? `<button class="ph doc" data-act="verFoto" data-id="${f.id}"><b>${iconoDoc(f.nombre)}</b><small>${esc(f.nombre)}</small><span class="n">${i + 1}</span>${f.estado === 'ok' ? '' : '<i class="err">Sin texto</i>'}</button>`
      : `<button class="ph" data-act="verFoto" data-id="${f.id}"><img alt="Página ${i + 1}" data-path="${esc(f.path)}"><span class="n">${i + 1}</span>${f.estado === 'ok' ? '' : f.estado === 'error' ? '<i class="err">No leída · reintentar</i>' : '<i>Leyendo…</i>'}</button>`).join('')}</div>
    ${fs.length ? '' : '<p class="mute">Sube las páginas en orden. La IA lee cada foto o documento y lo pasa a texto para poder resumirlo y explicártelo.</p>'}
    ${fs.some(f => f.estado !== 'ok' && f.tipo !== 'documento') && !leyendo ? `<button class="btn full" style="margin-top:10px" data-act="leer" data-id="${t.id}">🔁 Leer las fotos pendientes</button>` : ''}
    <h3 class="sec">✨ Estudiar este tema</h3>
    <div class="acts">
      <button class="act big" data-act="explicar" data-modo="explicacion" data-asig="${a.id}" data-tema="${t.id}"><b>🧠</b><strong>Explícame una parte</strong><span>Dime qué no entiendes y te lo explico paso a paso, con ejemplos</span></button>
      <button class="act" data-act="explicar" data-modo="resumen" data-asig="${a.id}" data-tema="${t.id}"><b>📄</b><strong>Resumen del tema</strong><span>${resumenGuardado([t.id]) ? 'Ya hecho · ábrelo' : 'Lo importante, ordenado'}</span></button>
      <button class="act" data-act="resumenSencillo" data-asig="${a.id}" data-tema="${t.id}"><b>🐣</b><strong>Resumen sencillo</strong><span>${(() => { const r = resumenGuardado([t.id]); return r && S.expl.some(x => x.origen_id === r.id) ? 'Ya hecho · ábrelo' : 'Lo mismo, pero muy fácil y con esquemas'; })()}</span></button>
      <button class="act" data-act="explicar" data-modo="resumen_parte" data-asig="${a.id}" data-tema="${t.id}"><b>✂️</b><strong>Resumir una parte</strong><span>Solo lo que tú pidas</span></button>
      <button class="act" data-act="testTema" data-asig="${a.id}" data-tema="${t.id}"><b>📝</b><strong>Test del tema</strong><span>10 preguntas tipo test</span></button>
      <button class="act" data-act="verTexto" data-id="${t.id}" style="grid-column:1/-1"><b>🔤</b><strong>Texto leído</strong><span>${ok} de ${fs.length} leídos</span></button>
    </div>
    <button class="btn ghost full" data-act="delTema" data-id="${t.id}" style="color:var(--bad);margin-top:18px">🗑️ Borrar este tema</button>`;
  const imgs = [...V.querySelectorAll('img[data-path]')];
  if (imgs.length) { const u = await urls(imgs.map(i => i.dataset.path)); imgs.forEach(i => i.src = u[i.dataset.path]); }
}
async function addFotos(tid, modo) {
  const files = await pickFiles(modo); if (!files.length) return;
  const t = temaOf(tid); const nuevos = [];
  try {
    let n = 0, orden = Math.max(0, ...fotosDe(tid).map(f => f.orden)) + 1;
    for (const f of files) {
      n++; busy('Subiendo fotos…', `Foto ${n} de ${files.length}`);
      const blob = await compress(f);
      const path = await upload(blob, `${t.asignatura_id}/${tid}`);
      const d = await q(sb.from('estudio_fotos').insert({ asignatura_id: t.asignatura_id, tema_id: tid, path, orden: orden++ }).select('id,asignatura_id,tema_id,path,estado,orden,created_at,tipo,nombre').single());
      S.fotos.push(d); nuevos.push(d.id);
    }
  } catch (e) { busy(false); render(); return; }
  render();
  await leerPendientes(nuevos);
  if (modo === 'cam') toast('¿Más páginas? Pulsa otra vez «Hacer foto»');
}
/* ---------- documentos: PDF, Word, PowerPoint y texto ---------- */
const iconoDoc = n => /\.pdf$/i.test(n) ? '📕' : /\.docx?$/i.test(n) ? '📘' : /\.pptx?$/i.test(n) ? '📙' : '📄';
const ACEPTA_DOCS = '.pdf,.docx,.pptx,.txt,.md,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation';
function pickDocs(multiple = true) {
  return new Promise(res => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = ACEPTA_DOCS; inp.multiple = multiple;
    inp.onchange = () => res([...inp.files]);
    inp.click();
  });
}
const cargado = {};
function cargaScript(url) {
  return cargado[url] ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = url; s.onload = res; s.onerror = () => rej(new Error('No se pudo cargar ' + url)); document.head.appendChild(s); });
}
let pdfjs = null;
async function pdfLib() {
  if (!pdfjs) {
    pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
  }
  return pdfjs;
}
// Devuelve { texto } o, si es un PDF escaneado (sin texto), { paginas: [imágenes] }
async function leerDocumento(file, maxPaginasFoto = 30) {
  const n = file.name.toLowerCase();
  if (/\.(txt|md)$/.test(n) || file.type.startsWith('text/')) return { texto: await file.text() };
  if (n.endsWith('.docx')) {
    await cargaScript('https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js');
    const buf = await file.arrayBuffer();
    const r = await window.mammoth.extractRawText({ arrayBuffer: buf });
    return { texto: r.value.replace(/\n{3,}/g, '\n\n') };
  }
  if (n.endsWith('.pptx')) {
    await cargaScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
    const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
    const slides = Object.keys(zip.files).filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
    let out = '';
    for (const [i, k] of slides.entries()) {
      const xml = new DOMParser().parseFromString(await zip.file(k).async('string'), 'application/xml');
      const parrafos = [...xml.getElementsByTagName('a:p')].map(p => [...p.getElementsByTagName('a:t')].map(t => t.textContent).join('')).filter(x => x.trim());
      const notas = zip.file(`ppt/notesSlides/notesSlide${i + 1}.xml`);
      let nt = '';
      if (notas) { const nx = new DOMParser().parseFromString(await notas.async('string'), 'application/xml'); nt = [...nx.getElementsByTagName('a:t')].map(t => t.textContent).join(' ').trim(); }
      out += `\n## Diapositiva ${i + 1}\n` + parrafos.map(p => '- ' + p).join('\n') + (nt && !/^\d+$/.test(nt) ? `\n\n> Notas: ${nt}` : '') + '\n';
    }
    return { texto: out };
  }
  if (n.endsWith('.pdf') || file.type === 'application/pdf') {
    const lib = await pdfLib();
    const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    let out = '', chars = 0;
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const t = tc.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      chars += t.length; out += `\n--- Página ${p} ---\n${t}\n`;
      $('#busyS').textContent = `Leyendo página ${p} de ${pdf.numPages}…`;
    }
    if (chars / pdf.numPages >= 40) return { texto: out };
    // PDF escaneado: se convierte cada página en imagen para que la IA la lea como una foto
    const paginas = [];
    for (let p = 1; p <= Math.min(pdf.numPages, maxPaginasFoto); p++) {
      $('#busyS').textContent = `PDF escaneado: preparando página ${p} de ${Math.min(pdf.numPages, maxPaginasFoto)}…`;
      const page = await pdf.getPage(p);
      const v1 = page.getViewport({ scale: 1 }), k = Math.min(2.5, 1600 / Math.max(v1.width, v1.height));
      const vp = page.getViewport({ scale: k });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      paginas.push(await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82)));
    }
    if (pdf.numPages > maxPaginasFoto) toast(`El PDF es escaneado y tiene ${pdf.numPages} páginas: se han subido las ${maxPaginasFoto} primeras.`, 5000);
    return { paginas };
  }
  throw new Error('formato');
}
async function addDocs(tid) {
  const files = await pickDocs(); if (!files.length) return;
  const t = temaOf(tid); const fotosNuevas = [];
  let orden = Math.max(0, ...fotosDe(tid).map(f => f.orden)) + 1, n = 0;
  try {
    for (const file of files) {
      n++; busy('Leyendo documento…', `${file.name} (${n} de ${files.length})`);
      if (file.size > 25 * 1024 * 1024) { toast(`«${file.name}» es demasiado grande (máximo 25 MB)`); continue; }
      let r;
      try { r = await leerDocumento(file); }
      catch (e) { toast(e.message === 'formato' ? `«${file.name}»: ese tipo de archivo no se puede leer. Usa PDF, Word (.docx), PowerPoint (.pptx) o .txt` : `No se pudo leer «${file.name}»`, 5000); continue; }
      if (r.paginas) {
        for (const [i, blob] of r.paginas.entries()) {
          $('#busyS').textContent = `Subiendo página ${i + 1} de ${r.paginas.length}…`;
          const path = await upload(blob, `${t.asignatura_id}/${tid}`);
          const d = await q(sb.from('estudio_fotos').insert({ asignatura_id: t.asignatura_id, tema_id: tid, path, orden: orden++, nombre: `${file.name} · pág. ${i + 1}` }).select('id,asignatura_id,tema_id,path,estado,orden,created_at,tipo,nombre').single());
          S.fotos.push(d); fotosNuevas.push(d.id);
        }
        continue;
      }
      const texto = (r.texto || '').trim().slice(0, 300000);
      const ext = (file.name.match(/\.[a-z0-9]+$/i) || ['.bin'])[0].toLowerCase();
      const path = `${user.id}/${t.asignatura_id}/${tid}/${uid()}${ext}`;
      const up = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream' });
      if (up.error) { toast('No se pudo subir el documento: ' + up.error.message); continue; }
      const d = await q(sb.from('estudio_fotos').insert({ asignatura_id: t.asignatura_id, tema_id: tid, path, orden: orden++, tipo: 'documento', nombre: file.name.slice(0, 120), texto, estado: texto ? 'ok' : 'error' }).select('id,asignatura_id,tema_id,path,estado,orden,created_at,tipo,nombre').single());
      S.fotos.push(d);
      if (!texto) toast(`«${file.name}» no tiene texto que se pueda leer`, 4500);
    }
  } finally { busy(false); render(); }
  if (fotosNuevas.length) await leerPendientes(fotosNuevas);
  else toast('Documento añadido ✅');
}
async function verDoc(f) {
  openModal(`<h3>${iconoDoc(f.nombre)} ${esc(f.nombre)}</h3>
    <p class="mute" style="margin:0">${f.estado === 'ok' ? 'El texto de este documento ya se usa para tus resúmenes, explicaciones y tests.' : 'No se ha podido sacar texto de este documento.'}</p>
    <button class="btn" id="dOpen">↗️ Abrir el documento</button>
    ${f.estado === 'ok' ? '<button class="btn" id="dTxt">🔤 Ver / corregir el texto</button>' : ''}
    <button class="btn ghost" id="dDel" style="color:var(--bad)">🗑️ Borrar documento</button>`);
  $('#dOpen').onclick = async () => { const u = await urls([f.path]); if (u[f.path]) window.open(u[f.path], '_blank'); else toast('No se pudo abrir'); };
  const dt = $('#dTxt'); if (dt) dt.onclick = async () => {
    const { data } = await sb.from('estudio_fotos').select('texto').eq('id', f.id).single();
    openModal(`<h3>Texto del documento</h3><p class="mute" style="margin:0">Puedes corregirlo o quitar lo que no sirva. Es lo que se usa para resumir y explicar.</p>
      <textarea id="tTx" style="min-height:50vh;font-size:15px">${esc(data?.texto || '')}</textarea><button class="btn p" id="tOk">Guardar</button>`);
    $('#tOk').onclick = async () => { await q(sb.from('estudio_fotos').update({ texto: $('#tTx').value }).eq('id', f.id)); closeModal(); toast('Texto guardado'); };
  };
  $('#dDel').onclick = async () => {
    if (!confirmarSimple()) return;
    await q(sb.from('estudio_fotos').delete().eq('id', f.id)); borrarArchivos([f.path]).catch(() => {});
    S.fotos = S.fotos.filter(x => x.id !== f.id); closeModal(); render(); toast('Documento borrado');
  };
}
async function verFoto(fid) {
  const f = S.fotos.find(x => x.id === fid); if (!f) return;
  if (f.tipo === 'documento') return verDoc(f);
  const u = await urls([f.path]); const vw = $('#viewer');
  vw.innerHTML = `<img src="${esc(u[f.path])}" alt="Foto de apuntes"><div class="bar">
    <button class="btn" id="vC">✕ Cerrar</button>
    ${f.estado === 'ok' ? '<button class="btn" id="vT">🔤 Ver / corregir texto</button>' : ''}
    <button class="btn" id="vR">🔁 ${f.estado === 'ok' ? 'Volver a leer' : 'Leer ahora'}</button>
    <button class="btn" id="vD" style="color:#ff8a8a">🗑️ Borrar</button></div>`;
  vw.classList.remove('hide'); history.pushState({ v: 1 }, '');
  const cerrar = () => { if (!vw.classList.contains('hide')) history.back(); };
  $('#vC').onclick = cerrar;
  $('#vR').onclick = () => { cerrar(); setTimeout(() => leerPendientes([f.id]), 50); };
  $('#vD').onclick = async () => {
    if (!confirmarSimple()) return;
    await q(sb.from('estudio_fotos').delete().eq('id', f.id)); borrarArchivos([f.path]).catch(() => {});
    S.fotos = S.fotos.filter(x => x.id !== f.id); cerrar(); setTimeout(render, 50); toast('Foto borrada');
  };
  const vt = $('#vT'); if (vt) vt.onclick = async () => {
    const { data } = await sb.from('estudio_fotos').select('texto').eq('id', f.id).single();
    cerrar();
    setTimeout(() => {
      openModal(`<h3>Texto leído de la foto</h3><p class="mute" style="margin:0">Si la IA ha leído algo mal, corrígelo aquí. Es lo que se usa para resumir y explicar.</p>
        <textarea id="tTx" style="min-height:45vh;font-size:15px">${esc(data?.texto || '')}</textarea><button class="btn p" id="tOk">Guardar</button>`);
      $('#tOk').onclick = async () => { await q(sb.from('estudio_fotos').update({ texto: $('#tTx').value }).eq('id', f.id)); closeModal(); toast('Texto guardado'); };
    }, 60);
  };
}
let _conf = 0;
function confirmarSimple() { const n = Date.now(); if (n - _conf < 4000) { _conf = 0; return true; } _conf = n; toast('Pulsa otra vez para confirmar'); return false; }

/* ================= EXPLICAR / RESUMIR ================= */
function formExplicar(aid, tid, modo) {
  const a = asigOf(aid), temas = temasDe(aid);
  if (!temas.length) { toast('Primero crea un tema y sube fotos de los apuntes'); return; }
  openModal(`<h3>${tid ? esc(temaOf(tid).nombre) : esc(a.nombre)}</h3>
    <div class="opt2" id="eModo">
      <button type="button" data-m="explicacion"><strong>🧠 Explícame una parte</strong><span>Una explicación a fondo: paso a paso, con ejemplos, trampas típicas y preguntas para comprobar que lo entiendes</span></button>
      <button type="button" data-m="resumen"><strong>📄 Resumen completo</strong><span>Todo lo importante ordenado, con esquema final y lo que más puede caer</span></button>
      <button type="button" data-m="resumen_parte"><strong>✂️ Resumen solo de lo que yo pida</strong><span>Tú dices qué parte y lo resumo</span></button>
    </div>
    <label id="eParteL">¿Qué parte? <textarea id="eParte" placeholder="Ej: la diferencia entre 2FN y 3FN, o la página donde explica las claves foráneas"></textarea></label>
    ${tid ? '' : `<div><b style="font-size:15px">¿De qué temas?</b><div class="checks" style="margin-top:6px">${temas.map(t => `<label><input type="checkbox" value="${t.id}" checked> ${esc(t.nombre)}</label>`).join('')}</div></div>`}
    <label>Nivel de la explicación<select id="eNivel"><option value="normal">Normal</option><option value="facil">Muy fácil, desde cero</option><option value="avanzado">Avanzado, para sacar nota</option></select></label>
    <button class="btn p" id="eGo">Empezar</button>`);
  let m = modo;
  const pon = () => {
    $('#eModo').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    $('#eParteL').classList.toggle('hide', m === 'resumen');
    $('#eParteL').firstChild.textContent = m === 'explicacion' ? '¿Qué quieres que te explique? ' : '¿Qué parte quieres resumir? ';
  };
  pon();
  $('#eModo').onclick = e => { const b = e.target.closest('button'); if (b) { m = b.dataset.m; pon(); } };
  $('#eGo').onclick = () => {
    const parte = $('#eParte').value.trim();
    if (m !== 'resumen' && !parte) { $('#eParte').focus(); toast(m === 'explicacion' ? 'Escribe qué quieres que te explique' : 'Escribe qué parte resumir'); return; }
    const temaIds = tid ? [tid] : [...$('#sheet').querySelectorAll('.checks input:checked')].map(i => i.value);
    if (!temaIds.length) { toast('Elige al menos un tema'); return; }
    const nivel = $('#eNivel').value;
    closeModal(); explicar({ aid, tid, temaIds, modo: m, parte, nivel });
  };
}
const NIVEL = { normal: '', facil: '\nNIVEL: el estudiante va muy perdido. Explícalo desde cero, con palabras muy sencillas, frases cortas y más analogías; no des nada por sabido.', avanzado: '\nNIVEL: el estudiante quiere sacar nota alta. Profundiza, matiza, relaciona con otros conceptos y añade detalles que un profesor exigente valoraría.' };
function promptExplicar({ modo, parte, nivel, asig, temasTxt }) {
  const cab = `Asignatura: ${asig}. Temas: ${temasTxt}.\n\nAPUNTES DEL ESTUDIANTE (transcritos de sus fotos):\n{{CTX0}}\n\n===============\n`;
  if (modo === 'resumen') return cab + `Haz un RESUMEN DE ESTUDIO completo de estos apuntes, pensado para preparar el examen.
Estructura:
# (título corto)
> En pocas palabras: la idea general en 2-3 frases.
## (un apartado por cada bloque importante, en el orden de los apuntes)
- Lo esencial de cada bloque, claro y concreto. Definiciones clave en **negrita**. Fórmulas en LaTeX. Usa tablas para comparar conceptos parecidos.
## 🎯 Lo que más puede caer en el examen
- Lista de los puntos más preguntables, con una frase de por qué.
## 🗺️ Esquema rápido
- Esquema en lista anidada de todo el tema para un repaso de un minuto.
No te dejes nada importante, pero no copies los apuntes: condensa.${NIVEL[nivel] || ''}`;
  if (modo === 'resumen_parte') return cab + `El estudiante quiere un RESUMEN SOLO DE ESTA PARTE: «${parte}».
Busca esa parte en los apuntes y resume únicamente eso (no el resto).
Estructura: # título · > idea en 2 frases · ## apartados con lo esencial (definiciones en **negrita**, fórmulas en LaTeX, tablas si ayudan) · ## 🎯 Lo más preguntable · ## 🗺️ Esquema rápido.
Si esa parte no aparece en los apuntes, dilo al principio y haz el resumen con lo que se sabe del tema.${NIVEL[nivel] || ''}`;
  return cab + `El estudiante te pide: «${parte}».
Explícaselo como el MEJOR profesor particular, para que lo entienda de verdad y sepa responderlo en el examen. Usa sus apuntes como base.
Estructura obligatoria:
# (título)
## 💡 En pocas palabras
La idea central en 2-3 frases muy sencillas.
## 🪜 Paso a paso
Explicación progresiva, de lo básico a lo complejo, sin saltarte pasos. Cada término nuevo, defínelo la primera vez. Explica el PORQUÉ de las cosas, no solo el qué. Usa listas numeradas y **negritas** para lo clave.
## 🧩 Una analogía
Compáralo con algo de la vida cotidiana para que se quede.
## 🔍 Ejemplo resuelto
Un ejemplo concreto (si es de cálculo o práctico, resuelto paso a paso como en un examen; si es teórico, un caso real).
## ⚠️ Errores típicos y trampas
Lo que suele confundir la gente y cómo evitarlo.
## 📝 Cómo te lo pueden preguntar
Formas en que suele aparecer en un examen y qué debe incluir una respuesta de 10.
## ✅ Comprueba que lo has entendido
3 preguntas cortas. Pon la respuesta de cada una oculta así (respeta las líneas en blanco):
<details><summary>Ver respuesta</summary>

respuesta

</details>
${NIVEL[nivel] || ''}`;
}
// Clave de un resumen: qué temas resume (siempre igual aunque cambie el orden)
const claveResumen = temaIds => 'resumen:' + [...temaIds].sort().join(',');
const resumenGuardado = temaIds => S.expl.find(x => x.clave === claveResumen(temaIds) && !x.origen_id);
async function explicar({ aid, tid, temaIds, modo, parte, nivel, rehacer, sinAbrir }) {
  const a = asigOf(aid);
  const clave = modo === 'resumen' ? claveResumen(temaIds) : null;
  const previo = clave ? resumenGuardado(temaIds) : null;
  if (previo && !rehacer) return abrirExpl(previo.id);   // ya está hecho: se abre el mismo
  busy(modo === 'explicacion' ? 'Preparando tu explicación…' : 'Haciendo el resumen…', 'Leyendo tus apuntes. Puede tardar hasta un minuto.');
  try {
    if (!hayApuntes(aid, temaIds)) { busy(false); toast('No hay apuntes leídos en esos temas. Sube fotos y espera a que se lean.', 4500); return; }
    const temasTxt = temaIds.map(id => temaOf(id)?.nombre).filter(Boolean).join(', ');
    const texto = await ai(promptExplicar({ modo, parte, nivel, asig: a.nombre, temasTxt }), { ctx: [{ t: 'apuntes', aid, temas: temaIds }], max: 16000 });
    const pregunta = modo === 'resumen' ? 'Resumen: ' + (tid ? temaOf(tid).nombre : temaIds.length === temasDe(aid).length ? 'toda la asignatura' : temasTxt) : parte;
    let d;
    if (previo) {
      // Rehacer: se reescribe el mismo resumen y se borra su versión sencilla (ya no vale)
      d = await q(sb.from('estudio_explicaciones').update({ respuesta: texto, pregunta: pregunta.slice(0, 300) }).eq('id', previo.id).select('id,asignatura_id,tema_id,tipo,pregunta,fotos,created_at,clave,origen_id').single());
      await sb.from('estudio_explicaciones').delete().eq('origen_id', previo.id);
      S.expl = S.expl.filter(x => x.origen_id !== previo.id && x.id !== previo.id);
    } else {
      d = await q(sb.from('estudio_explicaciones').insert({ asignatura_id: aid, tema_id: tid || (temaIds.length === 1 ? temaIds[0] : null), tipo: modo, pregunta: pregunta.slice(0, 300), respuesta: texto, clave }).select('id,asignatura_id,tema_id,tipo,pregunta,fotos,created_at,clave,origen_id').single());
    }
    S.expl.unshift(d);
    busy(false);
    const doc = { id: d.id, aid, tid, temaIds, tipo: modo, titulo: pregunta, md: texto, fotos: [], clave };
    if (sinAbrir) return d;
    if (rehacer && cur().v === 'lector') { stack[stack.length - 1] = { v: 'lector', doc }; render(); window.scrollTo(0, 0); toast('Resumen rehecho ✅'); }
    else go('lector', { doc });
  } catch (e) { busy(false); aiErr(e); if (sinAbrir) throw e; }
}

/* ================= VISTA: LECTOR ================= */
async function vLector(V, c) {
  const d = c.doc; const a = asigOf(d.aid);
  setTop((TIPOS[d.tipo] || ['📄', 'Texto'])[1] || 'Texto', true);
  V.innerHTML = `
    <div class="row" style="justify-content:space-between;margin-bottom:10px">
      ${a ? `<span class="chip" style="background:color-mix(in srgb,${esc(a.color)} 18%,transparent)">${esc(a.emoji)} ${esc(a.nombre)}${d.tid && temaOf(d.tid) ? ' · ' + esc(temaOf(d.tid).nombre) : ''}</span>` : '<span></span>'}
      <button class="btn sm hl" data-act="pdf">📥 Descargar PDF</button>
    </div>
    ${d.fotos && d.fotos.length ? `<div class="thumbs" id="lThumbs" style="margin:10px 0">${d.fotos.map(p => `<img data-path="${esc(p)}" alt="Foto del ejercicio" class="tap">`).join('')}</div>` : ''}
    ${d.sencilla ? '<div class="chip ok" style="margin:0 0 10px">🐣 Versión sencilla · guardada junto a la normal</div>' : ''}
    <article class="doc" id="lDoc">${md(d.md)}</article>
    ${d.id ? `<div class="docbar">
      <button class="btn p" data-act="duda">❓ Tengo una duda</button>
      ${d.origen ? '<button class="btn" data-act="verNormal">📄 Ver la versión normal</button>' : `<button class="btn" data-act="dudaFija" data-q="sencillo">🐣 ${S.expl.some(x => x.origen_id === d.id) ? 'Ver la versión sencilla' : 'Más sencillo'}</button>`}
      <button class="btn" data-act="dudaFija" data-q="ejemplo">🔍 Otro ejemplo</button>
      <button class="btn" data-act="testDoc">📝 Test de esto</button>
      ${d.clave && !d.origen ? '<button class="btn" data-act="rehacerResumen">🔄 Rehacer resumen</button>' : ''}
    </div>` : ''}`;
  pintaDiagramas($('#lDoc'));
  const ths = [...V.querySelectorAll('#lThumbs img')];
  if (ths.length) {
    const u = await urls(ths.map(i => i.dataset.path)); ths.forEach(i => { i.src = u[i.dataset.path]; i.onclick = () => { const vw = $('#viewer'); vw.innerHTML = `<img src="${esc(i.src)}" alt=""><div class="bar"><button class="btn" id="vC">✕ Cerrar</button></div>`; vw.classList.remove('hide'); history.pushState({ v: 1 }, ''); $('#vC').onclick = () => history.back(); }; });
  }
}
async function abrirExpl(id) {
  busy('Abriendo…');
  const { data, error } = await sb.from('estudio_explicaciones').select('*').eq('id', id).single();
  busy(false);
  if (error) { toast('No se pudo abrir'); return; }
  go('lector', { doc: docDe(data) });
}
function docDe(r) {
  const deClave = r.clave && r.clave.startsWith('resumen:') ? r.clave.slice(8).split(',').filter(Boolean) : null;
  return { id: r.id, aid: r.asignatura_id, tid: r.tema_id, temaIds: deClave || (r.tema_id ? [r.tema_id] : null), tipo: r.tipo, titulo: r.pregunta, md: r.respuesta, fotos: r.fotos || [], clave: r.clave, origen: r.origen_id, sencilla: !!r.origen_id };
}
// Abre un texto guardado en lugar del que se está viendo (sin volver atrás)
/* ---------- descargar el texto (resumen, explicación…) en PDF ---------- */
async function descargarPDF() {
  const d = cur().doc, a = asigOf(d.aid), t = temaOf(d.tid);
  busy('Creando el PDF…', 'Un momento');
  try {
    await cargaScript('https://cdn.jsdelivr.net/npm/html2pdf.js@0.10.2/dist/html2pdf.bundle.min.js');
    const titulo = String(d.titulo || (TIPOS[d.tipo] || ['', 'Apuntes'])[1]).replace(/^Resumen: /, 'Resumen · ');
    const hoja = document.createElement('div');
    hoja.className = 'pdfhoja';
    hoja.innerHTML = `<div class="pdfcab"><b>📚 Mis Estudios</b><span>${esc(a ? a.nombre : '')}${t ? ' · ' + esc(t.nombre) : ''}</span></div>
      <h1 class="pdftit">${esc(titulo)}${d.sencilla ? ' <small>(versión sencilla)</small>' : ''}</h1>
      <p class="pdffecha">${esc(fechaBonita(hoyStr()))}</p>
      <div class="pdfdoc">${$('#lDoc').innerHTML}</div>`;
    hoja.querySelectorAll('details').forEach(x => x.open = true);   // en el PDF se ven las respuestas
    const caja = document.createElement('div');
    caja.style.cssText = 'position:fixed;left:-10000px;top:0;width:700px;z-index:-1';
    caja.appendChild(hoja); document.body.appendChild(caja);
    const nombre = (titulo.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Resumen') + '.pdf';
    try {
      await window.html2pdf().set({
        margin: [12, 12, 14, 12], filename: nombre,
        image: { type: 'jpeg', quality: 0.95 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css', 'legacy'], avoid: ['h2', 'h3', 'li', 'tr', 'pre', 'blockquote', '.diagrama', 'details', 'p'] },
      }).from(hoja).save();
    } finally { caja.remove(); }
    toast('PDF descargado ✅');
  } catch (e) { toast('No se pudo crear el PDF, prueba otra vez'); }
  finally { busy(false); }
}
async function cambiarA(id, aviso) {
  busy('Abriendo…');
  const { data, error } = await sb.from('estudio_explicaciones').select('*').eq('id', id).single();
  busy(false);
  if (error) { toast('No se pudo abrir'); return; }
  stack[stack.length - 1] = { v: 'lector', doc: docDe(data) };
  render(); window.scrollTo(0, 0);
  if (aviso) toast(aviso);
}
// Cómo dibujar esquemas que la app convierte en dibujos (Mermaid)
const P_VISUAL = `COSAS VISIBLES (muy importante):
- Usa emojis al principio de cada idea para que se vea de un vistazo.
- Si hay pasos, un proceso, una clasificación o una relación entre cosas, DIBUJA un esquema con un bloque de código mermaid, así:
\`\`\`mermaid
flowchart TD
  A["Primera idea"] --> B["Segunda idea"]
  B --> C["Resultado"]
\`\`\`
  Reglas del esquema: empieza por "flowchart TD" o "flowchart LR"; pon SIEMPRE el texto de cada caja entre comillas dobles; textos cortos (máx. 6 palabras); sin paréntesis ni comillas dentro del texto; máximo 10 cajas.
- Si comparas cosas, usa una tabla pequeña.
- Pon un ejemplo de la vida diaria y, si es de cálculo o práctico, uno resuelto con números sencillos.
- Destaca lo clave en **negrita**.`;
async function dudaDoc(pregunta, etiqueta) {
  const d = cur().doc;
  busy('Pensando la respuesta…', 'Un momento');
  try {
    const prompt = `Asignatura: ${asigOf(d.aid)?.nombre || ''}.\n\nAPUNTES DEL ESTUDIANTE:\n{{CTX0}}\n\n===============\nLO QUE YA LE HAS EXPLICADO / RESUELTO:\n{{CTX1}}\n\n===============\nNUEVA DUDA DEL ESTUDIANTE: «${pregunta}»\n\nResuélvesela de la forma MÁS FÁCIL POSIBLE, como si se lo explicaras a alguien que no sabe nada del tema: frases cortas, palabras sencillas, sin tecnicismos (y si usas uno, explícalo en la misma frase). Ve paso a paso y enlaza con lo que ya le explicaste. Empieza directamente con la respuesta (sin repetir la pregunta y sin título #); usa ### para apartados si hace falta.\n\n${P_VISUAL}\n\nTermina con:\n> 💡 **En una frase:** (la respuesta resumida en una sola frase fácil)\n\ny una mini pregunta para comprobar que lo ha entendido, con la respuesta oculta en <details><summary>Ver respuesta</summary>\n\n...\n\n</details>.`;
    const r = await ai(prompt, { ctx: [{ t: 'apuntes', aid: d.aid, temas: d.temaIds || null, max: 6500 }, { t: 'expl', id: d.id }], max: 10000 });
    d.md += `\n\n<div class="q">❓ ${esc(etiqueta || pregunta)}</div>\n\n${r}`;
    await q(sb.from('estudio_explicaciones').update({ respuesta: d.md }).eq('id', d.id));
    busy(false); render();
    setTimeout(() => { const qs = document.querySelectorAll('#lDoc .q'); qs[qs.length - 1]?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80);
  } catch (e) { busy(false); aiErr(e); }
}

// «Más sencillo»: crea una versión nueva y más fácil, la guarda aparte y la abre
// doc: el texto normal; nueva = true abre la versión sencilla como pantalla nueva (desde el tema)
async function versionSencilla(d = cur().doc, nueva = false) {
  if (d.origen) return;   // ya es la versión sencilla
  const hecha = S.expl.find(x => x.origen_id === d.id);
  if (hecha) return nueva ? abrirExpl(hecha.id) : cambiarA(hecha.id);
  busy('Haciendo la versión más sencilla…', 'La guardo aparte para que tengas las dos');
  try {
    const prompt = `Asignatura: ${asigOf(d.aid)?.nombre || ''}.\n\nAPUNTES DEL ESTUDIANTE:\n{{CTX0}}\n\n===============\nTEXTO ORIGINAL (${(TIPOS[d.tipo] || ['', 'texto'])[1]}):\n{{CTX1}}\n\n===============\nReescribe el TEXTO ORIGINAL en una versión MUCHO MÁS SENCILLA, para alguien que va muy perdido:
- Que no falte ninguna idea importante del original, pero contada fácil: frases cortas, palabras de todos los días, sin tecnicismos (y los términos que tenga que saber para el examen, explícalos con palabras sencillas la primera vez).
- Empieza con: # (título corto) y después > 🧒 **Explicado fácil:** (la idea general en 2-3 frases muy simples).
- Organízalo en apartados ## cortos.

${P_VISUAL}

Termina con:
## ✅ Lo que tienes que recordar
(5-8 puntos muy cortos)`;
    const texto = await ai(prompt, { ctx: [{ t: 'apuntes', aid: d.aid, temas: d.temaIds || null, max: 4000 }, { t: 'expl', id: d.id }], max: 14000 });
    const titulo = ('Versión sencilla · ' + String(d.titulo || '').replace(/^Versión sencilla · /, '')).slice(0, 300);
    const n = await q(sb.from('estudio_explicaciones').insert({ asignatura_id: d.aid, tema_id: d.tid || null, tipo: d.tipo === 'resumen' || d.tipo === 'resumen_parte' ? d.tipo : 'explicacion', pregunta: titulo, respuesta: texto, fotos: d.fotos || [], origen_id: d.id }).select('id,asignatura_id,tema_id,tipo,pregunta,fotos,created_at,clave,origen_id').single());
    S.expl.unshift(n);
    busy(false);
    // Sale del texto normal y abre el sencillo (el normal sigue guardado en el Historial)
    const docS = { id: n.id, aid: d.aid, tid: d.tid, temaIds: d.temaIds, tipo: n.tipo, titulo, md: texto, fotos: d.fotos || [], sencilla: true, origen: d.id };
    if (nueva) go('lector', { doc: docS });
    else { stack[stack.length - 1] = { v: 'lector', doc: docS }; render(); window.scrollTo(0, 0); }
    toast('Versión sencilla guardada ✅ La normal sigue en el Historial', 4000);
  } catch (e) { busy(false); aiErr(e); }
}

// Botón «Resumen sencillo» del tema: abre el guardado o, si no hay, lo crea (y el normal si tampoco existe)
async function resumenSencilloTema(aid, tid) {
  if (!hayApuntes(aid, [tid])) { toast('No hay apuntes leídos en este tema. Sube fotos o documentos primero.', 4500); return; }
  let normal = resumenGuardado([tid]);
  if (!normal) {
    try { normal = await explicar({ aid, tid, temaIds: [tid], modo: 'resumen', nivel: 'normal', sinAbrir: true }); }
    catch { return; }
    if (!normal) return;
  }
  await versionSencilla(docDe({ ...normal, respuesta: '' }), true);
}

/* ---------- dibujos de esquemas (Mermaid) ---------- */
let mermaidLib = null, nDiag = 0;
async function pintaDiagramas(cont) {
  const bloques = [...cont.querySelectorAll('pre > code.language-mermaid')];
  if (!bloques.length) return;
  try {
    if (!mermaidLib) {
      mermaidLib = (await import('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs')).default;
      const oscuro = matchMedia('(prefers-color-scheme: dark)').matches;
      mermaidLib.initialize({ startOnLoad: false, securityLevel: 'strict', theme: oscuro ? 'dark' : 'base',
        themeVariables: { primaryColor: '#eef0fb', primaryBorderColor: '#3b4cca', lineColor: '#3b4cca', fontFamily: 'Nunito, sans-serif', fontSize: '15px' } });
    }
  } catch { return; }
  for (const code of bloques) {
    const pre = code.parentElement;
    const src = code.textContent.replace(/\[([^\]"]+)\]/g, (m, t) => `["${t.replace(/"/g, "'")}"]`);
    try {
      const { svg } = await mermaidLib.render('diag' + (++nDiag), src);
      const div = document.createElement('div'); div.className = 'diagrama'; div.innerHTML = svg;
      pre.replaceWith(div);
    } catch { pre.remove(); document.getElementById('ddiag' + nDiag)?.remove(); }
  }
}

/* ================= EJERCICIOS ================= */
function formEjer(aid) {
  const temas = temasDe(aid);
  const fotos = { enun: [], sol: [] };
  openModal(`<h3>✏️ Ejercicio</h3>
    <label>¿De qué tema es? <select id="jTema"><option value="">No lo sé / toda la asignatura</option>${temas.map(t => `<option value="${t.id}">${esc(t.nombre)}</option>`).join('')}</select></label>
    <div class="stack" style="gap:8px"><b>1. El enunciado</b>
      <div class="addph" style="grid-template-columns:1fr 1fr 1fr"><button class="btn" data-f="enun" data-m="cam">📷 Foto</button><button class="btn" data-f="enun" data-m="gal">🖼️ Galería</button><button class="btn" data-f="enun" data-m="doc">📄 Documento</button></div>
      <div class="thumbs" id="jEnun"></div>
      <textarea id="jEnunT" placeholder="…o escríbelo aquí (opcional si has hecho foto)" style="min-height:70px"></textarea></div>
    <div class="stack" style="gap:8px"><b>2. Tu solución <span class="mute" style="font-weight:600">(solo si quieres que te la corrija)</span></b>
      <div class="addph" style="grid-template-columns:1fr 1fr 1fr"><button class="btn" data-f="sol" data-m="cam">📷 Foto</button><button class="btn" data-f="sol" data-m="gal">🖼️ Galería</button><button class="btn" data-f="sol" data-m="doc">📄 Documento</button></div>
      <div class="thumbs" id="jSol"></div>
      <textarea id="jSolT" placeholder="…o escribe tu solución aquí" style="min-height:70px"></textarea></div>
    <label>¿Algo más que quieras decirme? <input id="jNota" placeholder="Ej: no entiendo el apartado b"></label>
    <div class="row"><button class="btn p grow" id="jExp">🧠 Explícamelo</button><button class="btn hl grow" id="jCor">✅ Corrígemelo</button></div>`);
  $('#sheet').onclick = async e => {
    const b = e.target.closest('button[data-f]'); if (!b) return;
    if (b.dataset.m === 'doc') {
      const docs = await pickDocs(false); if (!docs.length) return;
      busy('Leyendo documento…', docs[0].name);
      try {
        const r = await leerDocumento(docs[0], 4);
        if (r.paginas) fotos[b.dataset.f].push(...r.paginas);
        else { const ta = $(b.dataset.f === 'enun' ? '#jEnunT' : '#jSolT'); ta.value = (ta.value ? ta.value + '\n\n' : '') + r.texto.trim().slice(0, 20000); toast('Texto del documento añadido'); }
      } catch (err) { toast(err.message === 'formato' ? 'Usa PDF, Word (.docx), PowerPoint (.pptx) o .txt' : 'No se pudo leer el documento'); }
      finally { busy(false); }
      if (!fotos[b.dataset.f].length) return;
    } else {
      const files = await pickFiles(b.dataset.m); if (!files.length) return;
      for (const f of files) { const blob = await compress(f); fotos[b.dataset.f].push(blob); }
    }
    if (fotos.enun.length + fotos.sol.length > 5) toast('La IA gratuita mira como mucho 5 imágenes por ejercicio', 4000);
    const box = $(b.dataset.f === 'enun' ? '#jEnun' : '#jSol');
    box.innerHTML = fotos[b.dataset.f].map(x => `<img src="${URL.createObjectURL(x)}" alt="">`).join('');
  };
  const lanzar = modo => {
    const enunT = $('#jEnunT').value.trim(), solT = $('#jSolT').value.trim();
    if (!fotos.enun.length && !enunT) { toast('Haz una foto del ejercicio o escríbelo'); return; }
    if (modo === 'correccion' && !fotos.sol.length && !solT) { toast('Para corregirlo, sube o escribe tu solución'); return; }
    const datos = { aid, tid: $('#jTema').value || null, enun: fotos.enun, sol: fotos.sol, enunT, solT, nota: $('#jNota').value.trim(), modo };
    closeModal(); ejercicio(datos);
  };
  $('#jExp').onclick = () => lanzar('ejercicio'); $('#jCor').onclick = () => lanzar('correccion');
}
async function ejercicio({ aid, tid, enun, sol, enunT, solT, nota, modo }) {
  const a = asigOf(aid);
  busy(modo === 'correccion' ? 'Corrigiendo tu ejercicio…' : 'Resolviendo y explicando…', 'Leyendo el ejercicio y tus apuntes. Puede tardar hasta un minuto.');
  try {
    const paths = [];
    for (const b of [...enun, ...sol]) paths.push(await upload(b, `${aid}/ejercicios`));
    const quien = `${enun.length ? `Las ${enun.length === 1 ? 'primera imagen es' : 'primeras ' + enun.length + ' imágenes son'} el ENUNCIADO del ejercicio.` : ''}${sol.length ? ` Las ${sol.length === 1 ? 'última imagen es' : 'últimas ' + sol.length + ' imágenes son'} la SOLUCIÓN QUE HA HECHO EL ESTUDIANTE.` : ''}`;
    let prompt = `Asignatura: ${a.nombre}${tid ? '. Tema: ' + temaOf(tid).nombre : ''}.\n\nAPUNTES DEL ESTUDIANTE (para resolver como lo enseña su profesor; si está vacío, usa el método estándar):\n{{CTX0}}\n\n===============\n${quien}\n${enunT ? `ENUNCIADO (escrito): ${enunT}\n` : ''}${solT ? `SOLUCIÓN DEL ESTUDIANTE (escrita): ${solT}\n` : ''}${nota ? `COMENTARIO DEL ESTUDIANTE: ${nota}\n` : ''}\n`;
    if (modo === 'correccion') prompt += `CORRIGE la solución del estudiante como un profesor justo y que quiere que aprenda. Si hay varios ejercicios o apartados, corrígelos todos por separado.
Estructura:
# Corrección
## 📊 Nota orientativa: X/10
Una frase de valoración general.
## ✅ Lo que está bien
## ❌ Errores
Para cada error: dónde está exactamente (cita lo que escribió), por qué está mal y cómo sería lo correcto. Distingue fallos de concepto de despistes.
## 🪜 Solución correcta paso a paso
Resuelve el ejercicio completo explicando el porqué de cada paso, siguiendo el método de sus apuntes.
## 💡 Consejo para la próxima vez
Si no se lee bien alguna parte de las fotos, dilo.`;
    else prompt += `El estudiante no sabe hacer este ejercicio. RESUÉLVELO Y EXPLÍCALO para que aprenda a hacer los de este tipo. Si hay varios ejercicios o apartados, hazlos todos.
Estructura:
# (título del ejercicio)
## 🎯 Qué te piden
En palabras sencillas.
## 📚 Qué necesitas saber
Los conceptos y fórmulas de sus apuntes que se usan (indica de qué parte de los apuntes salen).
## 🪜 Resolución paso a paso
Cada paso numerado, explicando POR QUÉ se hace, no solo qué se hace. Cálculos en LaTeX.
## ✅ Resultado
## 🧠 Truco para ejercicios parecidos
El método general en 3-5 pasos para reconocer y resolver este tipo de ejercicio.
## 🏋️ Practica tú
Un ejercicio parecido con la solución oculta así:
<details><summary>Ver solución</summary>

solución paso a paso

</details>
Si no se lee bien alguna parte de las fotos, dilo.`;
    const texto = await ai(prompt, { fotos: paths, ctx: [{ t: 'apuntes', aid, temas: tid ? [tid] : null }], max: 16000 });
    const titulo = (texto.match(/^#\s+(.+)$/m)?.[1] || (modo === 'correccion' ? 'Ejercicio corregido' : 'Ejercicio explicado')).replace(/[*_`]/g, '').slice(0, 120);
    const d = await q(sb.from('estudio_explicaciones').insert({ asignatura_id: aid, tema_id: tid, tipo: modo, pregunta: titulo, respuesta: texto, fotos: paths }).select('id,asignatura_id,tema_id,tipo,pregunta,fotos,created_at,clave,origen_id').single());
    S.expl.unshift(d); busy(false);
    go('lector', { doc: { id: d.id, aid, tid, temaIds: tid ? [tid] : null, tipo: modo, titulo, md: texto, fotos: paths } });
  } catch (e) { busy(false); aiErr(e); }
}

/* ================= PLAN DE ESTUDIO ================= */
async function generarPlan(a) {
  const temas = temasDe(a.id), hoy = hoyStr();
  if (!a.examen) { toast('Primero pon la fecha del examen'); return; }
  if (!temas.length) { toast('Primero crea los temas de la asignatura'); return; }
  const N = diasHasta(a.examen); // días de estudio: de hoy a la víspera
  if (N < 0) { toast('La fecha del examen ya ha pasado'); return; }
  const filas = [], dias = []; for (let i = 0; i < N; i++) dias.push(addDays(hoy, i));
  const T = temas.length, add = (fecha, tipo, texto, tema_id = null) => filas.push({ asignatura_id: a.id, fecha, tipo, texto, tema_id });
  if (N === 0) {
    add(a.examen, 'examen', `Examen de ${a.nombre}. ¡Mucha suerte! 🍀`);
  } else if (N === 1) {
    add(dias[0], 'repasar', 'Repaso exprés de todos los temas (resúmenes)');
    add(dias[0], 'simulacro', 'Simulacro de examen y repasar los fallos');
  } else {
    const util = N - 1; // el último día, simulacro y repaso general
    // Estudio: los temas ocupan ~65% de los días (o todos si hay pocos)
    const span = util >= T * 2 ? Math.max(T, Math.round(util * 0.65)) : util;
    const estudio = temas.map((t, i) => Math.min(util - 1, Math.floor(i * span / T)));
    temas.forEach((t, i) => add(dias[estudio[i]], 'estudiar', `Estudiar «${t.nombre}» (fotos, resumen y lo que no entiendas)`, t.id));
    // Repasos espaciados: a los 2 y a los 6 días de estudiarlo
    temas.forEach((t, i) => {
      for (const salto of [2, 6]) { const k = estudio[i] + salto; if (k < util) add(dias[k], 'repasar', `Repasar «${t.nombre}» y hacer su test`, t.id); }
    });
    // Ejercicios al día siguiente de estudiar cada tema
    if (util >= T + 2) temas.forEach((t, i) => { const k = estudio[i] + 1; if (k < util) add(dias[k], 'ejercicios', `Ejercicios de «${t.nombre}»`, t.id); });
    // Días sin nada: repaso rotativo
    let r = 0;
    for (let k = 0; k < util; k++) if (!filas.some(f => f.fecha === dias[k])) { const t = temas[r++ % T]; add(dias[k], 'repasar', `Repaso: «${t.nombre}» (resumen + test)`, t.id); }
    add(dias[N - 1], 'repasar', 'Repaso general con los resúmenes de todos los temas');
    add(dias[N - 1], 'simulacro', 'Simulacro de examen y repasar los fallos');
  }
  if (N > 0) add(a.examen, 'examen', `Examen de ${a.nombre}. ¡Mucha suerte! 🍀`);
  busy('Preparando tu plan…');
  try {
    await q(sb.from('estudio_plan').delete().eq('asignatura_id', a.id).eq('hecho', false));
    await q(sb.from('estudio_plan').delete().eq('asignatura_id', a.id).eq('tipo', 'examen'));
    await q(sb.from('estudio_plan').insert(filas));
    await loadAll();
    toast(`Plan listo: ${filas.length - 1} tareas hasta el examen`);
  } finally { busy(false); render(); }
}
async function toggleTask(id, el) {
  const p = S.plan.find(x => x.id === id); if (!p) return;
  p.hecho = el.checked; p.hecho_at = p.hecho ? new Date().toISOString() : null;
  await q(sb.from('estudio_plan').update({ hecho: p.hecho, hecho_at: p.hecho_at }).eq('id', id));
  if (p.hecho) {
    const quedan = S.plan.filter(x => x.fecha === hoyStr() && !x.hecho && x.tipo !== 'examen').length;
    toast(quedan ? '¡Bien! Te quedan ' + quedan + ' hoy' : '🎉 ¡Todo lo de hoy hecho! Haz el test del día');
  }
  setTimeout(render, 250);
}
function abrirTarea(id) {
  const p = S.plan.find(x => x.id === id); if (!p) return;
  if (p.tipo === 'simulacro') return testSimulacro(p.asignatura_id);
  if (p.tema_id && temaOf(p.tema_id)) return go('tema', { id: p.tema_id });
  go('asig', { id: p.asignatura_id, sub: 'plan' });
}

/* ================= TESTS ================= */
function promptTest(cab, n, enfoque) {
  return `${cab}\n\n===============\nCrea un TEST tipo test de ${n} preguntas para repasar. ${enfoque}
Reglas:
- Preguntas claras sobre lo importante (conceptos, definiciones, aplicación, casos prácticos), no detalles absurdos.
- 4 opciones por pregunta, solo una correcta, y las incorrectas creíbles (errores típicos).
- Mezcla dificultad: algunas fáciles, la mayoría medias, alguna difícil.
- "explicacion": por qué la correcta es correcta y por qué las otras no (2-3 frases).
- Fórmulas en LaTeX con $...$.
Devuelve SOLO este JSON:
{"titulo":"…","preguntas":[{"pregunta":"…","opciones":["…","…","…","…"],"correcta":0,"explicacion":"…","tema":"nombre del tema"}]}`;
}
function barajar(pregs) {
  return pregs.filter(p => p && p.pregunta && Array.isArray(p.opciones) && p.opciones.length >= 2 && Number.isInteger(+p.correcta) && p.opciones[+p.correcta] != null).map(p => {
    const ops = p.opciones.map((o, i) => ({ o: String(o), ok: i === +p.correcta }));
    for (let i = ops.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ops[i], ops[j]] = [ops[j], ops[i]]; }
    return { pregunta: String(p.pregunta), opciones: ops.map(x => x.o), correcta: ops.findIndex(x => x.ok), explicacion: String(p.explicacion || ''), tema: String(p.tema || '') };
  });
}
// cab: cabecera con marcadores {{CTX0}}, {{CTX1}}… ; ctx: de dónde sale cada uno
async function crearTest({ cab, ctx, n, enfoque, tipo, aid, fecha, titulo }) {
  busy('Creando tu test…', `${n} preguntas sobre lo que has estudiado`);
  try {
    const txt = await ai(promptTest(cab, n, enfoque), { ctx, json: true, max: 14000 });
    const j = parseJSON(txt); const preguntas = barajar(j.preguntas || []);
    if (preguntas.length < 3) throw { code: 'ia' };
    const d = await q(sb.from('estudio_tests').insert({ tipo, asignatura_id: aid || null, fecha: fecha || hoyStr(), titulo: (titulo || j.titulo || 'Test').slice(0, 120), preguntas, total: null }).select().single());
    S.tests.unshift({ id: d.id, fecha: d.fecha, tipo: d.tipo, asignatura_id: d.asignatura_id, titulo: d.titulo, aciertos: null, total: null, created_at: d.created_at });
    busy(false);
    go('test', { test: d, i: 0, resp: [] });
  } catch (e) { busy(false); if (e instanceof SyntaxError || e?.message === 'sin json') toast('La IA no hizo bien el test, prueba otra vez'); else aiErr(e); }
}
async function testDia(dia) {
  const ini = localDayStart(dia), fin = localDayStart(addDays(dia, 1));
  const huboHoy = S.fotos.some(f => f.estado === 'ok' && esDeDia(f.created_at, dia)) || S.expl.some(x => esDeDia(x.created_at, dia));
  const temasHechos = [...new Set(S.plan.filter(p => p.hecho && esDeDia(p.hecho_at, dia) && p.tema_id && temaOf(p.tema_id)).map(p => p.tema_id))]
    .filter(tid => !S.fotos.some(f => f.tema_id === tid && esDeDia(f.created_at, dia)) && hayApuntes(temaOf(tid).asignatura_id, [tid]));
  let cab = '', ctx = [];
  const ponApuntes = tid => { const t = temaOf(tid); cab += `\n\nTEMA (${asigOf(t.asignatura_id)?.nombre}):\n{{CTX${ctx.length}}}`; ctx.push({ t: 'apuntes', aid: t.asignatura_id, temas: [tid] }); };
  let enfoque = 'Las preguntas deben ser SOLO sobre lo que ha estudiado ese día.', titulo = 'Test del ' + fechaBonita(dia);
  if (huboHoy) { cab = 'LO QUE HA ESTUDIADO ESE DÍA:\n{{CTX0}}'; ctx.push({ t: 'dia', desde: ini, hasta: fin }); }
  temasHechos.forEach(ponApuntes);
  if (!ctx.length) {
    // No hay actividad: repaso de los temas del plan de ese día o de lo más reciente
    const planHoy = S.plan.filter(p => p.fecha === dia && p.tema_id).map(p => p.tema_id);
    const recientes = [...new Set(S.fotos.filter(f => f.estado === 'ok').sort((a, b) => b.created_at.localeCompare(a.created_at)).map(f => f.tema_id))].slice(0, 3);
    const ids = [...new Set(planHoy.concat(recientes))].filter(id => temaOf(id) && hayApuntes(temaOf(id).asignatura_id, [id])).slice(0, 3);
    ids.forEach(ponApuntes);
    enfoque = 'Es un test de repaso de estos temas.'; titulo = 'Test de repaso · ' + fechaCorta(dia);
  }
  if (!ctx.length) { toast('Aún no tienes apuntes leídos. Sube fotos de tus apuntes primero.', 4500); return; }
  const aids = [...new Set(S.fotos.filter(f => esDeDia(f.created_at, dia)).map(f => f.asignatura_id).concat(S.expl.filter(x => esDeDia(x.created_at, dia)).map(x => x.asignatura_id)))];
  await crearTest({ cab, ctx, n: 10, enfoque, tipo: 'diario', aid: aids.length === 1 ? aids[0] : null, fecha: dia, titulo });
}
async function testTema(aid, tid) {
  if (!hayApuntes(aid, [tid])) { toast('Este tema aún no tiene apuntes leídos'); return; }
  await crearTest({ cab: `Asignatura: ${asigOf(aid).nombre}\nAPUNTES:{{CTX0}}`, ctx: [{ t: 'apuntes', aid, temas: [tid] }], n: 10, enfoque: 'Cubre todo el tema.', tipo: 'tema', aid, titulo: 'Test · ' + temaOf(tid).nombre });
}
async function testSimulacro(aid) {
  const a = asigOf(aid);
  if (!hayApuntes(aid, null)) { toast('Esta asignatura aún no tiene apuntes leídos'); return; }
  await crearTest({ cab: `Asignatura: ${a.nombre}\nAPUNTES:{{CTX0}}`, ctx: [{ t: 'apuntes', aid, temas: null }], n: 20, enfoque: 'Es un SIMULACRO DE EXAMEN: reparte las preguntas entre todos los temas, con el nivel de un examen real.', tipo: 'simulacro', aid, titulo: 'Simulacro · ' + a.nombre });
}
async function testDoc() {
  const d = cur().doc;
  await crearTest({ cab: `Asignatura: ${asigOf(d.aid)?.nombre || ''}\nCONTENIDO ESTUDIADO:\n{{CTX0}}`, ctx: [{ t: 'expl', id: d.id }], n: 6, enfoque: 'Sobre lo que se explica en este contenido.', tipo: 'tema', aid: d.aid, titulo: 'Test · ' + String(d.titulo || '').slice(0, 80) });
}
async function abrirTest(id) {
  busy('Abriendo…');
  const { data, error } = await sb.from('estudio_tests').select('*').eq('id', id).single();
  busy(false); if (error) { toast('No se pudo abrir'); return; }
  const resp = Array.isArray(data.respuestas) ? data.respuestas : [];
  go('test', { test: data, i: data.aciertos != null ? data.preguntas.length : resp.length, resp });
}

/* ================= VISTA: HACER UN TEST ================= */
function vTest(V, c) {
  const T = c.test, P = T.preguntas, L = 'ABCDEFGH';
  setTop(T.titulo || 'Test', true);
  if (c.i >= P.length) return vResultado(V, c);
  const p = P[c.i], r = c.resp[c.i];
  const resp = r != null;
  V.innerHTML = `
    <div class="row" style="justify-content:space-between"><span class="mute">Pregunta ${c.i + 1} de ${P.length}</span><span class="mute">${c.resp.filter((x, k) => x === P[k].correcta).length} aciertos</span></div>
    <div class="prog"><i style="width:${(c.i + (resp ? 1 : 0)) / P.length * 100}%"></i></div>
    ${p.tema ? `<span class="chip" style="margin-bottom:10px">${esc(p.tema)}</span>` : ''}
    <div class="qq">${md(p.pregunta).replace(/^<p>|<\/p>\s*$/g, '')}</div>
    <div class="opts">${p.opciones.map((o, k) => `<button class="opt ${resp ? (k === p.correcta ? 'ok' : k === r ? 'bad' : '') : ''}" data-act="responder" data-k="${k}" ${resp ? 'disabled' : ''}><span class="l">${L[k]}</span><span>${md(o).replace(/^<p>|<\/p>\s*$/g, '')}</span></button>`).join('')}</div>
    ${resp ? `<div class="expl"><b>${r === p.correcta ? '✅ ¡Correcto!' : '❌ No es esa. La buena es la ' + L[p.correcta] + '.'}</b><div style="margin-top:6px">${md(p.explicacion)}</div></div>
      <button class="btn p full" style="margin-top:14px" data-act="siguiente">${c.i + 1 < P.length ? 'Siguiente →' : 'Ver mi resultado'}</button>` : ''}`;
}
async function responder(k) {
  const c = cur(); if (c.resp[c.i] != null) return;
  c.resp[c.i] = k; render();
  sb.from('estudio_tests').update({ respuestas: c.resp }).eq('id', c.test.id).then(() => {});
  setTimeout(() => document.querySelector('.expl')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
}
async function siguiente() {
  const c = cur(); c.i++;
  if (c.i >= c.test.preguntas.length) {
    const P = c.test.preguntas, ac = c.resp.filter((x, k) => x === P[k].correcta).length;
    c.test.aciertos = ac; c.test.total = P.length;
    await sb.from('estudio_tests').update({ respuestas: c.resp, aciertos: ac, total: P.length }).eq('id', c.test.id);
    const t = S.tests.find(x => x.id === c.test.id); if (t) { t.aciertos = ac; t.total = P.length; }
  }
  render(); window.scrollTo(0, 0);
}
function vResultado(V, c) {
  const T = c.test, P = T.preguntas, L = 'ABCDEFGH';
  const resp = c.resp.length ? c.resp : (T.respuestas || []);
  const ac = P.filter((p, k) => resp[k] === p.correcta).length, nota = Math.round(ac / P.length * 100) / 10;
  const fallos = P.map((p, k) => ({ p, r: resp[k] })).filter(x => x.r !== x.p.correcta);
  const msg = nota >= 9 ? '¡Brutal! Lo dominas 🏆' : nota >= 7 ? '¡Muy bien! Repasa los fallos y lo bordas 💪' : nota >= 5 ? 'Aprobado, pero hay cosas que repasar 📚' : 'Toca repasar, ¡pero para eso está el test! 🔁';
  V.innerHTML = `<div class="card score"><div class="mute">Tu resultado</div><div class="big">${ac}/${P.length}</div><p style="margin:8px 0 0;font-weight:800;font-size:18px">${msg}</p><p class="mute" style="margin:4px 0 0">Nota: ${String(nota).replace('.', ',')}</p></div>
    ${fallos.length ? `<button class="btn p full" style="margin-top:14px" data-act="explFallos">🧠 Explícame lo que he fallado</button>
      <h3 class="sec">❌ Tus fallos (${fallos.length})</h3>
      <div class="list">${fallos.map(({ p, r }) => `<div class="fail"><b>${md(p.pregunta).replace(/^<p>|<\/p>\s*$/g, '')}</b>
        ${r != null ? `<span class="yo">Tú: ${L[r]}) ${esc(p.opciones[r])}</span>` : '<span class="yo">Sin responder</span>'}
        <span class="bien">Correcta: ${L[p.correcta]}) ${esc(p.opciones[p.correcta])}</span><div class="mute">${md(p.explicacion)}</div></div>`).join('')}</div>` : ''}
    <div class="row" style="margin-top:16px"><button class="btn grow" data-act="tab" data-tab="hoy">Volver a Hoy</button><button class="btn grow" data-act="repetirTest">🔁 Repetir test</button></div>`;
}
async function explFallos() {
  const c = cur(), T = c.test, L = 'ABCDEFGH', resp = c.resp.length ? c.resp : (T.respuestas || []);
  const fallos = T.preguntas.map((p, k) => ({ p, r: resp[k] })).filter(x => x.r !== x.p.correcta);
  busy('Preparando la explicación de tus fallos…');
  try {
    const lista = fallos.map(({ p, r }, i) => `${i + 1}. ${p.pregunta}\n   Respondió: ${r != null ? L[r] + ') ' + p.opciones[r] : 'nada'}\n   Correcta: ${L[p.correcta]}) ${p.opciones[p.correcta]}\n   (${p.explicacion})`).join('\n');
    const texto = await ai(`${T.asignatura_id ? 'APUNTES DEL ESTUDIANTE:\n{{CTX0}}\n\n===============\n' : ''}El estudiante ha fallado estas preguntas en un test:\n${lista}\n\nExplícale los CONCEPTOS que hay detrás de sus fallos para que no vuelva a fallarlos. Agrupa los fallos por concepto.
Estructura: # Repaso de tus fallos · por cada concepto: ## (concepto) → por qué se confundió (qué idea errónea tenía), la explicación clara y correcta, un ejemplo y un truco para recordarlo · al final ## ✅ Mini repaso: 3 preguntas con respuesta oculta en <details><summary>Ver respuesta</summary>\n\n...\n\n</details>.`, { ctx: T.asignatura_id ? [{ t: 'apuntes', aid: T.asignatura_id, temas: null }] : [], max: 12000 });
    const aid = T.asignatura_id || S.asigs[0]?.id;
    const d = await q(sb.from('estudio_explicaciones').insert({ asignatura_id: aid, tipo: 'explicacion', pregunta: 'Mis fallos · ' + (T.titulo || 'test'), respuesta: texto }).select('id,asignatura_id,tema_id,tipo,pregunta,fotos,created_at,clave,origen_id').single());
    S.expl.unshift(d); busy(false);
    go('lector', { doc: { id: d.id, aid, tid: null, temaIds: null, tipo: 'explicacion', titulo: d.pregunta, md: texto, fotos: [] } });
  } catch (e) { busy(false); aiErr(e); }
}

/* ================= VISTA: TESTS ================= */
function vTests(V) {
  setTop('Tests', false);
  const hoy = hoyStr();
  V.innerHTML = `
    <div class="acts">
      <button class="act big" data-act="testDia" data-dia="${hoy}"><b>📅</b><strong>Test del día</strong><span>10 preguntas sobre lo que has estudiado hoy</span></button>
      <button class="act" data-act="pickSim"><b>🎯</b><strong>Simulacro</strong><span>20 preguntas de toda una asignatura</span></button>
      <button class="act" data-act="pickTema"><b>📝</b><strong>Test de un tema</strong><span>Elige asignatura y tema</span></button>
    </div>
    <h3 class="sec">🕘 Tus tests</h3>
    <div class="list">${S.tests.map(t => testItem(t)).join('') || '<div class="empty"><b>📝</b>Aquí verás tus tests y tus notas.</div>'}</div>`;
}
function pickAsig(cb, conTema) {
  if (!S.asigs.length) { toast('Primero crea una asignatura'); return; }
  openModal(`<h3>${conTema ? 'Elige el tema' : 'Elige la asignatura'}</h3><div class="list">${S.asigs.map(a => conTema
    ? temasDe(a.id).map(t => `<button class="item tap" style="border:0;text-align:left" data-a="${a.id}" data-t="${t.id}"><span style="font-size:22px">${esc(a.emoji)}</span><div class="tx"><b>${esc(t.nombre)}</b><span class="mute">${esc(a.nombre)}</span></div></button>`).join('')
    : `<button class="item tap" style="border:0;text-align:left" data-a="${a.id}"><span style="font-size:24px">${esc(a.emoji)}</span><div class="tx"><b>${esc(a.nombre)}</b></div></button>`).join('') || '<p class="mute">No hay temas todavía.</p>'}</div>`);
  $('#sheet').onclick = e => { const b = e.target.closest('button[data-a]'); if (!b) return; $('#sheet').onclick = null; closeModal(); cb(b.dataset.a, b.dataset.t); };
}

/* ================= CUENTA ================= */
function cuenta() {
  const n = user.user_metadata?.nombre || '';
  openModal(`<h3>👤 Mi cuenta</h3><p style="margin:0"><b>${esc(n || 'Sin nombre')}</b><br><span class="mute">${esc(user.email)}</span></p>
    <label>Tu nombre<input id="cNom" value="${esc(n)}" placeholder="Para saludarte"></label>
    <button class="btn" id="cOk">Guardar nombre</button>
    <button class="btn" id="cInst">📲 Instalar la app en el móvil</button>
    <button class="btn ghost" id="cOut" style="color:var(--bad)">Cerrar sesión</button>`);
  $('#cOk').onclick = async () => { const { data, error } = await sb.auth.updateUser({ data: { nombre: $('#cNom').value.trim() } }); if (!error) { user = data.user; pintarUser(); closeModal(); render(); toast('Guardado'); } };
  $('#cInst').onclick = () => { location.href = location.pathname + '?instalar=1'; };
  $('#cOut').onclick = async () => { closeModal(); await sb.auth.signOut(); };
}
function pintarUser() { const n = user.user_metadata?.nombre || user.email || '?'; $('#userBtn').textContent = n.trim()[0].toUpperCase(); }
$('#userBtn').onclick = cuenta;

/* ================= ACCIONES (clics) ================= */
const ACT = {
  newAsig: () => formAsig(),
  editAsig: el => formAsig(asigOf(el.dataset.id)),
  openAsig: el => go('asig', { id: el.dataset.id, sub: 'apuntes' }),
  newTema: el => formTema(el.dataset.asig),
  editTema: el => { const t = temaOf(el.dataset.id); formTema(t.asignatura_id, t); },
  openTema: el => go('tema', { id: el.dataset.id }),
  addFotos: el => addFotos(cur().id, el.dataset.modo),
  verFoto: el => { const f = S.fotos.find(x => x.id === el.dataset.id); if (f && f.estado === 'error' && f.tipo !== 'documento') leerPendientes([f.id]); else verFoto(el.dataset.id); },
  addDocs: () => addDocs(cur().id),
  leer: el => leerPendientes(fotosDe(el.dataset.id).filter(f => f.estado !== 'ok' && f.tipo !== 'documento').map(f => f.id)),
  verTexto: async el => {
    const t = temaOf(el.dataset.id); busy('Abriendo…');
    const tx = await apuntesDe(t.asignatura_id, [t.id]).catch(() => ''); busy(false);
    if (!tx.trim()) { toast('Aún no hay páginas leídas'); return; }
    go('lector', { doc: { id: null, aid: t.asignatura_id, tid: t.id, tipo: 'texto', titulo: t.nombre, md: tx.replace(/^=+ TEMA: .+ =+$/gm, '').replace(/^--- (Página \d+) ---$/gm, '\n---\n**$1**\n'), fotos: [] } });
  },
  explicar: el => {
    // «Resumen del tema»: si ya está hecho, se abre directamente
    const tid = el.dataset.tema || null;
    if (el.dataset.modo === 'resumen' && tid && resumenGuardado([tid])) return abrirExpl(resumenGuardado([tid]).id);
    formExplicar(el.dataset.asig, tid, el.dataset.modo);
  },
  verNormal: () => cambiarA(cur().doc.origen),
  pdf: () => descargarPDF(),
  delTema: el => borrarTema(el.dataset.id),
  resumenSencillo: el => resumenSencilloTema(el.dataset.asig, el.dataset.tema),
  rehacerResumen: () => {
    const d = cur().doc;
    openModal(`<h3>🔄 ¿Rehacer el resumen?</h3><p style="margin:0">Úsalo si has subido apuntes nuevos. Se escribirá de nuevo con todos tus apuntes y se borrará su versión sencilla (la podrás volver a pedir).</p>
      <div class="row"><button class="btn grow" id="xNo">Cancelar</button><button class="btn p grow" id="xSi">Rehacer</button></div>`);
    $('#xNo').onclick = closeModal;
    $('#xSi').onclick = () => { closeModal(); explicar({ aid: d.aid, tid: d.tid, temaIds: d.temaIds, modo: 'resumen', nivel: 'normal', rehacer: true }); };
  },
  openExpl: el => abrirExpl(el.dataset.id),
  duda: () => {
    openModal(`<h3>❓ ¿Qué no entiendes?</h3><p class="mute" style="margin:0">Te lo explico lo más fácil posible, con esquemas, tablas y ejemplos de la vida diaria.</p><textarea id="dQ" placeholder="Ej: no entiendo qué es una dependencia transitiva"></textarea><button class="btn p" id="dGo">Preguntar</button>`);
    $('#dQ').focus(); $('#dGo').onclick = () => { const v = $('#dQ').value.trim(); if (!v) return; closeModal(); dudaDoc(v); };
  },
  dudaFija: el => el.dataset.q === 'sencillo'
    ? versionSencilla()
    : dudaDoc('Ponme OTRO ejemplo distinto, completo y resuelto paso a paso, tipo examen.', 'Otro ejemplo'),
  testDoc: () => testDoc(),
  newEjer: el => formEjer(el.dataset.asig),
  genPlan: el => {
    const a = asigOf(el.dataset.asig);
    if (S.plan.some(p => p.asignatura_id === a.id && !p.hecho && p.tipo !== 'examen')) {
      openModal(`<h3>¿Rehacer el plan?</h3><p style="margin:0">Se rehacen las tareas pendientes según los temas y la fecha del examen. Lo que ya marcaste como hecho se queda.</p><div class="row"><button class="btn grow" id="xNo">Cancelar</button><button class="btn p grow" id="xSi">Rehacer</button></div>`);
      $('#xNo').onclick = closeModal; $('#xSi').onclick = () => { closeModal(); generarPlan(a); };
    } else generarPlan(a);
  },
  toggleTask: el => toggleTask(el.dataset.id, el),
  openTask: el => abrirTarea(el.dataset.id),
  testDia: el => testDia(el.dataset.dia),
  testTema: el => testTema(el.dataset.asig, el.dataset.tema),
  simulacro: el => testSimulacro(el.dataset.asig),
  pickSim: () => pickAsig(aid => testSimulacro(aid)),
  pickTema: () => pickAsig((aid, tid) => testTema(aid, tid), true),
  openTest: el => abrirTest(el.dataset.id),
  responder: el => responder(+el.dataset.k),
  siguiente: () => siguiente(),
  explFallos: () => explFallos(),
  repetirTest: async () => {
    const c = cur(), T = c.test;
    const preguntas = barajar(T.preguntas.map(p => ({ ...p })));
    const d = await q(sb.from('estudio_tests').insert({ tipo: T.tipo, asignatura_id: T.asignatura_id, fecha: hoyStr(), titulo: T.titulo, preguntas }).select().single());
    S.tests.unshift({ id: d.id, fecha: d.fecha, tipo: d.tipo, asignatura_id: d.asignatura_id, titulo: d.titulo, aciertos: null, total: null, created_at: d.created_at });
    stack[stack.length - 1] = { v: 'test', test: d, i: 0, resp: [] }; render(); window.scrollTo(0, 0);
  },
  tab: el => tab(el.dataset.tab),
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  if (el.tagName === 'INPUT') return; // los checkbox van por 'change'
  const f = ACT[el.dataset.act]; if (f) { e.preventDefault(); f(el); }
});
document.addEventListener('change', e => { const el = e.target; if (el.matches('input[data-act=toggleTask]')) toggleTask(el.dataset.id, el); });

/* ================= ACCESO ================= */
let aMode = 'in';
$('#aseg').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; aMode = b.dataset.a;
  $('#aseg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  $('#aNameL').classList.toggle('hide', aMode !== 'up'); $('#aGo').textContent = aMode === 'up' ? 'Crear cuenta' : 'Entrar';
  $('#aPass').autocomplete = aMode === 'up' ? 'new-password' : 'current-password'; $('#aMsg').classList.add('hide');
});
function aMsg(t, err) { const m = $('#aMsg'); m.textContent = t; m.className = 'msg' + (err ? ' err' : ''); }
const traduce = m => /Invalid login/i.test(m) ? 'Email o contraseña incorrectos' : /Email not confirmed/i.test(m) ? 'Tienes que confirmar tu email: revisa tu correo (y la carpeta de spam)' : /already registered/i.test(m) ? 'Ese email ya tiene cuenta: pulsa «Entrar»' : /at least 6/i.test(m) ? 'La contraseña debe tener al menos 6 caracteres' : /rate limit|security purposes/i.test(m) ? 'Demasiados intentos seguidos, espera un minuto y vuelve a probar' : m;
$('#aform').addEventListener('submit', async e => {
  e.preventDefault(); const b = $('#aGo'); b.disabled = true;
  const email = $('#aEmail').value.trim(), password = $('#aPass').value;
  try {
    if (aMode === 'up') {
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { nombre: $('#aName').value.trim() }, emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
      if (!data.session) { const r2 = await sb.auth.signInWithPassword({ email, password }); if (r2.error) aMsg('¡Cuenta creada! Te hemos enviado un email: ábrelo para confirmar y luego entra aquí.'); }
    } else { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error; }
  } catch (err) { aMsg(traduce(err.message || ''), true); } finally { b.disabled = false; }
});
$('#aForgot').addEventListener('click', async () => {
  const email = $('#aEmail').value.trim();
  if (!email) { aMsg('Escribe tu email arriba y vuelve a pulsar aquí.', true); $('#aEmail').focus(); return; }
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  aMsg(error ? traduce(error.message) : 'Te hemos enviado un email para cambiar la contraseña.', !!error);
});

let arrancado = null;
async function entrar(u) {
  user = u; pintarUser();
  sb.rpc('app_registrar', { p_app: 'mis-estudios' }).then(() => {}, () => {}); // panel de usuarios
  if (arrancado === u.id) return; arrancado = u.id;
  $('#auth').classList.add('hide'); $('#app').classList.remove('hide');
  $('#view').innerHTML = '<p class="mute" style="text-align:center;padding:40px">Cargando…</p>';
  await loadAll(); stack = [{ v: 'hoy' }]; render();
  if (S.fotos.some(f => f.estado === 'pendiente')) leerPendientes();
}
function salir() { user = null; arrancado = null; S = { asigs: [], temas: [], fotos: [], plan: [], tests: [], expl: [] }; $('#app').classList.add('hide'); $('#auth').classList.remove('hide'); }
sb.auth.onAuthStateChange((ev, session) => {
  if (ev === 'PASSWORD_RECOVERY') {
    setTimeout(() => {
      openModal(`<h3>Nueva contraseña</h3><input id="nPass" type="password" minlength="6" placeholder="Mínimo 6 caracteres" autocomplete="new-password"><button class="btn p" id="nOk">Guardar</button>`);
      $('#nOk').onclick = async () => { const { error } = await sb.auth.updateUser({ password: $('#nPass').value }); if (error) toast(traduce(error.message)); else { closeModal(); toast('Contraseña cambiada'); } };
    }, 300);
  }
  if (session?.user) setTimeout(() => entrar(session.user), 0); else setTimeout(salir, 0);
});
// Al volver a la app (por ejemplo, al día siguiente) se recargan los datos
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !user || cur().v === 'test') return;
  await loadAll(); if (['hoy', 'asigs', 'asig', 'tests'].includes(cur().v)) render();
});
}
