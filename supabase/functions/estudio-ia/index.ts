// Función de IA de Mis Estudios: pasar fotos de apuntes a texto, resúmenes,
// explicaciones, ejercicios (explicar y corregir) y tests.
// IA gratis: Groq (GROQ_API_KEY); también admite Ollama Cloud (OLLAMA_API_KEY) y Google Gemini (GEMINI_API_KEY).
//
// La app envía peticiones pequeñas: las fotos y los apuntes los lee esta función
// directamente de Supabase (con la sesión del usuario, así solo ve lo suyo).
//   fotos: ["ruta/en/almacen.jpg", ...]           → se envían a la IA como imágenes
//   ctx:   [{t:"apuntes", aid, temas:[ids]|null},   → sustituye {{CTX0}}, {{CTX1}}... en el prompt
//           {t:"dia", desde, hasta},
//           {t:"expl", id}]
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const SISTEMA = `Eres un profesor particular excelente, paciente y muy claro, que ayuda a un estudiante a preparar sus exámenes.
Respondes SIEMPRE en español de España, con un tono cercano pero riguroso.
Te basas en los apuntes del estudiante: respeta su terminología, su notación y lo que su profesor ha dado.
Si algo de los apuntes está incompleto o confuso, lo completas con conocimiento correcto y lo indicas ("Esto no viene en tus apuntes, pero...").
Nunca te inventas datos; si no estás seguro de algo lo dices.
Formato: Markdown (títulos ##, listas, **negritas**, tablas cuando ayuden). Fórmulas matemáticas en LaTeX entre $...$ o $$...$$.`;

type Img = { data: string; mime: string };
type Ctx = { t: string; aid?: string; temas?: string[] | null; desde?: string; hasta?: string; id?: string; max?: number };

async function gemini(key: string, prompt: string, images: Img[], asJson: boolean, maxTokens: number) {
  const parts: unknown[] = [];
  for (const im of images) parts.push({ inline_data: { mime_type: im.mime, data: im.data } });
  parts.push({ text: prompt });
  const modelos = [Deno.env.get("ESTUDIO_GEMINI_MODELO"), "gemini-3.6-flash", "gemini-flash-latest", "gemini-3-flash", "gemini-2.5-flash", "gemini-flash-lite-latest"].filter(Boolean) as string[];
  let last = 0;
  for (const m of modelos) {
    const gen: Record<string, unknown> = { maxOutputTokens: maxTokens, temperature: asJson ? 0.4 : 0.6 };
    if (asJson) gen.responseMimeType = "application/json";
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: SISTEMA }] }, contents: [{ role: "user", parts }], generationConfig: gen }),
    });
    last = r.status;
    if (r.ok) {
      const d = await r.json();
      const text = (d.candidates?.[0]?.content?.parts || []).filter((p: { thought?: boolean }) => !p.thought)
        .map((p: { text?: string }) => p.text || "").join("");
      if (text) return { text };
      console.error("Gemini vacío", m, JSON.stringify(d).slice(0, 500));
      continue;
    }
    console.error("Gemini", m, r.status, (await r.text()).slice(0, 500));
    if ([400, 401, 403, 404, 429, 500, 503].includes(r.status)) continue; // probar el siguiente modelo
    break;
  }
  return { error: last === 429 ? "limite" : last === 401 || last === 403 ? "clave_mala" : "ia" };
}

