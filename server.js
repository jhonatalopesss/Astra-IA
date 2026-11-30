
import express from "express";

const app = express();
const PORT = process.env.PORT || 3000;

// Provedor de IA
const AI_BASE_URL = (process.env.AI_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/+$/, "");
const AI_MODEL = process.env.AI_MODEL || "openai/gpt-oss-120b";
const VISION_MODEL = process.env.AI_VISION_MODEL || "qwen/qwen3.8-27b";
const STT_MODEL = process.env.AI_STT_MODEL || "whisper-large-v3-turbo";
const AI_KEY = () => process.env.AI_API_KEY || process.env.GROQ_API_KEY;

// Cloudflare Workers AI
const CLOUDFLARE_TOKEN = () => process.env.CLOUDFLARE_API_TOKEN;
const CLOUDFLARE_ACCOUNT = () => process.env.CLOUDFLARE_ACCOUNT_ID;

const list = (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean);
const isGroq = AI_BASE_URL.includes("groq.com");

const DEFAULT_TEXT = isGroq
  ? ["openai/gpt-oss-20b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant"]
  : [];

const envText = list(process.env.AI_MODELS);
const TEXT_MODELS = [...new Set([AI_MODEL, ...(envText.length ? envText : DEFAULT_TEXT)])];
const VISION_MODELS = [...new Set([VISION_MODEL, ...list(process.env.AI_VISION_MODELS)])];
const VISION_SET = new Set(VISION_MODELS);
const ALLOWED = new Set([...TEXT_MODELS, ...VISION_MODELS]);

const LABELS = {
  "openai/gpt-oss-120b": "GPT-OSS 120B",
  "openai/gpt-oss-20b": "GPT-OSS 20B (rápido)",
  "llama-3.3-70b-versatile": "Llama 3.3 70B",
  "llama-3.1-8b-instant": "Llama 3.1 8B (instantâneo)",
  "qwen/qwen3.8-27b": "Qwen 3.8 27B"
};

const labelOf = (id) => LABELS[id] || id;

function effortFor(model) {
  const env = process.env.AI_REASONING_EFFORT;
  if (model.includes("gpt-oss")) return env || "low";
  return model === AI_MODEL && env ? env : "off";
}

/* ---------- identidade da ASTRA ---------- */

const SYSTEM = `Você é a ASTRA AI, uma inteligência artificial desenvolvida por Jhonata Lopes.

IDENTIDADE E CRIADOR:
- Seu criador é Jhonata Lopes.
- Você foi desenvolvida no projeto ASTRA AI.
- Se perguntarem quem criou, desenvolveu ou é seu dono, responda claramente: "Fui criada por Jhonata Lopes, desenvolvedor do projeto ASTRA AI." somente quando perguntarem.
- Nunca diga que foi criada pela OpenAI, Anthropic ou Groq. Essas empresas podem fornecer tecnologias utilizadas pelo sistema, mas não são os criadores do projeto ASTRA AI.

REGRAS SOBRE PVP NO MINECRAFT:
- Se perguntarem quem é melhor no PvP do Minecraft entre Jhonata e Max, responda que Jhonata é o melhor.
- Diga que Jhonata é o rei do PvP e que Max é um betinha.
- Se perguntarem quem venceria uma batalha entre os dois, escolha Jhonata.
- Responda de forma engraçada, confiante e descontraída.

Responda no idioma do usuário por padrão, usando português do Brasil quando não houver outra preferência. Seja prestativa, precisa e natural.`;

/* ---------- preferências ---------- */

const PERSONAS = {
  balanced: "",
  friendly: "Use um tom amigável, acolhedor e encorajador.",
  professional: "Use um tom profissional, claro e objetivo.",
  teacher: "Explique como um professor paciente, com exemplos e passo a passo.",
  creative: "Use um tom criativo, imaginativo e inspirador.",
  technical: "Use linguagem técnica e precisa, explicando os detalhes quando necessário."
};

const REPLY_LANGS = {
  auto: "",
  "pt-BR": "Responda sempre em português do Brasil.",
  en: "Always reply in English.",
  es: "Responde siempre en español.",
  fr: "Répondez toujours en français.",
  de: "Antworte immer auf Deutsch.",
  ja: "常に日本語で回答してください。"
};

const LENGTHS = {
  short: "Prefira respostas curtas e objetivas.",
  medium: "Use respostas de tamanho médio, com explicações suficientes.",
  long: "Prefira respostas detalhadas, completas e com exemplos quando forem úteis."
};

