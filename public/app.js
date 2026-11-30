"use strict";

const $ = (s) => document.querySelector(s);
const KEY = "astra.v1";

const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z"/></svg>';

let st = { chats: [], current: null, theme: "dark" };

try {
  st = { ...st, ...JSON.parse(localStorage.getItem(KEY)) };
} catch {}

const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(st));
  } catch {
    toast("Armazenamento cheio. Algumas imagens podem não ficar salvas.");
  }
};

const cur = () => st.chats.find((c) => c.id === st.current);

let busy = false, ctrl = null;
let imageBusy = false;

const API = (window.ASTRA_API_BASE || "") + "/api/chat";
const IMAGE_API = (window.ASTRA_API_BASE || "") + "/api/images";

/* ---------- configurações ---------- */

const DEFAULT_SETTINGS = {
  theme: st.settings?.theme || st.theme || "dark",
  animations: true,
  compact: false,
  language: "pt-BR",
  replyLanguage: "auto",
  voice: "default",
  voiceSpeed: "1",
  voiceVolume: 100,
  voiceEnabled: true,
  model: "default",
  creativity: "0.7",
  length: "medium",
  personality: "balanced",
  instructions: "",
  history: true,
  notifications: false,
  enterSend: true
};

st.settings = {
  ...DEFAULT_SETTINGS,
  ...(st.settings || {})
};

function setTheme(t) {
  st.settings.theme = t;

  const actual = t === "auto"
    ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : t;

  st.theme = actual;
  document.documentElement.dataset.theme = actual;
  save();
}

function applySettings() {
  const s = st.settings;

  setTheme(s.theme);

  document.documentElement.classList.toggle(
    "no-animations",
    !s.animations
  );

  document.documentElement.classList.toggle(
    "compact",
    s.compact
  );
}

applySettings();

matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (st.settings.theme === "auto") applySettings();
});

/* ---------- utilidades ---------- */

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;"
}[c]));

function toast(t) {
  const e = $("#toast");
  if (!e) return;

  e.textContent = t;
  e.classList.add("show");

  clearTimeout(toast.t);
  toast.t = setTimeout(() => e.classList.remove("show"), 2600);
}

async function copy(t) {
  try {
    await navigator.clipboard.writeText(t);
  } catch {
    const a = document.createElement("textarea");
    a.value = t;
    document.body.append(a);
    a.select();
    document.execCommand("copy");
    a.remove();
  }

  toast("Copiado!");
}

/* ---------- markdown ---------- */

function md(t) {
  const blocks = [];

  t = t.replace(/```(\w*)[^\n]*\n?([\s\S]*?)(```|$)/g, (_, l, c) => {
    blocks.push(
      `<div class="code"><div class="ch"><span>${esc(l || "código")}</span><button type="button" data-cc>Copiar</button></div><pre><code>${esc(c.replace(/\n$/, ""))}</code></pre></div>`
    );

    return `\u0000${blocks.length - 1}\u0000`;
  });

  t = esc(t)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*\n]*)\*/g, "$1<em>$2</em>");

  const out = [];
  let list = null;

  const close = () => {
    if (list) {
      out.push(`</${list}>`);
      list = null;
    }
  };

  const open = (k) => {
    if (list !== k) {
      close();
      out.push(`<${k}>`);
      list = k;
    }
  };

  for (const line of t.split("\n")) {
    let m;

    if ((m = line.match(/^(#{1,4})\s+(.*)/))) {
      close();
      const n = m[1].length + 1;
      out.push(`<h${n}>${m[2]}</h${n}>`);
    } else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) {
      open("ul");
      out.push(`<li>${m[1]}</li>`);
    } else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) {
      open("ol");
      out.push(`<li>${m[1]}</li>`);
    } else if (!line.trim()) {
      close();
    } else if (/^\u0000\d+\u0000$/.test(line)) {
      close();
      out.push(line);
    } else {
      close();
      out.push(`<p>${line}</p>`);
    }
  }

  close();

  return out.join("").replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[i]);
}

/* ---------- renderização ---------- */

function renderList() {
  const l = $("#list");

  if (!st.chats.length) {
    l.innerHTML = '<div class="none">Nenhuma conversa ainda.</div>';
    return;
  }

  l.innerHTML = st.chats.map((c) =>
    `<div class="it ${c.id === st.current ? "on" : ""}" data-id="${c.id}">
      <button class="t" data-open>${esc(c.title)}</button>
      <button class="x" data-del aria-label="Apagar conversa">✕</button>
    </div>`
  ).join("");
}

