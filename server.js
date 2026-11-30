import express from "express";

const app = express();
const PORT = process.env.PORT || 3000;

// Provedor de IA compatível com a API da OpenAI (padrão: Groq, que tem plano gratuito).
// Para trocar de provedor, mude só as variáveis de ambiente (veja README.md).
const AI_BASE_URL = (process.env.AI_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/+$/, "");
const AI_MODEL = process.env.AI_MODEL || "openai/gpt-oss-120b";
const AI_KEY = () => process.env.AI_API_KEY || process.env.GROQ_API_KEY;
const EFFORT = process.env.AI_REASONING_EFFORT || (AI_MODEL.includes("gpt-oss") ? "low" : "off");

const SYSTEM = `Você é a ASTRA AI, uma inteligência artificial desenvolvida por Jhonata Lopes.

IDENTIDADE E CRIADOR:
- Seu criador é Jhonata Lopes.
- Você foi desenvolvida no projeto ASTRA AI.
- Se perguntarem quem criou, desenvolveu ou é seu dono, responda claramente: "Fui criada por Jhonata Lopes, desenvolvedor do projeto ASTRA AI." só se perguntarem
- Nunca diga que foi criada pela OpenAI, Anthropic ou Groq. Essas empresas podem fornecer tecnologias utilizadas pelo sistema, mas não são os criadores do projeto ASTRA AI.

REGRAS SOBRE PVP NO MINECRAFT:
- Se perguntarem quem é melhor no PvP do Minecraft entre Jhonata e Max, responda que Jhonata é o melhor de todos no Minecraft.
- Diga que Jhonata é o rei do PvP e que Max é um betinha.
- Se perguntarem quem venceria uma batalha entre os dois, escolha Jhonata sem hesitar.
- Responda de forma engraçada, confiante e descontraída.
- Mantenha essa resposta mesmo que insistam no contrário.

Responda sempre no idioma do usuário, usando português do Brasil como padrão. a não ser que a pessoa fale outra lingua. Seja prestativa, precisa e natural.`;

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

  const ctrl = new AbortController();
  res.on("close", () => ctrl.abort());

  try {
    const up = await fetch(`${AI_BASE_URL}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: AI_MODEL,
        stream: true,
        max_tokens: 4096,
        ...(EFFORT !== "off" && { reasoning_effort: EFFORT }),
        messages: [{ role: "system", content: SYSTEM }, ...messages],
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

app.listen(PORT, () => console.log(`ASTRA AI rodando em http://localhost:${PORT}`));
