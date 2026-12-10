// Función de IA de Mis Estudios: pasar fotos de apuntes a texto, resúmenes,
// explicaciones, ejercicios (explicar y corregir) y tests.
// Usa Google Gemini (plan gratis) con el secreto GEMINI_API_KEY del proyecto.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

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

type Img = { data: string; mime?: string };

async function gemini(key: string, prompt: string, images: Img[], asJson: boolean, maxTokens: number) {
  const parts: unknown[] = [];
  for (const im of images) parts.push({ inline_data: { mime_type: im.mime || "image/jpeg", data: im.data } });
  parts.push({ text: prompt });
  const modelos = [Deno.env.get("ESTUDIO_GEMINI_MODELO"), "gemini-flash-latest", "gemini-2.5-flash", "gemini-flash-lite-latest"].filter(Boolean) as string[];
  let last = 0;
  for (const m of modelos) {
    const gen: Record<string, unknown> = { maxOutputTokens: maxTokens, temperature: asJson ? 0.4 : 0.6 };
    if (asJson) gen.responseMimeType = "application/json";
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SISTEMA }] },
        contents: [{ role: "user", parts }],
        generationConfig: gen,
      }),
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
    if (r.status === 429) continue; // probar con otro modelo (cada uno tiene su propio límite gratis)
    if (r.status !== 404 && r.status !== 400 && r.status !== 503 && r.status !== 500) break;
  }
  return { error: last === 429 ? "limite" : "ia" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "metodo" }, 405);

  // Solo usuarios con sesión iniciada
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const p = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (p.role !== "authenticated" || !p.sub || p.is_anonymous) return json({ error: "sesion" }, 401);
  } catch { return json({ error: "sesion" }, 401); }

  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return json({ error: "sin_clave" });

  let body: { prompt?: string; images?: Img[]; json?: boolean; max_tokens?: number };
  try { body = await req.json(); } catch { return json({ error: "peticion" }, 400); }
  const prompt = String(body.prompt || "").slice(0, 250000);
  if (!prompt) return json({ error: "peticion" }, 400);
  const images = (Array.isArray(body.images) ? body.images : []).slice(0, 8).filter((i) => i && typeof i.data === "string");
  const total = images.reduce((s, i) => s + i.data.length, 0);
  if (total > 14_000_000) return json({ error: "imagen_grande" }, 400);
  const maxTokens = Math.min(Math.max(Number(body.max_tokens) || 12000, 500), 24000);

  return json(await gemini(key, prompt, images, !!body.json, maxTokens));
});