function isGeneratedImage(value) {
  if (typeof value !== "string") return false;

  return (
    value.startsWith("https://") ||
    /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)
  );
}

function msgHTML(m, i) {
  if (m.role === "user") {
    return `<div class="msg user" data-i="${i}">
      <div class="mwrap">
        <div class="bubble">${esc(m.content)}</div>
        <div class="acts">
          <button data-edit>Editar</button>
          <button data-copy>Copiar</button>
        </div>
      </div>
    </div>`;
  }

  const imageHTML =
    isGeneratedImage(m.image)
      ? `<div class="astra-generated-image">
          <img
            src="${esc(m.image)}"
            alt="Imagem gerada pela ASTRA AI"
            loading="lazy"
            style="display:block;width:100%;max-width:520px;height:auto;border-radius:14px;margin-top:12px;"
          >
          <div style="margin-top:8px;">
            <a href="${esc(m.image)}" target="_blank" rel="noopener noreferrer" download="astra-imagem.jpg">Abrir imagem</a>
          </div>
        </div>`
      : "";

  return `<div class="msg ai" data-i="${i}">
    <div class="av">${STAR}</div>
    <div class="mwrap">
      <div class="body">
        ${m.content ? md(m.content) : '<div class="dots"><i></i><i></i><i></i></div>'}
        ${imageHTML}
      </div>
      <div class="acts">
        <button data-copy>Copiar resposta</button>
      </div>
    </div>
  </div>`;
}

function renderChat(stick = true) {
  const c = cur();

  $("#main").classList.toggle(
    "empty",
    !c || !c.messages.length
  );

  $("#msgs").innerHTML = c
    ? c.messages.map(msgHTML).join("")
    : "";

  if (stick) $("#msgs").scrollTop = 1e9;

  renderList();
}

function paint(a) {
  const last = $("#msgs").lastElementChild;
  if (!last) return;

  const box = $("#msgs");
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 140;

  last.querySelector(".body").innerHTML = md(a.content);

  if (near) box.scrollTop = 1e9;
}

function setBusy(b) {
  busy = b;
  $("#main").classList.toggle("busy", b);
  $("#send").disabled = false;
}

/* ---------- conversa ---------- */

function newChat() {
  const c = {
    id: crypto.randomUUID(),
    title: "Nova conversa",
    messages: []
  };

  st.chats.unshift(c);
  st.current = c.id;
  save();

  return c;
}

function go(id) {
  if (busy) ctrl?.abort();

  st.current = id;
  save();
  renderChat();
  closeSide();
}

async function send(text) {
  text = text.trim();

  if (!text || busy) return;

  const c = cur() || newChat();

  c.messages.push({
    role: "user",
    content: text
  });

  if (c.messages.length === 1) {
    c.title = text.slice(0, 42);
  }

  await run(c);
}

async function run(c) {
  const a = {
    role: "assistant",
    content: ""
  };

  const history = c.messages.slice();

  c.messages.push(a);

  ctrl = new AbortController();
  setBusy(true);
  renderChat();

  try {
    const r = await fetch(API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      signal: ctrl.signal,

      body: JSON.stringify({
        messages: history,
        settings: {
          personality: st.settings.personality,
          replyLanguage: st.settings.replyLanguage,
          length: st.settings.length,
          creativity: st.settings.creativity,
          instructions: st.settings.instructions,
          model: st.settings.model
        }
      })
    });

    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.error || `Erro ${r.status}`);
    }

    const rd = r.body.getReader();
    const dec = new TextDecoder();

    let buf = "";

    for (;;) {
      const { done, value } = await rd.read();

      if (done) break;

      buf += dec.decode(value, { stream: true });

      let p;

      while ((p = buf.indexOf("\n\n")) >= 0) {
        const ev = buf.slice(0, p);
        buf = buf.slice(p + 2);

        const line = ev.split("\n").find((l) => l.startsWith("data:"));

        if (!line) continue;

        let j;

        try {
          j = JSON.parse(line.slice(5));
        } catch {
          continue;
        }

        if (j.type === "content_block_delta" && j.delta?.text) {
          a.content += j.delta.text;
          paint(a);
        } else if (j.type === "error") {
          throw new Error(j.error?.message || "Erro da IA");
        }
      }
    }

  } catch (e) {
    if (e.name !== "AbortError") {
      toast(
        e instanceof TypeError
          ? "Sem conexão com o servidor. Verifique sua internet."
          : e.message || "Falha de conexão"
      );
    }
  }

  if (!a.content) {
    c.messages.splice(c.messages.indexOf(a), 1);
  }

  setBusy(false);
  ctrl = null;

  save();

  if (c.id === st.current) {
    renderChat(false);
  }
}

