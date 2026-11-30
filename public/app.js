"use strict";
const $ = (s) => document.querySelector(s);
const KEY = "astra.v1";
const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z"/></svg>';

let st = { chats: [], current: null, theme: "dark" };
try { st = { ...st, ...JSON.parse(localStorage.getItem(KEY)) }; } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
const cur = () => st.chats.find((c) => c.id === st.current);
let busy = false, ctrl = null;
const API = (window.ASTRA_API_BASE || "") + "/api/chat"; // vazio na web; URL do servidor no app Android

/* ---------- utilidades ---------- */
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("show"), 2600); }
async function copy(t) {
  try { await navigator.clipboard.writeText(t); }
  catch { const a = document.createElement("textarea"); a.value = t; document.body.append(a); a.select(); document.execCommand("copy"); a.remove(); }
  toast("Copiado!");
}

/* ---------- markdown (seguro: escapa tudo antes) ---------- */
function md(t) {
  const blocks = [];
  t = t.replace(/```(\w*)[^\n]*\n?([\s\S]*?)(```|$)/g, (_, l, c) => {
    blocks.push(`<div class="code"><div class="ch"><span>${esc(l || "código")}</span><button type="button" data-cc>Copiar</button></div><pre><code>${esc(c.replace(/\n$/, ""))}</code></pre></div>`);
    return `\u0000${blocks.length - 1}\u0000`;
  });
  t = esc(t).replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\s][^*\n]*)\*/g, "$1<em>$2</em>");
  const out = []; let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const open = (k) => { if (list !== k) { close(); out.push(`<${k}>`); list = k; } };
  for (const line of t.split("\n")) {
    let m;
    if ((m = line.match(/^(#{1,4})\s+(.*)/))) { close(); const n = m[1].length + 1; out.push(`<h${n}>${m[2]}</h${n}>`); }
    else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { open("ul"); out.push(`<li>${m[1]}</li>`); }
    else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { open("ol"); out.push(`<li>${m[1]}</li>`); }
    else if (!line.trim()) close();
    else if (/^\u0000\d+\u0000$/.test(line)) { close(); out.push(line); }
    else { close(); out.push(`<p>${line}</p>`); }
  }
  close();
  return out.join("").replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[i]);
}

/* ---------- tema ---------- */
function setTheme(t) { st.theme = t; document.documentElement.dataset.theme = t; save(); }
setTheme(st.theme);

/* ---------- renderização ---------- */
function renderList() {
  const l = $("#list");
  if (!st.chats.length) { l.innerHTML = '<div class="none">Nenhuma conversa ainda.</div>'; return; }
  l.innerHTML = st.chats.map((c) => `<div class="it ${c.id === st.current ? "on" : ""}" data-id="${c.id}"><button class="t" data-open>${esc(c.title)}</button><button class="x" data-del aria-label="Apagar conversa">✕</button></div>`).join("");
}
function msgHTML(m, i) {
  if (m.role === "user")
    return `<div class="msg user" data-i="${i}"><div class="mwrap"><div class="bubble">${esc(m.content)}</div><div class="acts"><button data-edit>Editar</button><button data-copy>Copiar</button></div></div></div>`;
  return `<div class="msg ai" data-i="${i}"><div class="av">${STAR}</div><div class="mwrap"><div class="body">${m.content ? md(m.content) : '<div class="dots"><i></i><i></i><i></i></div>'}</div><div class="acts"><button data-copy>Copiar resposta</button></div></div></div>`;
}
function renderChat(stick = true) {
  const c = cur();
  $("#main").classList.toggle("empty", !c || !c.messages.length);
  $("#msgs").innerHTML = c ? c.messages.map(msgHTML).join("") : "";
  if (stick) $("#msgs").scrollTop = 1e9;
  renderList();
}
function paint(a) {
  const last = $("#msgs").lastElementChild; if (!last) return;
  const box = $("#msgs"), near = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
  last.querySelector(".body").innerHTML = md(a.content);
  if (near) box.scrollTop = 1e9;
}
function setBusy(b) { busy = b; $("#main").classList.toggle("busy", b); $("#send").disabled = false; }

/* ---------- conversa ---------- */
function newChat() {
  const c = { id: crypto.randomUUID(), title: "Nova conversa", messages: [] };
  st.chats.unshift(c); st.current = c.id; save(); return c;
}
function go(id) { if (busy) ctrl?.abort(); st.current = id; save(); renderChat(); closeSide(); }

async function send(text) {
  text = text.trim(); if (!text || busy) return;
  const c = cur() || newChat();
  c.messages.push({ role: "user", content: text });
  if (c.messages.length === 1) c.title = text.slice(0, 42);
  await run(c);
}

async function run(c) {
  const a = { role: "assistant", content: "" };
  const history = c.messages.slice();
  c.messages.push(a);
  ctrl = new AbortController(); setBusy(true); renderChat();
  try {
    const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal, body: JSON.stringify({ messages: history }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `Erro ${r.status}`); }
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let p;
      while ((p = buf.indexOf("\n\n")) >= 0) {
        const ev = buf.slice(0, p); buf = buf.slice(p + 2);
        const line = ev.split("\n").find((l) => l.startsWith("data:")); if (!line) continue;
        let j; try { j = JSON.parse(line.slice(5)); } catch { continue; }
        if (j.type === "content_block_delta" && j.delta?.text) { a.content += j.delta.text; paint(a); }
        else if (j.type === "error") throw new Error(j.error?.message || "Erro da IA");
      }
    }
  } catch (e) {
    if (e.name !== "AbortError") toast(e instanceof TypeError ? "Sem conexão com o servidor. Verifique sua internet." : e.message || "Falha de conexão");
  }
  if (!a.content) c.messages.splice(c.messages.indexOf(a), 1);
  setBusy(false); ctrl = null; save(); if (c.id === st.current) renderChat(false);
}