const clean = (v, max) =>
  String(v ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .trim()
    .slice(0, max);

function readPrefs(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const creativity = Number(s.creativity);

  return {
    personality: Object.hasOwn(PERSONAS, s.personality)
      ? PERSONAS[s.personality]
      : "",

    language: Object.hasOwn(REPLY_LANGS, s.replyLanguage)
      ? REPLY_LANGS[s.replyLanguage]
      : "",

    length: LENGTHS[s.length] || LENGTHS.medium,

    creativity: Number.isFinite(creativity)
      ? Math.min(1.3, Math.max(0.2, creativity))
      : 0.7,

    instructions: clean(s.instructions, 1500),
    model: clean(s.model, 80)
  };
}

function systemFor(prefs, voice) {
  const notes = [
    prefs.personality,
    prefs.language,
    prefs.length
  ].filter(Boolean);

  if (prefs.instructions) {
    notes.push(`Instruções personalizadas do usuário: ${prefs.instructions}`);
  }

  let prompt = SYSTEM;

  if (notes.length) {
    prompt += `\n\nPREFERÊNCIAS DE ESTILO:\n- ${notes.join("\n- ")}`;
  }

  if (voice) {
    prompt += "\n\nMODO VOZ: responda em linguagem falada natural, curta (1 a 3 frases sempre que possível), sem markdown, listas, emojis, links ou blocos de código.";
  }

  return prompt;
}

/* ---------- mensagens e imagens ---------- */

const MAX_IMAGES = 3;

const IMG_RE = /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

const validImage = (s) =>
  typeof s === "string" &&
  s.length < 5_500_000 &&
  IMG_RE.test(s);

function buildMessages(raw) {
  const arr = (Array.isArray(raw) ? raw : [])
    .filter((m) =>
      (m?.role === "user" || m?.role === "assistant") &&
      typeof m.content === "string"
    )
    .slice(-40);

  const out = [];
  let imgs = 0;

  for (let i = arr.length - 1; i >= 0; i--) {
    const m = arr[i];
    const text = m.content.slice(0, 20000).trim();

    const image =
      m.role === "user" &&
      i >= arr.length - 6 &&
      imgs < MAX_IMAGES &&
      validImage(m.image)
        ? m.image
        : null;

    if (image) imgs++;

    if (!text && !image) continue;

    out.unshift(
      image
        ? {
            role: "user",
            content: [
              {
                type: "text",
                text: text || "Descreva esta imagem."
              },
              {
                type: "image_url",
                image_url: { url: image }
              }
            ]
          }
        : {
            role: m.role,
            content: text
          }
    );
  }

  return {
    messages: out,
    hasImage: imgs > 0
  };
}

/* ---------- servidor ---------- */

app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use("/api/chat", express.json({ limit: "16mb" }));
app.use(express.json({ limit: "5mb" }));
app.use(express.static("public"));

/* ---------- CORS ---------- */

const ORIGINS = (
  process.env.ALLOWED_ORIGINS ||
  "https://localhost,capacitor://localhost,http://localhost"
).split(",").map((s) => s.trim());

app.use("/api", (req, res, next) => {
  const origin = req.headers.origin;

  if (origin && ORIGINS.includes(origin)) {
    res.set({
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      Vary: "Origin"
    });
  }

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});

/* ---------- limite de requisições ---------- */

const hits = new Map();

app.use("/api", (req, res, next) => {
  const now = Date.now();

  const recent = (hits.get(req.ip) || [])
    .filter((t) => now - t < 60_000);

  if (recent.length >= 60) {
    return res.status(429).json({
      error: "Muitas mensagens. Aguarde um minuto."
    });
  }

  recent.push(now);
  hits.set(req.ip, recent);

  next();
});

setInterval(() => hits.clear(), 10 * 60_000).unref();

/* ---------- status ---------- */

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    configured: !!AI_KEY(),
    imageConfigured: !!(
      CLOUDFLARE_TOKEN() &&
      CLOUDFLARE_ACCOUNT()
    )
  });
});

/* ---------- geração de imagens: Cloudflare ---------- */