/* ---------- geração de imagens ---------- */

function setupImageGenerator() {
  const form = $("#form");
  const sendButton = $("#send");

  if (!form || !sendButton) return;

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "astra-image-toggle";

  toggle.innerHTML = `
    <svg viewBox="0 0 24 24"
      width="21" height="21"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="4"/>
      <circle cx="8.5" cy="8.5" r="1.5"/>
      <path d="m21 15-5-5L5 21"/>
    </svg>
  `;

  toggle.title = "Gerar imagem";
  toggle.setAttribute("aria-label", "Gerar imagem");

  toggle.style.cssText = `
    width:42px;
    height:42px;
    min-width:42px;
    border:1px solid rgba(167,139,250,.25);
    border-radius:50%;
    display:flex;
    align-items:center;
    justify-content:center;
    padding:0;
    margin-right:7px;
    background:rgba(139,92,246,.16);
    color:#bd9cff;
    cursor:pointer;
    transition:.2s;
  `;

  toggle.addEventListener("mouseenter", () => {
    toggle.style.background = "rgba(139,92,246,.30)";
  });

  toggle.addEventListener("mouseleave", () => {
    toggle.style.background = "rgba(139,92,246,.16)";
  });

  sendButton.parentNode.insertBefore(toggle, sendButton);

  const panel = document.createElement("section");
  panel.id = "astraImagePanel";
  panel.hidden = true;

  panel.style.cssText = `
    padding:14px;
    margin:0 0 12px;
    border:1px solid var(--line,#302448);
    border-radius:14px;
    background:var(--panel,#100d1b);
  `;

  panel.innerHTML = `
    <div style="font-weight:700;margin-bottom:8px;">
      🎨 Gerar imagem com ASTRA
    </div>

    <textarea
      id="astraImagePrompt"
      rows="3"
      maxlength="1500"
      placeholder="Descreva a imagem que você quer criar..."
      style="box-sizing:border-box;width:100%;resize:vertical;padding:12px;border-radius:10px;border:1px solid var(--line,#302448);background:var(--bg,#07060d);color:var(--text,#f7f4ff);font:inherit;"
    ></textarea>

    <div style="display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap;">
      <button type="button" id="astraGenerateImage" class="btn primary">
        Gerar imagem
      </button>

      <button type="button" id="astraCloseImage" class="btn ghost">
        Fechar
      </button>

      <span id="astraImageStatus" style="font-size:12px;color:var(--mute,#a39ab9);"></span>
    </div>
  `;

  form.parentNode.insertBefore(panel, form);

  toggle.addEventListener("click", () => {
    panel.hidden = !panel.hidden;

    if (!panel.hidden) {
      $("#astraImagePrompt").focus();
    }
  });

  $("#astraCloseImage").addEventListener("click", () => {
    panel.hidden = true;
  });

  $("#astraGenerateImage").addEventListener("click", generateImage);
}

async function generateImage() {
  if (imageBusy) return;

  const promptEl = $("#astraImagePrompt");
  const status = $("#astraImageStatus");
  const button = $("#astraGenerateImage");

  const prompt = promptEl.value.trim();

  if (prompt.length < 3) {
    toast("Descreva a imagem primeiro.");
    promptEl.focus();
    return;
  }

  imageBusy = true;
  button.disabled = true;
  button.textContent = "Gerando...";
  status.textContent = "A ASTRA está criando sua imagem...";

  try {
    const response = await fetch(IMAGE_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ prompt })
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(result.error || `Erro ${response.status}`);
    }

    if (
      result.ok !== true ||
      !isGeneratedImage(result.image)
    ) {
      throw new Error("A API não retornou uma imagem válida.");
    }

    const c = cur() || newChat();

    c.messages.push({
      role: "user",
      content: "Gere uma imagem: " + prompt
    });

    c.messages.push({
      role: "assistant",
      content: "Aqui está a imagem que você pediu:",
      image: result.image
    });

    if (c.messages.length === 2) {
      c.title = ("Imagem: " + prompt).slice(0, 42);
    }

    save();
    renderChat();

    panelCloseAfterImage();

    toast("Imagem gerada com sucesso!");

  } catch (error) {
    console.error("ASTRA imagem:", error);
    status.textContent = error.message || "Erro ao gerar imagem.";
    toast(error.message || "Não foi possível gerar a imagem.");

  } finally {
    imageBusy = false;
    button.disabled = false;
    button.textContent = "Gerar imagem";
  }
}

