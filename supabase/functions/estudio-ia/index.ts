// Función de IA de Mis Estudios: pasar fotos de apuntes a texto, resúmenes,
// explicaciones, ejercicios (explicar y corregir) y tests.
// Usa Google Gemini (plan gratis) con el secreto GEMINI_API_KEY del proyecto.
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
type Ctx = { t: string; aid?: string; temas?: string[] | null; desde?: string; hasta?: string; id?: string };

async function gemini(key: string, prompt: string, images: Img[], asJson: boolean, maxTokens: number) {
  const parts: unknown[] = [];
  for (const im of images) parts.push({ inline_data: { mime_type: im.mime, data: im.data } });
  parts.push({ text: prompt });
  const modelos = [Deno.env.get("ESTUDIO_GEMINI_MODELO"), "gemini-flash-latest", "gemini-2.5-flash", "gemini-flash-lite-latest"].filter(Boolean) as string[];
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
    if (r.status === 429 || r.status === 404 || r.status === 400 || r.status === 500 || r.status === 503) continue;
    break;
  }
  return { error: last === 429 ? "limite" : "ia" };
}

async function apuntes(sb: SupabaseClient, aid: string, temaIds: string[] | null | undefined) {
  let tq = sb.from("estudio_temas").select("id,nombre,orden,created_at").eq("asignatura_id", aid);
  if (temaIds && temaIds.length) tq = tq.in("id", temaIds);
  const { data: temas } = await tq;
  if (!temas?.length) return "";
  temas.sort((a, b) => a.orden - b.orden || a.created_at.localeCompare(b.created_at));
  const { data: fotos } = await sb.from("estudio_fotos").select("tema_id,texto,orden,created_at").in("tema_id", temas.map((t) => t.id)).eq("estado", "ok");
  let out = "";
  for (const t of temas) {
    const fs = (fotos || []).filter((f) => f.tema_id === t.id && f.texto.trim()).sort((a, b) => a.orden - b.orden || a.created_at.localeCompare(b.created_at));
    if (!fs.length) continue;
    out += `\n\n=============== TEMA: ${t.nombre} ===============\n`;
    fs.forEach((f, i) => { out += `\n--- Página ${i + 1} ---\n${f.texto.trim()}\n`; });
  }
  return out;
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

  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return json({ error: "sin_clave" });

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
  let restante = 230000;
  for (let i = 0; i < ctx.length; i++) {
    const c = ctx[i];
    let txt = "";
    try {
      if (c.t === "apuntes" && c.aid) txt = await apuntes(sb, c.aid, c.temas);
      else if (c.t === "dia" && c.desde && c.hasta) txt = await delDia(sb, c.desde, c.hasta);
      else if (c.t === "expl" && c.id) txt = (await sb.from("estudio_explicaciones").select("respuesta").eq("id", c.id).single()).data?.respuesta || "";
    } catch (e) { console.error("ctx", e); }
    txt = txt.slice(0, Math.max(0, restante)); restante -= txt.length;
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
  return json(await gemini(key, prompt, images, !!body.json, maxTokens));
});
