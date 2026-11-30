  }

  const liveButton = $l("#liveBtn");

  if (liveButton) {
    liveButton.addEventListener("click", async () => {
      try {
        toast("Iniciando ASTRA LIVE...");
        $l(".app")?.classList.remove("open");
        await start();
      } catch (error) {
        console.error("Erro ASTRA LIVE:", error);
        toast("Erro ao iniciar: " + error.message);
      }
    });
  }

  $l("#liveMic")?.addEventListener("click", () => {
    start().catch(error => toast("Erro: " + error.message));
  });

  $l("#lvEnd")?.addEventListener("click", end);
  muteBtn?.addEventListener("click", toggleMute);

  orb?.addEventListener("click", () => {
    if (S && (S.state === "speaking" || S.state === "thinking")) {
      interrupt();
      setState("listening");
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") end();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && S) {
      end();
      toast("Conversa encerrada: o app saiu da tela.");
    }
  });

  window.astraLive = {
    start,
    end,
    active: () => !!S,
    _t: { takeSentence, clean }
  };
})();

   const liveButton = $l("#liveBtn");

if (liveButton) {
  liveButton.addEventListener("click", async () => {
    try {
      toast("Iniciando ASTRA LIVE...");
      $l(".app")?.classList.remove("open");
      await start();
    } catch (error) {
      console.error("Erro ASTRA LIVE:", error);
      toast("Erro ao iniciar: " + error.message);
    }
  });
}

$l("#liveMic")?.addEventListener("click", () => {
  start().catch(error => toast("Erro: " + error.message));
});