function panelCloseAfterImage() {
  const panel = $("#astraImagePanel");
  if (panel) panel.hidden = true;

  const prompt = $("#astraImagePrompt");
  if (prompt) prompt.value = "";

  const status = $("#astraImageStatus");
  if (status) status.textContent = "";
}

/* ---------- entrada de mensagens ---------- */

const input = $("#input");

const grow = () => {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 200) + "px";
};

input.addEventListener("input", grow);

input.addEventListener("keydown", (e) => {
  if (
    st.settings.enterSend &&
    e.key === "Enter" &&
    !e.shiftKey &&
    !e.isComposing
  ) {
    e.preventDefault();
    $("#form").requestSubmit();
  }
});

$("#form").addEventListener("submit", (e) => {
  e.preventDefault();

  if (busy) return ctrl?.abort();

 
$("#form").addEventListener("submit", (e) => {
  e.preventDefault();

  if (busy) return ctrl?.abort();

  const t = input.value;

  input.value = "";
  grow();

  send(t);
});

/* ---------- sugestões ---------- */

$("#sugs").addEventListener("click", (e) => {
  const b = e.target.closest("button");

  if (!b) return;

  if (b.dataset.q) {
    send(b.dataset.q);
  } else {
    input.value = b.dataset.fill;
    grow();
    input.focus();
  }
});

/* ---------- ações das mensagens ---------- */

$("#msgs").addEventListener("click", (e) => {
  const c = cur();
  const t = e.target;

  if (t.matches("[data-cc]")) {
    return copy(
      t.closest(".code").querySelector("code").textContent
    );
  }

  const el = t.closest(".msg");

  if (!el || !c) return;

  const i = +el.dataset.i;
  const m = c.messages[i];

  if (t.matches("[data-copy]")) {
    copy(m.content);
  }

  if (t.matches("[data-edit]") && !busy) {
    el.querySelector(".mwrap").innerHTML = `
      <div class="edit">
        <textarea>${esc(m.content)}</textarea>
        <div>
          <button class="btn ghost" data-cancel>Cancelar</button>
          <button class="btn primary" data-save>Salvar e enviar</button>
        </div>
      </div>
    `;

    const ta = el.querySelector("textarea");

    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }

  if (t.matches("[data-cancel]")) {
    renderChat(false);
  }

  if (t.matches("[data-save]")) {
    const v = el.querySelector("textarea").value.trim();

    if (!v) return;

    c.messages.length = i;

    if (i === 0) {
      c.title = v.slice(0, 42);
    }

    send(v);
  }
});

/* ---------- histórico ---------- */

$("#list").addEventListener("click", (e) => {
  const it = e.target.closest(".it");

  if (!it) return;

  if (e.target.matches("[data-del]")) {
    if (busy && it.dataset.id === st.current) {
      ctrl?.abort();
    }

    st.chats = st.chats.filter(
      (c) => c.id !== it.dataset.id
    );

    if (st.current === it.dataset.id) {
      st.current = null;
    }

    save();
    renderChat();
    toast("Conversa apagada");
  } else {
    go(it.dataset.id);
  }
});

$("#new").addEventListener("click", () => {
  if (busy) ctrl?.abort();

  st.current = null;

  save();
  renderChat();
  closeSide();
  input.focus();
});

/* ---------- menu lateral ---------- */

const openSide = () => $(".app").classList.add("open");
const closeSide = () => $(".app").classList.remove("open");

$("#menu").onclick = openSide;
$("#scrim").onclick = closeSide;

/* ---------- configurações ---------- */

const settingIds = {
  setTheme: "theme",
  setAnimations: "animations",
  setCompact: "compact",
  setLanguage: "language",
  setReplyLanguage: "replyLanguage",
  setVoice: "voice",
  setVoiceSpeed: "voiceSpeed",
  setVoiceVolume: "voiceVolume",
  setVoiceEnabled: "voiceEnabled",
  setModel: "model",
  setCreativity: "creativity",
  setLength: "length",
  setPersonality: "personality",
  setInstructions: "instructions",
  setHistory: "history",
  setNotifications: "notifications",
  setEnterSend: "enterSend"
};

function loadSettings() {
  for (const [id, key] of Object.entries(settingIds)) {
    const el = $("#" + id);

    if (!el) continue;

    if (el.type === "checkbox") {
      el.checked = !!st.settings[key];
    } else {
      el.value = st.settings[key];
    }
  }
}

/* Abrir configurações */

$("#openSet").onclick = () => {
  $("#modal").hidden = false;
  closeSide();
  loadSettings();
};

/* Fechar configurações */

$("#closeSet").onclick = () => {
  $("#modal").hidden = true;
};

$("#modal").addEventListener("click", (e) => {
  if (e.target.id === "modal") {
    e.target.hidden = true;
  }
});

/* Trocar abas */

document.querySelectorAll(".settings-tab").forEach((tab) => {
  tab.onclick = () => {
    document.querySelectorAll(".settings-tab").forEach((b) => {
      b.classList.remove("active");
    });

    document.querySelectorAll(".settings-page").forEach((p) => {
      p.classList.remove("active");
    });

    tab.classList.add("active");

    document
      .querySelector(`[data-page="${tab.dataset.tab}"]`)
      ?.classList.add("active");
  };
});

/* Salvar configurações */

$("#saveSettings").onclick = () => {
  for (const [id, key] of Object.entries(settingIds)) {
    const el = $("#" + id);

    if (!el) continue;

    st.settings[key] = el.type === "checkbox"
      ? el.checked
      : el.value;
  }

  applySettings();
  save();

  $("#settingsStatus").textContent = "Configurações salvas!";

  toast("Configurações salvas!");
};

/* Restaurar configurações */

$("#resetSettings").onclick = () => {
  st.settings = { ...DEFAULT_SETTINGS };

  loadSettings();
  applySettings();
  save();

  $("#settingsStatus").textContent = "Configurações restauradas";

  toast("Configurações restauradas");
};

/* Alternar tema pelo botão superior */

$("#themeTop").onclick = () => {
  setTheme(st.theme === "dark" ? "light" : "dark");
};

/* ---------- apagar histórico ---------- */

$("#wipe").onclick = () => {
  if (!st.chats.length) {
    return toast("Não há conversas para apagar");
  }

  if (!confirm("Apagar todas as conversas? Isso não pode ser desfeito.")) {
    return;
  }

  ctrl?.abort();

  st.chats = [];
  st.current = null;

  save();
  renderChat();

  $("#modal").hidden = true;

  toast("Histórico apagado");
};

/* ---------- teclado ---------- */

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    $("#modal").hidden = true;
    closeSide();
  }
});

