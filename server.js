import express from "express";

const app = express();
const PORT = process.env.PORT || 3000;

// Provedor de IA compatível com a API da OpenAI (padrão: Groq, que tem plano gratuito).
// Para trocar de provedor, mude só as variáveis de ambiente (veja README.md).
const AI_BASE_URL = (process.env.AI_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/+$/, "");
const AI_MODEL = process.env.AI_MODEL || "openai/gpt-oss-120b";
const AI_KEY = () => process.env.AI_API_KEY || process.env.GROQ_API_KEY;
const EFFORT = process.env.AI_REASONING_EFFORT || (AI_MODEL.includes("gpt-oss") ? "low" : "off");
const STT_BASE_URL = (process.env.STT_BASE_URL || AI_BASE_URL).replace(/\/+$/, "");
const STT_MODEL = process.env.STT_MODEL || "whisper-large-v3-turbo";
const VISION_MODEL = process.env.AI_VISION_MODEL || "meta-llama/llama-4-scout-17b-16e-instruct";
const VOICE_RULES = `

Você está numa conversa por voz em tempo real, como uma ligação. Responda em português do Brasil, de forma natural e falada, normalmente em 1 a 3 frases curtas. Não use Markdown, listas, tabelas, emojis nem blocos de código. Escreva números e siglas de modo fácil de pronunciar. Se o pedido exigir algo longo (textos extensos ou código), dê um resumo falado e diga que pode enviar o conteúdo completo no chat de texto.`;
const SYSTEM = `Você é a ASTRA AI, uma assistente de inteligência artificial prestativa, precisa e natural.
Responda sempre no idioma do usuário (padrão: português do Brasil). Ajude com perguntas gerais, estudos, textos, ideias, resumos e programação.
Explique com clareza, use Markdown (listas, títulos curtos, blocos de código com a linguagem) quando ajudar, e admita quando não souber algo.`;

app.set("trust proxy", 1);
app.use(express.json({ limit: "6mb" }));
app.use(express.static("public"));