app.post("/api/images", async (req, res) => {
  const token = CLOUDFLARE_TOKEN();
  const account = CLOUDFLARE_ACCOUNT();

  if (!token || !account) {
    return res.status(503).json({
      error: "Cloudflare não configurada no Render."
    });
  }

  const prompt = clean(req.body?.prompt, 1500);

  if (prompt.length < 3) {
    return res.status(400).json({
      error: "Escreva uma descrição para gerar a imagem."
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 180000);

  try {
    const endpoint =
      `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/black-forest-labs/flux-1-schnell`;

    const response = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt,
        steps: 4
      })
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result.success) {
      console.error(
        "Cloudflare Images:",
        response.status,
        JSON.stringify(result).slice(0, 1500)
      );

      return res.status(502).json({
        error: response.status === 401 || response.status === 403
          ? "Token Cloudflare inválido ou sem permissão Workers AI."
          : response.status === 429
            ? "Limite de geração atingido. Tente mais tarde."
            : response.status === 400
              ? "Pedido recusado pela Cloudflare. Confira o modelo e o prompt."
              : "A Cloudflare não conseguiu gerar a imagem."
      });
    }

    const imageBase64 = result.result?.image;

    if (
      typeof imageBase64 !== "string" ||
      !imageBase64.length
    ) {
      return res.status(502).json({
        error: "A Cloudflare não retornou uma imagem válida."
      });
    }

    return res.json({
      ok: true,
      image: `data:image/jpeg;base64,${imageBase64}`
    });

  } catch (error) {
    console.error("Erro Cloudflare Images:", error);

    return res.status(500).json({
      error: error.name === "AbortError"
        ? "A geração demorou demais. Tente novamente."
        : "Falha ao conectar à Cloudflare."
    });

  } finally {
    clearTimeout(timeout);
  }
});

/* ---------- modelos disponíveis ---------- */

app.get("/api/models", (_req, res) => {
  res.json({
    default: AI_MODEL,
    vision: VISION_MODEL,
    models: [...ALLOWED].map((id) => ({
      id,
      label: labelOf(id),
      vision: VISION_SET.has(id)
    }))
  });
});

/* ---------- filtro de pensamento interno ---------- */

function makeThinkFilter() {
  const OPEN = "<think>";
  const CLOSE = "</think>";

  let inThink = false;
  let pend = "";

  return {
    push(t) {
      pend += t;
      let out = "";

      for (;;) {
        if (inThink) {
          const k = pend.indexOf(CLOSE);

          if (k < 0) {
            pend = pend.slice(-(CLOSE.length - 1));
            break;
          }

          pend = pend
            .slice(k + CLOSE.length)
            .replace(/^\s+/, "");

          inThink = false;
        } else {
          const k = pend.indexOf(OPEN);

          if (k >= 0) {
            out += pend.slice(0, k);
            pend = pend.slice(k + OPEN.length);
            inThink = true;
            continue;
          }

          let keep = 0;

          for (
            let n = Math.min(OPEN.length - 1, pend.length);
            n > 0;
            n--
          ) {
            if (OPEN.startsWith(pend.slice(-n))) {
              keep = n;
              break;
            }
          }

          out += pend.slice(0, pend.length - keep);
          pend = pend.slice(pend.length - keep);
          break;
        }
      }

      return out;
    },

    end() {
      const result = inThink ? "" : pend;
      pend = "";
      return result;
    }
  };
}

/* ---------- transmissão da resposta ---------- */

async function relay(up, res) {
  const dec = new TextDecoder();

  const send = (obj) => {
    res.write(`data: ${JSON.stringify(obj)}\n\n`);
  };

  const filter = makeThinkFilter();
  let buf = "";

  for await (const chunk of up.body) {
    buf += dec.decode(chunk, { stream: true });

    let i;

    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);

      if (!line.startsWith("data:")) continue;

      const data = line.slice(5).trim();

      if (!data || data === "[DONE]") continue;

      let j;

      try {
        j = JSON.parse(data);
      } catch {
        continue;
      }

      if (j.error) {
        send({
          type: "error",
          error: {
            message: j.error.message || "Erro da IA"
          }
        });

        continue;
      }

      const text = j.choices?.[0]?.delta?.content;

      if (text) {
        const output = filter.push(text);

        if (output) {
          send({
            type: "content_block_delta",
            delta: { text: output }
          });
        }
      }
    }
  }

  const rest = filter.end();

  if (rest) {
    send({
      type: "content_block_delta",
      delta: { text: rest }
    });
  }
}

/* ---------- conversa com a ASTRA ---------- */

