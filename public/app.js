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
  if (m.role === "user") {
    // FOTO: mostra a miniatura da foto dentro da bolha
    const img = typeof m.thumb === "string" && m.thumb.startsWith("data:image/") ? `<img class="chat-img" src="${m.thumb}" alt="Foto enviada">` : "";
    return `<div class="msg user" data-i="${i}"><div class="mwrap"><div class="bubble">${img}${esc(m.content)}</div><div class="acts"><button data-edit>Editar</button><button data-copy>Copiar</button></div></div></div>`;
  }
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

/* ---------- foto ---------- */
// FOTO: foto escolhida que ainda não foi enviada: { full, thumb } (data URLs JPEG)
let pendingImage = null;

function resizeImage(file, max, quality) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * s);
      cv.height = Math.round(img.height * s);
      const g = cv.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); // PNG transparente vira fundo branco
      g.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      resolve(cv.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("img")); };
    img.src = url;
  });
}

function clearPhoto() {
  pendingImage = null;
  $("#preview").hidden = true;
  $("#previewImg").removeAttribute("src");
}

$("#attach").addEventListener("click", () => $("#photo").click());
$("#previewX").addEventListener("click", clearPhoto);
$("#photo").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    const full = await resizeImage(f, 1024, 0.8); // vai para a IA