/* ---------- app Android (Capacitor) ---------- */

const cap = window.Capacitor;
const native = !!cap?.isNativePlatform?.();

const HIDE_STATUS_BAR = false;

if (native) {
  const plug = (n) => {
    try {
      return cap.Plugins?.[n] || cap.registerPlugin(n);
    } catch {
      return null;
    }
  };

  const bar = plug("StatusBar");
  const appPlug = plug("App");

  const style = () => {
    try {
      bar?.setStyle({
        style: st.theme === "dark" ? "DARK" : "LIGHT"
      });

      if (HIDE_STATUS_BAR) bar?.hide();
    } catch {}
  };

  style();

  new MutationObserver(style).observe(
    document.documentElement,
    {
      attributes: true,
      attributeFilter: ["data-theme"]
    }
  );

  appPlug?.addListener("backButton", () => {
    if (!$("#modal").hidden) {
      $("#modal").hidden = true;
    } else if ($(".app").classList.contains("open")) {
      closeSide();
    } else if (busy) {
      ctrl?.abort();
    } else {
      appPlug.minimizeApp?.();
    }
  });

  if (!window.ASTRA_API_BASE) {
    toast("Servidor da IA não configurado neste app.");
  }
}

/* ---------- inicialização ---------- */

setupImageGenerator();
renderChat();

/* ---------- integração ASTRA LIVE ---------- */

Object.assign(window, {
  st,
  cur,
  newChat,
  save,
  renderChat,
  toast,
  esc,

  get busy() {
    return busy;
  },

  get ctrl() {
    return ctrl;
  }
});