/* ---------- eventos ---------- */
const input = $("#input");
const grow = () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 200) + "px"; };
input.addEventListener("input", grow);
input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#form").requestSubmit(); } });
$("#form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (busy) return ctrl?.abort();
  const t = input.value; input.value = ""; grow(); send(t);
});

$("#sugs").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.q) send(b.dataset.q);
  else { input.value = b.dataset.fill; grow(); input.focus(); }
});

$("#msgs").addEventListener("click", (e) => {
  const c = cur(), t = e.target;
  if (t.matches("[data-cc]")) return copy(t.closest(".code").querySelector("code").textContent);
  const el = t.closest(".msg"); if (!el || !c) return;
  const i = +el.dataset.i, m = c.messages[i];
  if (t.matches("[data-copy]")) copy(m.content);
  if (t.matches("[data-edit]") && !busy) {
    el.querySelector(".mwrap").innerHTML = `<div class="edit"><textarea>${esc(m.content)}</textarea><div><button class="btn ghost" data-cancel>Cancelar</button><button class="btn primary" data-save>Salvar e enviar</button></div></div>`;
    const ta = el.querySelector("textarea"); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  }
  if (t.matches("[data-cancel]")) renderChat(false);
  if (t.matches("[data-save]")) {
    const v = el.querySelector("textarea").value.trim(); if (!v) return;
    c.messages.length = i; if (i === 0) c.title = v.slice(0, 42);
    send(v);
  }
});

$("#list").addEventListener("click", (e) => {
  const it = e.target.closest(".it"); if (!it) return;
  if (e.target.matches("[data-del]")) {
    if (busy && it.dataset.id === st.current) ctrl?.abort();
    st.chats = st.chats.filter((c) => c.id !== it.dataset.id);
    if (st.current === it.dataset.id) st.current = null;
    save(); renderChat(); toast("Conversa apagada");
  } else go(it.dataset.id);
});

$("#new").addEventListener("click", () => { if (busy) ctrl?.abort(); st.current = null; save(); renderChat(); closeSide(); input.focus(); });
const openSide = () => $(".app").classList.add("open"), closeSide = () => $(".app").classList.remove("open");
$("#menu").onclick = openSide; $("#scrim").onclick = closeSide;
$("#themeTop").onclick = () => setTheme(st.theme === "dark" ? "light" : "dark");
$("#openSet").onclick = () => { $("#modal").hidden = false; closeSide(); };
$("#closeSet").onclick = () => ($("#modal").hidden = true);
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") e.target.hidden = true; });
document.querySelectorAll(".seg button").forEach((b) => (b.onclick = () => setTheme(b.dataset.theme)));
$("#wipe").onclick = () => {
  if (!st.chats.length) return toast("Não há conversas para apagar");
  if (!confirm("Apagar todas as conversas? Isso não pode ser desfeito.")) return;
  ctrl?.abort(); st.chats = []; st.current = null; save(); renderChat(); $("#modal").hidden = true; toast("Histórico apagado");
};
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { $("#modal").hidden = true; closeSide(); } });


/* ---------- app Android (Capacitor) ---------- */
const cap = window.Capacitor, native = !!cap?.isNativePlatform?.();
const HIDE_STATUS_BAR = false; // true = esconde a barra de status (tela cheia total)
if (native) {
  const plug = (n) => { try { return cap.Plugins?.[n] || cap.registerPlugin(n); } catch { return null; } };
  const bar = plug("StatusBar"), appPlug = plug("App");
  const style = () => { try { bar?.setStyle({ style: st.theme === "dark" ? "DARK" : "LIGHT" }); if (HIDE_STATUS_BAR) bar?.hide(); } catch {} };
  style();
  new MutationObserver(style).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  appPlug?.addListener("backButton", () => {
    if (!$("#modal").hidden) $("#modal").hidden = true;
    else if ($(".app").classList.contains("open")) closeSide();
    else if (busy) ctrl?.abort();
    else appPlug.minimizeApp?.();
  });
  if (!window.ASTRA_API_BASE) toast("Servidor da IA não configurado neste app.");
}

renderChat();
// Disponibilizar funções para o ASTRA LIVE
Object.assign(window, {
  st,
  cur,
  newChat,
  save,
  renderChat,
  toast,
  esc
});

Object.defineProperties(window, {
  busy: {
    configurable: true,
    get: () => busy
  },
  ctrl: {
    configurable: true,
    get: () => ctrl
  }
});
