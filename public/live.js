
"use strict";

/* ASTRA LIVE - VERSÃO CORRIGIDA
   Microfone -> VAD -> /api/stt -> /api/chat -> resposta falada.
*/

(() => {
  const $ = (selector) => document.querySelector(selector);

  const root = $("#live");
  const orb = $("#orb");
  const statusEl = $("#lvStatus");
  const textEl = $("#lvText");
  const muteBtn = $("#lvMute");
  const muteLabel = $("#lvMuteLabel");
  const liveBtn = $("#liveBtn");
  const liveMic = $("#liveMic");
  const endBtn = $("#lvEnd");
  const endBottom = $("#lvEndBottom");

  const toast = (message) => {
    if (typeof window.toast === "function") {
      window.toast(message);
    } else {
      alert(message);
    }
  };

  const app = (name, ...args) => {
    if (typeof window[name] === "function") {
      return window[name](...args);
    }
    return undefined;
  };

  const getCurrentChat = () => app("cur");

  if (!root || !orb || !statusEl || !textEl || !muteBtn) {
    console.error("ASTRA LIVE: elementos do HTML não encontrados.");
    return;
  }

  const BASE = window.ASTRA_API_BASE || "";
  const FRAME = 40;

  const LABEL = {
    idle: "Conectando…",
    listening: "Ouvindo…",
    transcribing: "Pensando…",
    thinking: "Pensando…",
    speaking: "Falando…",
    muted: "Microfone silenciado"
  };

  const sleep = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  let S = null;
  let starting = false;

  /* CONFIGURAÇÕES */

  function settings() {
    return window.st?.settings || {};
  }

  function speechLanguage() {
    const language = settings().replyLanguage || "auto";

    const languages = {
      auto: "pt-BR",
      "pt-BR": "pt-BR",
      en: "en-US",
      es: "es-ES",
      fr: "fr-FR",
      de: "de-DE",
      ja: "ja-JP"
    };

    return languages[language] || "pt-BR";
  }

  function speechRate() {
    const value = Number(settings().voiceSpeed || 1);
    return Math.max(0.5, Math.min(2, value));
  }

  function speechVolume() {
    const value = Number(settings().voiceVolume ?? 100);
    return Math.max(0, Math.min(100, value)) / 100;
  }

  /* TEXTO */

  function takeSentence(buffer, force) {
    const match = /[.!?…]+["”')\]]*\s|\n/.exec(buffer);

    if (match) {
      const end = match.index + match[0].length;
      return [
        buffer.slice(0, end).trim(),
        buffer.slice(end)
      ];
    }

    if (buffer.length > 180) {
      const comma = buffer.lastIndexOf(", ", 180);
      const end = comma > 40
        ? comma + 1
        : buffer.lastIndexOf(" ", 180);

      if (end > 40) {
        return [
          buffer.slice(0, end).trim(),
          buffer.slice(end)
        ];
      }
    }

    if (force && buffer.trim()) {
      return [buffer.trim(), ""];
    }

    return [null, buffer];
  }

  function clean(text) {
    return String(text)
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*_`#>~|]+/g, "")
      .replace(/\p{Extended_Pictographic}/gu, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function escapeHTML(text) {
    return String(text).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);
  }

  /* VOZ */

  const synth = window.speechSynthesis;
  const cap = window.Capacitor;

  let nativeTTS = null;
  let voice = null;

  try {
    if (cap?.isNativePlatform?.()) {
      nativeTTS =
        cap.Plugins?.TextToSpeech ||
        cap.registerPlugin?.("TextToSpeech") ||
        null;
    }
  } catch (error) {
    console.warn("ASTRA LIVE: TTS nativo indisponível.", error);
  }

  function pickVoice() {
    if (!synth) return;

    const voices = synth.getVoices();
    const language = speechLanguage();
    const prefix = language.slice(0, 2);

    const matching = voices.filter((item) =>
      item.lang.toLowerCase().startsWith(prefix.toLowerCase())
    );

    const preference = settings().voice || "default";

    if (preference === "female") {
      voice =
        matching.find((item) =>
          /female|woman|feminina|francisca|luciana|thalita/i.test(item.name)
        ) || matching[0] || null;
    } else if (preference === "male") {
      voice =
        matching.find((item) =>
          /male|man|masculina|antonio|daniel/i.test(item.name)
        ) || matching[0] || null;
    } else {
      voice =
        matching.find((item) =>
          /natural|google|premium/i.test(item.name)
        ) || matching[0] || null;
    }
  }

  if (synth) {
    synth.addEventListener?.("voiceschanged", pickVoice);
    pickVoice();
  }

  const TTS = {
    q: [],
    playing: false,
    gen: 0,
    nativeFail: false,

    busy() {
      return this.playing || this.q.length > 0;
    },

    say(text) {
      if (settings().voiceEnabled === false) return;

      const value = clean(text);

      if (value) {
        this.q.push(value);
        this.pump();
      }
    },

    async pump() {
      if (this.playing) return;

      this.playing = true;
      const generation = this.gen;

      while (
        this.q.length &&
        generation === this.gen
      ) {
        const text = this.q.shift();

        if (S) setState("speaking");

        await this.one(text, generation);
      }

      if (generation === this.gen) {
        this.playing = false;
      }
    },

    stop() {
      this.gen++;
      this.q = [];
      this.playing = false;

      try {
        synth?.cancel();
      } catch {}

      try {
        const result = nativeTTS?.stop?.();
        result?.catch?.(() => {});
      } catch {}
    },

    async one(text, generation) {
      const language = speechLanguage();
      const rate = speechRate();
      const volume = speechVolume();

      if (nativeTTS && !this.nativeFail) {
        try {
          await nativeTTS.speak({
            text,
            lang: language,
            rate,
            pitch: 1,
            volume,
            queueStrategy: 0
          });

          return;
        } catch (error) {
          if (generation !== this.gen) return;

          console.warn("ASTRA LIVE: TTS nativo falhou.", error);
          this.nativeFail = true;
        }
      }

      if (!synth || generation !== this.gen) return;

      await new Promise((resolve) => {
        const utterance = new SpeechSynthesisUtterance(text);

        utterance.lang = language;
        utterance.rate = rate;
        utterance.volume = volume;

        pickVoice();

        if (voice) {
          utterance.voice = voice;
        }

        let finished = false;

        const done = () => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          resolve();
        };

        const timer = setTimeout(
          done,
          10000 + text.length * 120
        );

        utterance.onend = done;
        utterance.onerror = done;

        try {
          synth.speak(utterance);
        } catch {
          done();
        }
      });
    }
  };

  /* INTERFACE */

  function setState(state) {
    if (!S) return;

    S.state = state;

    const muted = state === "listening" && S.muted;

    orb.dataset.state = muted ? "muted" : state;

    statusEl.textContent = muted
      ? LABEL.muted
      : LABEL[state] || "Ouvindo…";
  }

  function showText(userText, assistantText) {
    textEl.innerHTML =
      `<b>Você:</b> ${escapeHTML(userText)}` +
      (assistantText
        ? `<br>${escapeHTML(assistantText.slice(-240))}`
        : "");

    textEl.scrollTop = 100000;
  }

  /* MICROFONE E DETECÇÃO DE FALA */

  function level(session) {
    session.an.getFloatTimeDomainData(session.buf);

    let sum = 0;

    for (let i = 0; i < session.buf.length; i++) {
      sum += session.buf[i] * session.buf[i];
    }

    return Math.sqrt(sum / session.buf.length);
  }

  function pickMime() {
    const types = [
      ["audio/webm;codecs=opus", "webm"],
      ["audio/webm", "webm"],
      ["audio/mp4", "m4a"],
      ["audio/ogg;codecs=opus", "ogg"]
    ];

    for (const [type, ext] of types) {
      try {
        if (window.MediaRecorder.isTypeSupported(type)) {
          return { type, ext };
        }
      } catch {}
    }

    return { type: "", ext: "webm" };
  }

  function startRec(session) {
    if (S !== session || session.rec) return;

    session.mt = session.mt || pickMime();

    let recorder;

    try {
      recorder = new MediaRecorder(
        session.stream,
        session.mt.type
          ? { mimeType: session.mt.type }
          : undefined
      );

      const chunks = [];

      recorder.ondataavailable = (event) => {
        if (event.data?.size) {
          chunks.push(event.data);
        }
      };

      recorder.start();

      Object.assign(session, {
        rec: recorder,
        chunks,
        recStart: Date.now(),
        voiced: 0,
        quiet: 0,
        confirmed: false
      });
    } catch (error) {
      console.error("ASTRA LIVE: erro na gravação.", error);
      toast("Não foi possível iniciar a gravação do microfone.");
    }
  }

  function stopRec(session, send) {
    if (!session || S !== session) return;

    const recorder = session.rec;
    if (!recorder) return;

    session.rec = null;

    const chunks = session.chunks || [];
    const mime = session.mt || {
      type: "",
      ext: "webm"
    };

    const voiced = session.voiced || 0;

    if (send) setState("transcribing");

    recorder.onstop = () => {
      if (S !== session) return;

      if (send && voiced >= 8) {
        const blob = new Blob(chunks, {
          type: mime.type || recorder.mimeType || "audio/webm"
        });

        handleAudio(blob, mime.ext);
      } else if (send) {
        setState("listening");
      }
    };

    try {
      if (recorder.state !== "inactive") {
        recorder.stop();
      } else if (send) {
        setState("listening");
      }
    } catch (error) {
      console.warn(error);

      if (send && S === session) {
        setState("listening");
      }
    }
  }

  function interrupt() {
    if (!S) return;

    S.turn++;
    S.llm?.abort();
    S.stt?.abort();

    TTS.stop();
  }

  function tick() {
    const session = S;

    if (
      !session ||
      session.state === "idle" ||
      session.state === "transcribing"
    ) {
      return;
    }

    const volume = session.muted ? 0 : level(session);

    orb.style.setProperty(
      "--lvl",
      session.state === "listening"
        ? Math.min(1, volume * 8).toFixed(2)
        : "0"
    );

    if (session.muted) return;

    const speaking = session.state === "speaking";

    const threshold =
      Math.max(0.02, session.floor * 3) *
      (speaking ? 1.8 : 1);

    const loud = volume > threshold;

    if (
      !session.rec &&
      !loud &&
      session.state === "listening"
    ) {
      session.floor =
        session.floor * 0.97 + volume * 0.03;
    }

    if (!session.rec) {
      if (loud) startRec(session);
      return;
    }

    if (loud) {
      session.voiced++;
      session.quiet = 0;
    } else {
      session.quiet++;
    }

    if (!session.confirmed) {
      if (session.voiced >= (speaking ? 8 : 3)) {
        session.confirmed = true;

        interrupt();
        setState("listening");
      } else if (session.quiet >= 8) {
        stopRec(session, false);
      }
    } else if (
      session.quiet >= 22 ||
      Date.now() - session.recStart > 30000
    ) {
      stopRec(session, true);
    }
  }

  /* ÁUDIO PARA TEXTO */

  async function handleAudio(blob, ext) {
    const session = S;

    if (!session) return;

    const turn = ++session.turn;
    const controller = new AbortController();

    session.stt = controller;

    try {
      const response = await fetch(
        `${BASE}/api/stt?ext=${encodeURIComponent(ext)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/octet-stream"
          },
          body: blob,
          signal: controller.signal
        }
      );

      const data = await response.json().catch(() => ({}));

      if (S !== session || turn !== session.turn) return;

      if (!response.ok) {
        throw new Error(
          data.error || `Erro ${response.status}`
        );
      }

      const text = String(data.text || "").trim();

      if (!text) {
        setState("listening");
        return;
      }

      await converse(text, turn);
    } catch (error) {
      if (
        error.name === "AbortError" ||
        S !== session ||
        turn !== session.turn
      ) {
        return;
      }

      toast(
        error instanceof TypeError
          ? "Sem conexão com o servidor."
          : error.message
      );

      setState("listening");
    } finally {
      if (S === session && session.stt === controller) {
        session.stt = null;
      }
    }
  }

  /* RESPOSTA DA IA */

  async function converse(text, turn) {
    const session = S;

    if (!session) return;

    const chat = session.chat;
    const alive = () =>
      S === session && turn === session.turn;

    chat.messages.push({
      role: "user",
      content: text
    });

    if (chat.messages.length === 1) {
      chat.title = text.slice(0, 42);
    }

    const history = chat.messages.slice();

    const assistant = {
      role: "assistant",
      content: ""
    };

    chat.messages.push(assistant);

    app("save");
    setState("thinking");
    showText(text, "");

    const controller = new AbortController();
    session.llm = controller;

    let buffer = "";
    let streamBuffer = "";

    const speakReady = (force) => {
      for (;;) {
        const [sentence, rest] = takeSentence(buffer, force);

        buffer = rest;

        if (sentence === null) break;
        if (sentence) TTS.say(sentence);
      }
    };

    try {
      const currentSettings = settings();

      const response = await fetch(`${BASE}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        signal: controller.signal,
        body: JSON.stringify({
          messages: history,
          voice: true,
          settings: {
            personality: currentSettings.personality || "balanced",
            replyLanguage: currentSettings.replyLanguage || "auto",
            length: currentSettings.length || "medium",
            creativity: currentSettings.creativity || "0.7",
            instructions: currentSettings.instructions || "",
            model: currentSettings.model || "default"
          }
        })
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(
          data.error || `Erro ${response.status}`
        );
      }

      if (!response.body) {
        throw new Error("O servidor não enviou uma resposta.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      const processEvents = () => {
        let position;

        while (
          (position = streamBuffer.indexOf("\n\n")) >= 0
        ) {
          const event = streamBuffer.slice(0, position);
          streamBuffer = streamBuffer.slice(position + 2);

          const line = event
            .split("\n")
            .find((item) => item.startsWith("data:"));

          if (!line) continue;

          let data;

          try {
            data = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }

          if (
            data.type === "content_block_delta" &&
            data.delta?.text
          ) {
            const piece = data.delta.text;

            assistant.content += piece;
            buffer += piece;

            if (alive()) {
              speakReady(false);
              showText(text, assistant.content);
            }
          } else if (data.type === "error") {
            throw new Error(
              data.error?.message || "Erro da IA"
            );
          }
        }
      };

      for (;;) {
        const { done, value } = await reader.read();

        if (done) break;

        streamBuffer += decoder.decode(value, {
          stream: true
        });

        processEvents();
      }

      streamBuffer += decoder.decode();
      processEvents();

      if (alive()) {
        speakReady(true);
      }
    } catch (error) {
      if (
        error.name !== "AbortError" &&
        alive()
      ) {
        toast(
          error instanceof TypeError
            ? "Sem conexão com o servidor."
            : error.message
        );
      }
    } finally {
      if (session.llm === controller) {
        session.llm = null;
      }
    }

    if (!assistant.content) {
      const index = chat.messages.indexOf(assistant);

      if (index >= 0) {
        chat.messages.splice(index, 1);
      }
    }

    app("save");

    if (S === session) {
      app("renderChat", false);
    }

    if (alive()) {
      await afterSpeech(turn);
    }
  }

  async function afterSpeech(turn) {
    while (
      S &&
      turn === S.turn &&
      TTS.busy()
    ) {
      await sleep(100);
    }

    if (S && turn === S.turn) {
      setState("listening");
    }
  }

  /* INICIAR */

  async function start() {
    if (S || starting) return;

    console.log("ASTRA LIVE: iniciando...");

    root.hidden = false;
    statusEl.textContent = "Solicitando acesso ao microfone…";

    if (
      !navigator.mediaDevices?.getUserMedia ||
      !window.MediaRecorder
    ) {
      root.hidden = true;
      toast("Seu navegador não suporta o microfone necessário para a ASTRA LIVE.");
      return;
    }

    starting = true;

    if (window.busy && window.ctrl) {
      window.ctrl.abort();
    }

    let stream = null;
    let audioContext = null;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });

      const AudioContextClass =
        window.AudioContext ||
        window.webkitAudioContext;

      if (!AudioContextClass) {
        throw new Error("Áudio não suportado neste aparelho.");
      }

      audioContext = new AudioContextClass();

      await audioContext.resume();

      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;

      audioContext
        .createMediaStreamSource(stream)
        .connect(analyser);

      let chat = getCurrentChat();
      const created = !chat;

      if (!chat) {
        chat = app("newChat");
      }

      if (!chat) {
        throw new Error("Não foi possível criar uma conversa.");
      }

      S = {
        stream,
        ctx: audioContext,
        an: analyser,
        buf: new Float32Array(analyser.fftSize),
        chat,
        created,
        state: "idle",
        muted: false,
        turn: 0,
        floor: 0.01,
        rec: null,
        llm: null,
        stt: null,
        timer: null,
        lock: null
      };

      const session = S;

      textEl.textContent = "";

      muteBtn.setAttribute("aria-pressed", "false");

      if (muteLabel) {
        muteLabel.textContent = "Silenciar";
      }

      app("renderChat");

      try {
        session.lock =
          await navigator.wakeLock?.request("screen");
      } catch {}

      if (S !== session) return;

      pickVoice();

      if (
        synth &&
        !nativeTTS &&
        !synth.getVoices().length
      ) {
        toast("O aparelho ainda não disponibilizou uma voz para leitura.");
      }

      session.timer = setInterval(tick, FRAME);

      setState("speaking");
      TTS.say("Oi! Pode falar, estou ouvindo.");

      await afterSpeech(0);
    } catch (error) {
      console.error("ASTRA LIVE:", error);

      if (S) {
        end();
      } else {
        stream?.getTracks().forEach((track) => track.stop());

        try {
          await audioContext?.close();
        } catch {}

        root.hidden = true;
      }

      toast(
        error.name === "NotAllowedError"
          ? "Permita o uso do microfone nas configurações do navegador."
          : error.message || "Não foi possível iniciar a ASTRA LIVE."
      );
    } finally {
      starting = false;
    }
  }

  /* ENCERRAR */

  function end() {
    if (!S) {
      root.hidden = true;
      return;
    }

    const session = S;
    S = null;

    clearInterval(session.timer);

    session.llm?.abort();
    session.stt?.abort();

    TTS.stop();

    try {
      session.rec?.stop();
    } catch {}

    session.stream
      .getTracks()
      .forEach((track) => track.stop());

    Promise.resolve(
      session.ctx.close?.()
    ).catch(() => {});

    Promise.resolve(
      session.lock?.release?.()
    ).catch(() => {});

    root.hidden = true;
    orb.style.setProperty("--lvl", "0");

    if (
      session.created &&
      !session.chat.messages.length &&
      window.st
    ) {
      window.st.chats = window.st.chats.filter(
        (chat) => chat !== session.chat
      );

      window.st.current = null;
    }

    app("save");
    app("renderChat");
  }

  /* SILENCIAR */

  function toggleMute() {
    if (!S) return;

    S.muted = !S.muted;

    S.stream.getAudioTracks().forEach((track) => {
      track.enabled = !S.muted;
    });

    if (S.muted && S.rec) {
      stopRec(S, false);
    }

    muteBtn.setAttribute(
      "aria-pressed",
      String(S.muted)
    );

    if (muteLabel) {
      muteLabel.textContent = S.muted
        ? "Ativar mic"
        : "Silenciar";
    }

    setState(S.state);
  }

  /* BOTÕES */

  function openLive() {
    console.log("ASTRA LIVE: botão pressionado.");

    if (S || starting) return;

    root.hidden = false;
    start();
  }

  liveBtn?.addEventListener("click", openLive);
  liveMic?.addEventListener("click", openLive);

  endBtn?.addEventListener("click", end);
  endBottom?.addEventListener("click", end);

  muteBtn.addEventListener("click", toggleMute);

  orb.addEventListener("click", () => {
    if (
      S &&
      (S.state === "speaking" || S.state === "thinking")
    ) {
      interrupt();
      setState("listening");
    }
  });

  orb.addEventListener("keydown", (event) => {
    if (
      (event.key === "Enter" || event.key === " ") &&
      S &&
      (S.state === "speaking" || S.state === "thinking")
    ) {
      event.preventDefault();
      interrupt();
      setState("listening");
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && S) {
      end();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && S) {
      end();
      toast("Conversa encerrada: o app saiu da tela.");
    }
  });

  /* ACESSO EXTERNO */

  window.astraLive = {
    start,
    end,
    active: () => !!S,
    _t: {
      takeSentence,
      clean
    }
  };

  console.log("ASTRA LIVE: carregado e pronto.");
})();
