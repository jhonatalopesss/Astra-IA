"use strict";
/* ASTRA LIVE: conversa por voz.
   Fluxo: microfone -> detecção de fala (VAD) -> /api/stt (Whisper) -> /api/chat (modo voz, streaming)
   -> fala por frase assim que ela chega. Falar por cima da ASTRA interrompe a resposta.
   Usa as funções e variáveis de app.js (st, cur, newChat, save, renderChat, toast, esc, busy, ctrl). */
(() => {
  const $l = (s) => document.querySelector(s);
  const root = $l("#live"), orb = $l("#orb"), statusEl = $l("#lvStatus"), textEl = $l("#lvText"), muteBtn = $l("#lvMute");
  const BASE = window.ASTRA_API_BASE || "";
  const FRAME = 40; // ms entre leituras do microfone
  const LABEL = { idle: "Conectando…", listening: "Ouvindo…", transcribing: "Pensando…", thinking: "Pensando…", speaking: "Falando…", muted: "Microfone silenciado" };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let S = null; // sessão ativa

  /* ---------- texto -> frases faladas ---------- */
  function takeSentence(buf, force) {
    const m = /[.!?…]+["”')\]]*\s|\n/.exec(buf);
    if (m) { const end = m.index + m[0].length; return [buf.slice(0, end).trim(), buf.slice(end)]; }
    if (buf.length > 180) {
      const k = buf.lastIndexOf(", ", 180), end = k > 40 ? k + 1 : buf.lastIndexOf(" ", 180);
      if (end > 40) return [buf.slice(0, end).trim(), buf.slice(end)];
    }
    if (force && buf.trim()) return [buf.trim(), ""];
    return [null, buf];
  }
  const clean = (t) => t.replace(/```[\s\S]*?```/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`#>~|]+/g, "").replace(/\p{Extended_Pictographic}/gu, "").replace(/\s+/g, " ").trim();

  /* ---------- voz da ASTRA ---------- */
  // No app Android usa a voz nativa (plugin text-to-speech); no navegador usa speechSynthesis.
  const cap = window.Capacitor, synth = window.speechSynthesis;
  let nativeTTS = null, voice = null;
  try { if (cap?.isNativePlatform?.()) nativeTTS = cap.Plugins?.TextToSpeech || cap.registerPlugin("TextToSpeech"); } catch {}
  function pickVoice() {
    const all = synth ? synth.getVoices() : [];
    const br = all.filter((v) => /^pt[-_]BR/i.test(v.lang));
    voice = br.find((v) => /google|francisca|luciana|antonio|thalita|natural/i.test(v.name)) || br[0] || all.find((v) => /^pt/i.test(v.lang)) || null;
  }
  if (synth) { synth.onvoiceschanged = pickVoice; pickVoice(); }

  const TTS = {
    q: [], playing: false, gen: 0, nativeFail: false,
    busy() { return this.playing || this.q.length > 0; },
    say(t) { const c = clean(t); if (c) { this.q.push(c); this.pump(); } },
    async pump() {
      if (this.playing) return;
      this.playing = true;
      const g = this.gen;
      while (this.q.length && g === this.gen) {
        const t = this.q.shift();
        if (S) setState("speaking");
        await this.one(t, g);
      }
      if (g === this.gen) this.playing = false;
    },
    stop() {
      this.gen++; this.q = []; this.playing = false;
      try { synth?.cancel(); } catch {}
      try { nativeTTS?.stop(); } catch {}
    },
    async one(t, g) {
      if (nativeTTS && !this.nativeFail) {
        try { await nativeTTS.speak({ text: t, lang: "pt-BR", rate: 1.0, pitch: 1.0, volume: 1.0, queueStrategy: 0 }); return; }
        catch { if (g !== this.gen) return; this.nativeFail = true; }
      }
      if (!synth) return;
      await new Promise((res) => {
        const u = new SpeechSynthesisUtterance(t);
        u.lang = "pt-BR"; u.rate = 1.05;
        if (voice) u.voice = voice;
        const done = () => { clearTimeout(tm); res(); };
        const tm = setTimeout(done, 8000 + t.length * 110); // segurança: alguns navegadores não disparam "onend"
        u.onend = done; u.onerror = done;
        synth.speak(u);
      });
    },
  };

  /* ---------- estado e interface ---------- */
  function setState(s) {
    if (!S) return;
    S.state = s;
    const muted = s === "listening" && S.muted;
    orb.dataset.state = muted ? "muted" : s;
    statusEl.textContent = muted ? LABEL.muted : LABEL[s];
  }
  const showText = (u, a) => { textEl.innerHTML = `<b>Você:</b> ${esc(u)}` + (a ? `<br>${esc(a.slice(-240))}` : ""); textEl.scrollTop = 1e9; };

  /* ---------- microfone: detecção de fala ---------- */
  function level() {
    S.an.getFloatTimeDomainData(S.buf);
    let sum = 0;
    for (let i = 0; i < S.buf.length; i++) sum += S.buf[i] * S.buf[i];
    return Math.sqrt(sum / S.buf.length);
  }
  function pickMime() {
    for (const [type, ext] of [["audio/webm;codecs=opus", "webm"], ["audio/webm", "webm"], ["audio/mp4", "m4a"], ["audio/ogg;codecs=opus", "ogg"]])
      if (MediaRecorder.isTypeSupported?.(type)) return { type, ext };
    return { type: "", ext: "webm" };
  }
  function startRec() {
    S.mt = S.mt || pickMime();
    let r;
    try { r = new MediaRecorder(S.stream, S.mt.type ? { mimeType: S.mt.type } : undefined); } catch { return; }
    const chunks = [];
    r.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    r.start();
    Object.assign(S, { rec: r, chunks, recStart: Date.now(), voiced: 0, quiet: 0, confirmed: false });
  }
  function stopRec(send) {
    const r = S.rec;
    if (!r) return;
    S.rec = null;
    const { chunks, mt, voiced } = S;
    if (send) setState("transcribing");
    r.onstop = () => {
      if (!S) return;
      if (send && voiced >= 8) handleAudio(new Blob(chunks, { type: mt.type || r.mimeType || "audio/webm" }), mt.ext);
      else if (send) setState("listening");
    };
    try { r.stop(); } catch { if (send) setState("listening"); }
  }
  function interrupt() { S.turn++; S.llm?.abort(); S.stt?.abort(); TTS.stop(); }

  function tick() {
    if (!S || S.state === "idle" || S.state === "transcribing") return;
    const r = S.muted ? 0 : level();
    orb.style.setProperty("--lvl", S.state === "listening" ? Math.min(1, r * 8).toFixed(2) : "0");
    if (S.muted) return;
    const speaking = S.state === "speaking";
    const thr = Math.max(0.02, S.floor * 3) * (speaking ? 1.8 : 1); // mais exigente enquanto a ASTRA fala (evita eco)
    const loud = r > thr;
    if (!S.rec && !loud && S.state === "listening") S.floor = S.floor * 0.97 + r * 0.03;
    if (!S.rec) { if (loud) startRec(); return; }
    if (loud) { S.voiced++; S.quiet = 0; } else S.quiet++;
    if (!S.confirmed) {
      if (S.voiced >= (speaking ? 8 : 3)) { S.confirmed = true; interrupt(); setState("listening"); } // fala confirmada: corta a ASTRA
      else if (S.quiet >= 8) stopRec(false); // foi só ruído
    } else if (S.quiet >= 22 || Date.now() - S.recStart > 30000) stopRec(true); // ~0,9 s de silêncio = fim da frase
  }

  /* ---------- voz -> texto -> resposta falada ---------- */
  async function handleAudio(blob, ext) {
    const sess = S, my = ++S.turn;
    sess.stt = new AbortController();
    try {
      const r = await fetch(`${BASE}/api/stt?ext=${ext}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: blob, signal: sess.stt.signal });
      const j = await r.json().catch(() => ({}));
      if (S !== sess || my !== sess.turn) return;
      if (!r.ok) throw new Error(j.error || `Erro ${r.status}`);
      const text = String(j.text || "").trim();
      if (!text) return setState("listening");
      await converse(text, my);
    } catch (e) {
      if (e.name === "AbortError" || S !== sess || my !== sess.turn) return;
      toast(e instanceof TypeError ? "Sem conexão com o servidor." : e.message);
      setState("listening");
    }
  }

  async function converse(text, my) {
    const sess = S, chat = sess.chat, alive = () => S === sess && my === sess.turn;
    chat.messages.push({ role: "user", content: text });
    if (chat.messages.length === 1) chat.title = text.slice(0, 42);
    const history = chat.messages.slice();
    const a = { role: "assistant", content: "" };
    chat.messages.push(a);
    save(); setState("thinking"); showText(text, "");
    sess.llm = new AbortController();
    let buf = "";
    const speakReady = (force) => {
      for (;;) { const [s, rest] = takeSentence(buf, force); buf = rest; if (s === null) break; if (s) TTS.say(s); }
    };
    try {
      const r = await fetch(`${BASE}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, signal: sess.llm.signal, body: JSON.stringify({ messages: history, voice: true }) });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `Erro ${r.status}`); }
      const rd = r.body.getReader(), dec = new TextDecoder();
      let sb = "";
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        sb += dec.decode(value, { stream: true });
        let p;
        while ((p = sb.indexOf("\n\n")) >= 0) {
          const ev = sb.slice(0, p); sb = sb.slice(p + 2);
          const line = ev.split("\n").find((l) => l.startsWith("data:"));
          if (!line) continue;
          let j; try { j = JSON.parse(line.slice(5)); } catch { continue; }
          if (j.type === "content_block_delta" && j.delta?.text) { a.content += j.delta.text; buf += j.delta.text; if (alive()) { speakReady(false); showText(text, a.content); } }
          else if (j.type === "error") throw new Error(j.error?.message || "Erro da IA");
        }
      }
      if (alive()) speakReady(true);
    } catch (e) {
      if (e.name !== "AbortError" && alive()) toast(e instanceof TypeError ? "Sem conexão com o servidor." : e.message);
    }
    if (!a.content) { const i = chat.messages.indexOf(a); if (i >= 0) chat.messages.splice(i, 1); }
    save(); renderChat(false);
    if (alive()) await afterSpeech(my);
  }

  async function afterSpeech(my) {
    while (S && my === S.turn && TTS.busy()) await sleep(100);
    if (S && my === S.turn) setState("listening");
  }

  /* ---------- controles ---------- */
  async function start() {
    if (S) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast("Este navegador não suporta conversa por voz.");
    if (busy) ctrl?.abort();
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch { return toast("Permita o uso do microfone para conversar com a ASTRA."); }
    const AC = window.AudioContext || window.webkitAudioContext, ac = new AC();
    try { await ac.resume(); } catch {}
    const an = ac.createAnalyser();
    an.fftSize = 1024;
    ac.createMediaStreamSource(stream).connect(an);
    const created = !cur(), chat = cur() || newChat();
    S = { stream, ctx: ac, an, buf: new Float32Array(an.fftSize), chat, created, state: "idle", muted: false, turn: 0, floor: 0.01, rec: null, llm: null, stt: null };
    const sess = S, my = S.turn;
    root.hidden = false; textEl.textContent = "";
    muteBtn.setAttribute("aria-pressed", "false"); $l("#lvMuteLabel").textContent = "Silenciar";
    renderChat();
    try { sess.lock = await navigator.wakeLock?.request("screen"); } catch {}
    if (S !== sess) return;
    if (synth && !nativeTTS && synth.getVoices().length && !voice) toast("Não encontrei voz em português neste aparelho. Instale uma voz pt-BR nas configurações de voz do sistema.");
    sess.timer = setInterval(tick, FRAME);
    setState("speaking");
    TTS.say("Oi! Pode falar, estou ouvindo.");
    await afterSpeech(my);
  }

  function end() {
    if (!S) return;
    const s = S; S = null;
    clearInterval(s.timer); s.llm?.abort(); s.stt?.abort(); TTS.stop();
    try { s.rec?.stop(); } catch {}
    s.stream.getTracks().forEach((t) => t.stop());
    Promise.resolve(s.ctx.close?.()).catch(() => {});
    Promise.resolve(s.lock?.release?.()).catch(() => {});
    root.hidden = true; orb.style.setProperty("--lvl", "0");
    if (s.created && !s.chat.messages.length) { st.chats = st.chats.filter((c) => c !== s.chat); st.current = null; }
    save(); renderChat();
  }

  function toggleMute() {
    if (!S) return;
    S.muted = !S.muted;
    S.stream.getAudioTracks().forEach((t) => (t.enabled = !S.muted));
    if (S.muted && S.rec) stopRec(false);
    muteBtn.setAttribute("aria-pressed", String(S.muted));
    $l("#lvMuteLabel").textContent = S.muted ? "Ativar mic" : "Silenciar";
    setState(S.state);
  }

  $l("#liveBtn").addEventListener("click", () => { start(); $l(".app").classList.remove("open"); });
  $l("#liveMic").addEventListener("click", start);
  $l("#lvEnd").addEventListener("click", end);
  muteBtn.addEventListener("click", toggleMute);
  orb.addEventListener("click", () => { if (S && (S.state === "speaking" || S.state === "thinking")) { interrupt(); setState("listening"); } });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") end(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden && S) { end(); toast("Conversa encerrada: o app saiu da tela."); } });

  window.astraLive = { start, end, active: () => !!S, _t: { takeSentence, clean } };
})();