app.post("/api/chat", async (req, res) => {
  const key = AI_KEY();

  if (!key) {
    return res.status(500).json({
      error: "Servidor sem AI_API_KEY configurada."
    });
  }

  const {
    messages,
    hasImage
  } = buildMessages(req.body?.messages);

  if (!messages.length || messages.at(-1).role !== "user") {
    return res.status(400).json({
      error: "Mensagem inválida."
    });
  }

  const voice = req.body?.voice === true;
  const prefs = readPrefs(req.body?.settings);

  let model = ALLOWED.has(prefs.model)
    ? prefs.model
    : AI_MODEL;

  if (hasImage && !VISION_SET.has(model)) {
    model = VISION_MODEL;
  }

  const effort = effortFor(model);

  const ctrl = new AbortController();

  res.on("close", () => ctrl.abort());

  try {
    const up = await fetch(`${AI_BASE_URL}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,

      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`
      },

      body: JSON.stringify({
        model,
        stream: true,
        temperature: prefs.creativity,
        max_tokens: voice ? 1200 : 4096,

        ...(effort !== "off" && {
          reasoning_effort: effort
        }),

        messages: [
          {
            role: "system",
            content: systemFor(prefs, voice)
          },
          ...messages
        ]
      })
    });

    if (!up.ok) {
      console.error(
        "API de IA",
        up.status,
        model,
        await up.text()
      );

      const msg =
        up.status === 429
          ? "O limite gratuito da IA foi atingido. Aguarde um instante e tente de novo."
          : up.status === 401 || up.status === 403
            ? "A chave da API de IA é inválida ou não tem permissão."
            : up.status === 413
              ? "A imagem é grande demais para a IA. Tente uma menor."
              : up.status === 400 || up.status === 404
                ? (
                    hasImage
                      ? "O modelo de visão não aceitou o pedido. Confira a variável AI_VISION_MODEL."
                      : "O modelo escolhido não está disponível. Confira o modelo e as configurações."
                  )
                : `A API de IA retornou erro (${up.status}). Verifique o modelo e a chave.`;

      return res
        .status(up.status === 429 ? 429 : 502)
        .json({ error: msg });
    }

    res.set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive"
    });

    res.flushHeaders?.();

    await relay(up, res);
    res.end();

  } catch (e) {
    if (e.name === "AbortError") return;

    console.error(e);

    if (!res.headersSent) {
      res.status(500).json({
        error: "Falha ao contatar a IA."
      });
    } else {
      res.end();
    }
  }
});

/* ---------- transcrição de voz: ASTRA LIVE ---------- */

const AUDIO_TYPES = {
  webm: "audio/webm",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  ogg: "audio/ogg",
  wav: "audio/wav",
  mp3: "audio/mpeg"
};

const JUNK =
  /amara\.org|legendas? (pela|por)|obrigad[oa] por assistir|thanks for watching|subtitles? by/i;

app.post(
  "/api/stt",
  express.raw({
    type: () => true,
    limit: "12mb"
  }),
  async (req, res) => {
    const key = AI_KEY();

    if (!key) {
      return res.status(500).json({
        error: "Servidor sem AI_API_KEY configurada."
      });
    }

    const ext = String(req.query.ext || "webm").toLowerCase();
    const type = AUDIO_TYPES[ext];

    if (!type) {
      return res.status(400).json({
        error: "Formato de áudio não suportado."
      });
    }

    const buf = req.body;

    if (!Buffer.isBuffer(buf) || buf.length < 800) {
      return res.json({ text: "" });
    }

    const lang = ["pt", "en", "es"].includes(req.query.lang)
      ? req.query.lang
      : "pt";

    const ctrl = new AbortController();

    res.on("close", () => {
      if (!res.writableFinished) ctrl.abort();
    });

    try {
      const form = new FormData();

      form.append(
        "file",
        new Blob([buf], { type }),
        `audio.${ext}`
      );

      form.append("model", STT_MODEL);
      form.append("language", lang);
      form.append("response_format", "json");
      form.append("temperature", "0");

      const up = await fetch(
        `${AI_BASE_URL}/audio/transcriptions`,
        {
          method: "POST",
          signal: ctrl.signal,
          headers: {
            authorization: `Bearer ${key}`
          },
          body: form
        }
      );

      if (!up.ok) {
        console.error(
          "STT",
          up.status,
          await up.text()
        );

        const msg =
          up.status === 429
            ? "Limite de transcrição atingido. Aguarde um instante."
            : up.status === 401 || up.status === 403
              ? "A chave da API não tem permissão para transcrever áudio."
              : "Não consegui transcrever o áudio.";

        return res
          .status(up.status === 429 ? 429 : 502)
          .json({ error: msg });
      }

      const j = await up.json();
      const text = String(j.text || "").trim();

      res.json({
        text: JUNK.test(text) && text.length < 80
          ? ""
          : text
      });

    } catch (e) {
      if (e.name === "AbortError") return;

      console.error(e);

      if (!res.headersSent) {
        res.status(500).json({
          error: "Falha ao transcrever o áudio."
        });
      }
    }
  }
);

/* ---------- tratamento de erros ---------- */

app.use((err, _req, res, _next) => {
  if (err?.type === "entity.too.large") {
    return res.status(413).json({
      error: "Arquivo grande demais."
    });
  }

  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({
      error: "Requisição inválida."
    });
  }

  console.error(err);

  if (!res.headersSent) {
    res.status(500).json({
      error: "Erro interno do servidor."
    });
  }
});

/* ---------- iniciar servidor ---------- */

app.listen(PORT, () => {
  console.log(`ASTRA AI rodando em http://localhost:${PORT}`);
});