// Groq (plan gratis, sin tarjeta): se usa si existe el secreto GROQ_API_KEY.
// Pregunta a Groq qué modelos hay (la lista cambia a menudo).
let groqLista: string[] | null = null;
async function groqModelos(key: string) {
  if (groqLista) return groqLista;
  const r = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${key}` } });
  const d = r.ok ? await r.json() : { data: [] };
  groqLista = (d.data || []).filter((m: { active?: boolean }) => m.active !== false).map((m: { id: string }) => m.id);
  console.log("Groq modelos:", groqLista!.join(", "));
  return groqLista!;
}
async function groq(key: string, prompt: string, images: Img[], asJson: boolean, maxTokens: number) {
  const conFotos = images.length > 0;
  const todos = await groqModelos(key);
  const noChat = /whisper|tts|guard|prompt-guard|orpheus|playai|compound|allam/i;
  const preferidos = conFotos
    ? [Deno.env.get("ESTUDIO_GROQ_MODELO_FOTOS"), "qwen3-vl", "llama-4", "maverick", "scout", "vision", "vl", "qwen3.", "gemma", "kimi", "qwen"]
    : [Deno.env.get("ESTUDIO_GROQ_MODELO"), "gpt-oss-120b", "kimi-k2", "qwen3", "llama-3.3-70b", "gpt-oss", "llama"];
  const orden: string[] = [];
  for (const p of preferidos.filter(Boolean) as string[]) for (const m of todos) if (m.includes(p) && !noChat.test(m) && !orden.includes(m)) orden.push(m);
  for (const m of todos) if (!noChat.test(m) && !orden.includes(m)) orden.push(m); // si no ve fotos, Groq responde 400 y se prueba el siguiente
  const content: unknown[] = images.slice(0, 5).map((im) => ({ type: "image_url", image_url: { url: `data:${im.mime};base64,${im.data}` } }));
  content.push({ type: "text", text: prompt });
  let last = 0;
  for (const m of orden.slice(0, 6)) {
    const body: Record<string, unknown> = {
      model: m, temperature: asJson ? 0.4 : 0.6, max_completion_tokens: Math.max(3000, Math.min(maxTokens, 5000)),
      messages: [{ role: "system", content: SISTEMA }, { role: "user", content: conFotos ? content : prompt }],
    };
    // Que no gaste el espacio de la respuesta «pensando»
    if (/gpt-oss/.test(m)) { body.reasoning_effort = "low"; body.include_reasoning = false; }
    else if (/qwen3/.test(m)) body.reasoning_effort = "none";
    if (asJson) body.response_format = { type: "json_object" };
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body),
    });
    last = r.status;
    if (r.ok) {
      const d = await r.json();
      const text = d.choices?.[0]?.message?.content || "";
      if (text) return { text };
      console.error("Groq vacío", m, d.choices?.[0]?.finish_reason, JSON.stringify(d.usage || {}));
      continue;
    }
    console.error("Groq", m, r.status, (await r.text()).slice(0, 400));
    if (r.status === 401) break;
  }
  return { error: last === 429 ? "limite" : last === 401 || last === 403 ? "clave_mala" : "ia" };
}

// Ollama Cloud (plan gratis, sin tarjeta): se usa si existe el secreto OLLAMA_API_KEY.
// Pregunta a Ollama qué modelos hay (la lista cambia a menudo) y recuerda cuáles son de pago.
const ollamaCache: { modelos?: string[]; fotos: Record<string, boolean>; pago: Set<string> } = { fotos: {}, pago: new Set() };
async function ollamaModelos(key: string) {
  if (ollamaCache.modelos) return ollamaCache.modelos;
  const r = await fetch("https://ollama.com/api/tags", { headers: { Authorization: `Bearer ${key}` } });
  const d = r.ok ? await r.json() : { models: [] };
  ollamaCache.modelos = (d.models || []).map((m: { name?: string; model?: string }) => m.name || m.model).filter(Boolean);
  console.log("Ollama modelos:", ollamaCache.modelos!.join(", "));
  return ollamaCache.modelos!;
}
async function ollamaVeFotos(key: string, m: string) {
  if (m in ollamaCache.fotos) return ollamaCache.fotos[m];
  let ok = /vl|vision|gemma3|ministral|llava|kimi-k2\.[5-9]|qwen3\.5/i.test(m);
  try {
    const r = await fetch("https://ollama.com/api/show", { method: "POST", headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ model: m }) });
    if (r.ok) { const d = await r.json(); if (Array.isArray(d.capabilities)) ok = d.capabilities.includes("vision"); }
  } catch { /* se usa la suposición por el nombre */ }
  return (ollamaCache.fotos[m] = ok);
}
async function ollama(key: string, prompt: string, images: Img[], asJson: boolean) {
  const conFotos = images.length > 0;
  const preferidos = conFotos
    ? [Deno.env.get("ESTUDIO_OLLAMA_MODELO_FOTOS"), "qwen3-vl", "gemma3", "ministral-3", "kimi", "qwen3.5", "mistral"]
    : [Deno.env.get("ESTUDIO_OLLAMA_MODELO"), "gpt-oss:120b", "glm", "deepseek", "qwen3", "kimi", "gpt-oss", "gemma3", "ministral"];
  const todos = await ollamaModelos(key);
  const orden: string[] = [];
  for (const p of preferidos.filter(Boolean) as string[]) for (const m of todos) if (m.includes(p) && !orden.includes(m)) orden.push(m);
  for (const m of todos) if (!orden.includes(m)) orden.push(m);
  const user: Record<string, unknown> = { role: "user", content: prompt + (asJson ? "\n\nResponde SOLO con el JSON, sin texto antes ni después." : "") };
  if (conFotos) user.images = images.map((im) => im.data);
  let last = 0, intentos = 0;
  for (const m of orden) {
    if (ollamaCache.pago.has(m)) continue;
    if (conFotos && !(await ollamaVeFotos(key, m))) continue;
    if (++intentos > 6) break;
    const r = await fetch("https://ollama.com/api/chat", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: m, stream: false, think: false, messages: [{ role: "system", content: SISTEMA }, user], options: { temperature: asJson ? 0.4 : 0.6 } }),
    });
    last = r.status;
    if (r.ok) {
      const d = await r.json();
      const text = String(d.message?.content || "").replace(/^<think>[\s\S]*?<\/think>\s*/, "");
      if (text) return { text };
      continue;
    }
    const err = (await r.text()).slice(0, 300);
    console.error("Ollama", m, r.status, err);
    if (r.status === 402 || r.status === 410) { ollamaCache.pago.add(m); continue; }
    if (r.status === 401) break;
    continue;
  }
  return { error: last === 429 ? "limite" : last === 401 ? "clave_mala" : last === 402 ? "pago" : "ia" };
}

// Firma de las páginas leídas de un tema (cambia si se añade, quita o corrige algo). Igual que en la app.
function firma(fs: { id: string; texto: string }[]) {
  const s = fs.filter((f) => f.texto.trim()).sort((a, b) => a.id.localeCompare(b.id)).map((f) => `${f.id}:${f.texto.length}`).join("|");
  let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(16) + "-" + s.length;
}
// Apuntes de los temas pedidos. Si no caben en el presupuesto, usa el resumen interno (condensado) de cada tema largo.
async function apuntes(sb: SupabaseClient, aid: string, temaIds: string[] | null | undefined, presupuesto: number) {
  let tq = sb.from("estudio_temas").select("id,nombre,orden,created_at,condensado,condensado_firma").eq("asignatura_id", aid);
  if (temaIds && temaIds.length) tq = tq.in("id", temaIds);
  const { data: temas } = await tq;
  if (!temas?.length) return "";
  temas.sort((a, b) => a.orden - b.orden || a.created_at.localeCompare(b.created_at));
  const { data: fotos } = await sb.from("estudio_fotos").select("id,tema_id,texto,orden,created_at,tipo,nombre").in("tema_id", temas.map((t) => t.id)).eq("estado", "ok");
  const bloques = temas.map((t) => {
    const fs = (fotos || []).filter((f) => f.tema_id === t.id && f.texto.trim()).sort((a, b) => a.orden - b.orden || a.created_at.localeCompare(b.created_at));
    let txt = "";
    fs.forEach((f, i) => { txt += f.tipo === "documento" ? `\n--- Documento: ${f.nombre} ---\n${f.texto.trim()}\n` : `\n--- Página ${i + 1} ---\n${f.texto.trim()}\n`; });
    const cond = t.condensado && t.condensado_firma === firma(fs) ? t.condensado : "";
    return { t, txt, cond };
  }).filter((b) => b.txt);
  const cab = (b: { t: { nombre: string } }) => `\n\n=============== TEMA: ${b.t.nombre} ===============\n`;
  const completo = bloques.map((b) => cab(b) + b.txt).join("");
  if (completo.length <= presupuesto) return completo;
  // No cabe: resumen interno de los temas largos y reparto del espacio entre temas
  const parte = Math.floor(presupuesto / bloques.length) - 80;
  return bloques.map((b) => {
    let x = b.txt.length > parte && b.cond ? `(Esquema completo de los apuntes de este tema)\n${b.cond}` : b.txt;
    if (x.length > parte) x = x.slice(0, parte) + "\n[… apuntes recortados por longitud]";
    return cab(b) + x;
  }).join("");
}

async function delDia(sb: SupabaseClient, desde: string, hasta: string) {
  const [a, t, f, x] = await Promise.all([
    sb.from("estudio_asignaturas").select("id,nombre"),
    sb.from("estudio_temas").select("id,nombre"),
    sb.from("estudio_fotos").select("asignatura_id,tema_id,texto").eq("estado", "ok").gte("created_at", desde).lt("created_at", hasta),
    sb.from("estudio_explicaciones").select("asignatura_id,pregunta,respuesta").gte("created_at", desde).lt("created_at", hasta),
  ]);
  const an = (id: string) => a.data?.find((r) => r.id === id)?.nombre || "";
  const tn = (id: string) => t.data?.find((r) => r.id === id)?.nombre || "";
  let out = "";
  if (f.data?.length) out += "APUNTES QUE HA SUBIDO Y ESTUDIADO:\n" + f.data.map((r) => `[${an(r.asignatura_id)} · ${tn(r.tema_id)}]\n${r.texto}`).join("\n\n");
  if (x.data?.length) out += "\n\nRESÚMENES, EXPLICACIONES Y EJERCICIOS QUE HA TRABAJADO:\n" + x.data.map((r) => `[${an(r.asignatura_id)} · ${r.pregunta}]\n${String(r.respuesta).slice(0, 12000)}`).join("\n\n");
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "metodo" }, 405);

  const auth = req.headers.get("Authorization") || "";
  try {
    const p = JSON.parse(atob(auth.replace(/^Bearer\s+/i, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (p.role !== "authenticated" || !p.sub || p.is_anonymous) return json({ error: "sesion" }, 401);
  } catch { return json({ error: "sesion" }, 401); }

  // Claves (se limpian por si se pegaron con espacios, saltos de línea o comillas)
  const limpia = (v?: string) => (v || "").replace(/[^\x21-\x7E]/g, "").replace(/^["']|["']$/g, "");
  const groqKey = limpia(Deno.env.get("GROQ_API_KEY"));
  const key = limpia(Deno.env.get("GEMINI_API_KEY"));
  const ollamaKey = limpia(Deno.env.get("OLLAMA_API_KEY"));
  if (!key && !groqKey && !ollamaKey) return json({ error: "sin_clave" });

  let body: { prompt?: string; fotos?: string[]; ctx?: Ctx[]; json?: boolean; max_tokens?: number };
  try { body = await req.json(); } catch { return json({ error: "peticion" }, 400); }
  let prompt = String(body.prompt || "").slice(0, 60000);
  if (!prompt) return json({ error: "peticion" }, 400);

  // Cliente de Supabase con la sesión del usuario (las reglas de seguridad siguen aplicando)
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });

  // Contexto: apuntes, lo estudiado en un día, o una explicación guardada
  const ctx = Array.isArray(body.ctx) ? body.ctx.slice(0, 12) : [];
  // La IA gratuita (Groq) admite unas 8.000 «palabras-token» por minuto: el texto de contexto se limita
  let restante = groqKey ? 15000 : (ollamaKey ? 120000 : 230000);
  for (let i = 0; i < ctx.length; i++) {
    const c = ctx[i];
    let txt = "";
    try {
      const tope = Math.min(restante, Number(c.max) || restante);
      if (c.t === "apuntes" && c.aid) txt = await apuntes(sb, c.aid, c.temas, tope);
      else if (c.t === "dia" && c.desde && c.hasta) txt = await delDia(sb, c.desde, c.hasta);
      else if (c.t === "expl" && c.id) txt = (await sb.from("estudio_explicaciones").select("respuesta").eq("id", c.id).single()).data?.respuesta || "";
    } catch (e) { console.error("ctx", e); }
    txt = txt.slice(0, Math.max(0, Math.min(restante, Number(c.max) || restante))); restante -= txt.length;
    prompt = prompt.split(`{{CTX${i}}}`).join(txt || "(vacío)");
  }

  // Imágenes desde el almacén
  const images: Img[] = [];
  for (const path of (Array.isArray(body.fotos) ? body.fotos : []).slice(0, 8)) {
    const { data, error } = await sb.storage.from("estudio-fotos").download(String(path));
    if (error || !data) { console.error("foto", path, error); return json({ error: "foto" }); }
    images.push({ data: encodeBase64(new Uint8Array(await data.arrayBuffer())), mime: data.type || "image/jpeg" });
  }

  const maxTokens = Math.min(Math.max(Number(body.max_tokens) || 12000, 500), 24000);
  const asJson = !!body.json;
  // Se prueba cada IA que tenga clave, por orden, hasta que una responda
  let r: { text?: string; error?: string } = { error: "sin_clave" };
  if (groqKey) { r = await groq(groqKey, prompt, images, asJson, maxTokens); if (!r.error) return json(r); }
  if (ollamaKey) { const o = await ollama(ollamaKey, prompt, images, asJson); if (!o.error) return json(o); if (!groqKey) r = o; }
  if (key) { const g = await gemini(key, prompt, images, asJson, maxTokens); if (!g.error || (!groqKey && !ollamaKey)) r = g; }
  return json(r);
});
