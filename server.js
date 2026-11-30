import express from "express";

const app = express();
const PORT = process.env.PORT || 3000;
const MODEL = process.env.MODEL || "claude-sonnet-5-5";
const SYSTEM = `Você é a ASTRA AI, uma assistente de inteligência artificial prestativa, precisa e natural.
Responda sempre no idioma do usuário (padrão: português do Brasil). Ajude com perguntas gerais, estudos, textos, ideias, resumos e programação.
Explique com clareza, use Markdown (listas, títulos curtos, blocos de código com a linguagem) quando ajudar, e admita quando não souber algo.`;

app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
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

// Limite simples por IP: 20 mensagens por minuto
const hits = new Map();
app.use("/api", (req, res, next) => {
  const now = Date.now();
  const recent = (hits.get(req.ip) || []).filter((t) => now - t < 60_000);
  if (recent.length >= 20) return res.status(429).json({ error: "Muitas mensagens. Aguarde um minuto." });
  recent.push(now);
  hits.set(req.ip, recent);
  next();
});
setInterval(() => hits.clear(), 10 * 60_000).unref();

app.get("/api/health", (_req, res) => res.json({ ok: true, configured: !!process.env.ANTHROPIC_API_KEY }));

app.post("/api/chat", async (req, res) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(500).json({ error: "Servidor sem ANTHROPIC_API_KEY configurada." });

  const messages = (Array.isArray(req.body?.messages) ? req.body.messages : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-40)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 20000) }));
  if (!messages.length || messages.at(-1).role !== "user") return res.status(400).json({ error: "Mensagem inválida." });

  const ctrl = new AbortController();
  res.on("close", () => ctrl.abort());

  try {
    const up = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: 4096, stream: true, system: SYSTEM, messages }),
    });
    if (!up.ok) {
      console.error("Anthropic API", up.status, await up.text());
      return res.status(502).json({ error: `A API de IA retornou erro (${up.status}). Verifique a chave e o modelo.` });
    }
    res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    for await (const chunk of up.body) res.write(chunk);
    res.end();
  } catch (e) {
    if (e.name === "AbortError") return;
    console.error(e);
    if (!res.headersSent) res.status(500).json({ error: "Falha ao contatar a IA." });
    else res.end();
  }
});

app.listen(PORT, () => console.log(`ASTRA AI rodando em http://localhost:${PORT}`));