// CORS: permite o app Android (Capacitor) chamar a API hospedada
const ORIGINS = (process.env.ALLOWED_ORIGINS || "https://localhost,capacitor://localhost,http://localhost").split(",");
app.use("/api", (req, res, next) => {
  const o = req.headers.origin;
  if (o && ORIGINS.includes(o)) {
    res.set({ "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", Vary: "Origin" });
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// Limite simples por IP: 40 chamadas por minuto (uma volta no ASTRA LIVE usa 2: transcrição + resposta)
const hits = new Map();
app.use("/api", (req, res, next) => {
  const now = Date.now();
  const recent = (hits.get(req.ip) || []).filter((t) => now - t < 60_000);
  if (recent.length >= 40) return res.status(429).json({ error: "Muitas mensagens. Aguarde um minuto." });
  recent.push(now);
  hits.set(req.ip, recent);
  next();
});
setInterval(() => hits.clear(), 10 * 60_000).unref();

app.get("/api/health", (_req, res) => res.json({ ok: true, configured: !!AI_KEY() }));

// Converte o stream do provedor (formato OpenAI) para os eventos que a interface já entende.
async function relay(up, res) {
  const dec = new TextDecoder();
  const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
  let buf = "";
  for await (const chunk of up.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const d = line.slice(5).trim();
      if (!d || d === "[DONE]") continue;
      let j;
      try { j = JSON.parse(d); } catch { continue; }
      if (j.error) { send({ type: "error", error: { message: j.error.message || "Erro da IA" } }); continue; }
      const text = j.choices?.[0]?.delta?.content;
      if (text) send({ type: "content_block_delta", delta: { text } });
    }
  }
}

app.post("/api/chat", async (req, res) => {
  const key = AI_KEY();
  if (!key) return res.status(500).json({ error: "Servidor sem AI_API_KEY configurada." });

  const messages = (Array.isArray(req.body?.messages) ? req.body.messages : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-40)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 20000) }));
  if (!messages.length || messages.at(-1).role !== "user") return res.status(400).json({ error: "Mensagem inválida." });

  // Foto opcional: data URL (base64) anexada à última mensagem do usuário
  const image = req.body?.image;
  const hasImage = typeof image === "string" && /^data:image\/(png|jpe?g|webp|gif);base64,/.test(image) && image.length < 5_500_000;
  if (image && !hasImage) return res.status(400).json({ error: "Imagem inválida ou grande demais." });
  if (hasImage) {
    const last = messages.at(-1);
    last.content = [
      { type: "text", text: last.content },
      { type: "image_url", image_url: { url: image } },
    ];
  }

  const voice = req.body?.voice === true;
  const ctrl = new AbortController();
  res.on("close", () => ctrl.abort());

  try {
    const up = await fetch(`${AI_BASE_URL}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: hasImage ? VISION_MODEL : AI_MODEL,
        stream: true,
        max_tokens: voice ? 1500 : 4096,
        ...(EFFORT !== "off" && !hasImage && { reasoning_effort: EFFORT }),
        messages: [{ role: "system", content: voice ? SYSTEM + VOICE_RULES : SYSTEM }, ...messages],
      }),
    });
    if (!up.ok) {
      console.error("API de IA", up.status, await up.text());
      const msg = up.status === 429 ? "O limite gratuito da IA foi atingido. Aguarde um instante e tente de novo."
        : up.status === 401 || up.status === 403 ? "A chave da API de IA é inválida ou não tem permissão."
        : `A API de IA retornou erro (${up.status}). Verifique o modelo e a chave.`;
      return res.status(up.status === 429 ? 429 : 502).json({ error: msg });
    }
    res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    await relay(up, res);
    res.end();
  } catch (e) {
    if (e.name === "AbortError") return;
    console.error(e);
    if (!res.headersSent) res.status(500).json({ error: "Falha ao contatar a IA." });
    else res.end();
  }
});

// ASTRA LIVE: transcreve o áudio do usuário (Whisper via API compatível com a OpenAI)
const AUDIO_EXT = ["webm", "m4a", "mp4", "ogg", "wav"];
const HALLUCINATION = /amara\.org|legendas? pela comunidade|obrigad[oa] por assistir|inscreva-se no canal/i;

app.post("/api/stt", express.raw({ type: () => true, limit: "8mb" }), async (req, res) => {
  const key = AI_KEY();
  if (!key) return res.status(500).json({ error: "Servidor sem AI_API_KEY configurada." });
  if (!Buffer.isBuffer(req.body) || req.body.length < 1000) return res.status(400).json({ error: "Áudio inválido." });
  const ext = AUDIO_EXT.includes(req.query.ext) ? req.query.ext : "webm";

  const form = new FormData();
  form.append("file", new Blob([req.body]), `audio.${ext}`);
  form.append("model", STT_MODEL);
  form.append("language", "pt");
  form.append("response_format", "json");
  form.append("temperature", "0");

  const ctrl = new AbortController();
  res.on("close", () => ctrl.abort());
  try {
    const up = await fetch(`${STT_BASE_URL}/audio/transcriptions`, {
      method: "POST",
      signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(30_000)]),
      headers: { authorization: `Bearer ${key}` },
      body: form,
    });
    if (!up.ok) {
      console.error("API de transcrição", up.status, await up.text());
      const msg = up.status === 429 ? "O limite gratuito de transcrição foi atingido. Aguarde um instante."
        : up.status === 401 || up.status === 403 ? "A chave da API não tem permissão para transcrição."
        : up.status === 400 || up.status === 413 || up.status === 415 ? "Não consegui ler esse áudio. Tente falar de novo."
        : `A transcrição retornou erro (${up.status}).`;
      const code = up.status === 429 ? 429 : up.status === 400 || up.status === 413 || up.status === 415 ? 422 : 502;
      return res.status(code).json({ error: msg });
    }
    const data = await up.json();
    let text = String(data.text || "").trim();
    if (HALLUCINATION.test(text)) text = ""; // o Whisper inventa estas frases quando ouve só ruído
    res.json({ text });
  } catch (e) {
    if (e.name === "AbortError" && ctrl.signal.aborted) return; // o usuário cancelou
    console.error(e);
    if (res.headersSent) return;
    if (e.name === "TimeoutError" || e.name === "AbortError") return res.status(504).json({ error: "A transcrição demorou demais. Tente de novo." });
    res.status(500).json({ error: "Falha ao transcrever o áudio." });
  }
});

// Erros do Express (corpo grande demais, JSON inválido...) sempre em JSON, que é o que o site e o ASTRA LIVE leem.
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  const error = status === 413 ? "Mensagem ou áudio grande demais. Fale em trechos menores."
    : status < 500 ? "Requisição inválida."
    : "Erro interno do servidor.";
  if (status >= 500) console.error(err);
  res.status(status).json({ error });
});

app.listen(PORT, () => console.log(`ASTRA AI rodando em http://localhost:${PORT}`));
