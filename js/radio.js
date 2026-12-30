(() => {
  const catalogFiles = [
    { id: "cowboy-bebop", file: "data/radio/cowboy-bebop.json" },
    { id: "ghost-in-the-shell", file: "data/radio/ghost-in-the-shell.json" },
    { id: "half-life", file: "data/radio/half-life.json" },
    { id: "james-bond", file: "data/radio/james-bond.json" },
    { id: "macross", file: "data/radio/macross.json" },
    { id: "robotech", file: "data/radio/robotech.json" },
    { id: "stalker", file: "data/radio/stalker.json" },
    { id: "vision-of-escaflowne", file: "data/radio/vision-of-escaflowne.json" }
  ];

  window.setupMegaroadRadio = async (root = document) => {
    const radio = root.matches?.("#megaroad-radio") ? root : root.querySelector?.("#megaroad-radio");
    if (!radio || radio.dataset.initialized === "true") return;
    radio.dataset.initialized = "true";

    const playlistSelect = radio.querySelector("#playlist-select");
    const trackTitle = radio.querySelector("#track-title");
    const progressBar = radio.querySelector("#progress-bar");
    const progress = radio.querySelector("#progress-container");
    const time = radio.querySelector("#time-display");
    const playButton = radio.querySelector("#playBtn");
    const randomButton = radio.querySelector("#randomBtn");
    const repeatButton = radio.querySelector("#repeatBtn");
    const setOption = (select, value, label) => select.replaceChildren(new Option(label, value));
    const playlistIdFromLink = (value) => {
      try {
        const url = new URL(value);
        if (url.protocol !== "https:" || !["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname.toLowerCase()) || url.pathname !== "/playlist") return "";
        return url.searchParams.get("list") || "";
      } catch { return ""; }
    };

    let player = null;
    let apiReady = false;
    let ready = false;
    let currentPlaylist = "";
    let timer = null;
    let shuffleEnabled = false;
    let loopEnabled = false;

    const formatTime = value => `${Math.floor((value || 0) / 60)}:${String(Math.floor((value || 0) % 60)).padStart(2, "0")}`;
    const resetProgress = () => {
      progressBar.style.width = "0%";
      time.textContent = "0:00 / 0:00";
      playButton?.classList.remove("is-playing");
    };
    const update = () => {
      if (!ready || !player) return;
      const duration = player.getDuration() || 0;
      const current = player.getCurrentTime() || 0;
      progressBar.style.width = `${duration ? current / duration * 100 : 0}%`;
      time.textContent = `${formatTime(current)} / ${formatTime(duration)}`;
    };
    const updateModeButton = (button, enabled, mode, activeLabel, inactiveLabel) => {
      if (!button) return;
      button.setAttribute("aria-pressed", String(enabled));
      button.setAttribute("aria-label", `${enabled ? "Desactivar" : "Activar"} ${activeLabel.toLowerCase()}`);
      button.title = `${activeLabel} ${enabled ? "activado" : "apagado"}`;
      button.dataset.mode = mode;
    };

    const createPlayer = () => {
      if (!apiReady || !currentPlaylist) return;
      ready = false;
      if (player) {
        const previousPlayer = player;
        player = null;
        previousPlayer.destroy();
      }

      const video = radio.querySelector(".radio-video");
      video.replaceChildren();
      const target = document.createElement("div");
      target.id = "youtube-player";
      video.appendChild(target);

      const instance = new YT.Player(target, {
        width: "100%", height: "100%",
        playerVars: { listType: "playlist", list: currentPlaylist, autoplay: 0, controls: 1, rel: 0 },
        events: {
          onReady: () => {
            if (player !== instance) return;
            ready = true;
            player.setLoop?.(loopEnabled);
            player.setShuffle?.(shuffleEnabled);
            trackTitle.textContent = player.getVideoData?.().title || "Lista preparada";
            if (!timer) timer = setInterval(update, 1000);
            update();
          },
          onStateChange: event => {
            if (player !== instance) return;
            if (event.data === YT.PlayerState.PLAYING) {
              trackTitle.textContent = player.getVideoData().title || "Reproduciendo";
              playButton?.classList.add("is-playing");
            } else if (event.data === YT.PlayerState.PAUSED || event.data === YT.PlayerState.ENDED || event.data === YT.PlayerState.CUED) {
              playButton?.classList.remove("is-playing");
              const currentTitle = player.getVideoData?.().title;
              if (currentTitle) trackTitle.textContent = currentTitle;
            }
            update();
          },
          onError: () => {
            if (player === instance) {
              trackTitle.textContent = "No se pudo cargar esta lista. Elige otra.";
              playButton?.classList.remove("is-playing");
            }
          }
        }
      });
      player = instance;
    };

    const loadPlaylist = playlistId => {
      currentPlaylist = playlistId || "";
      ready = false;
      resetProgress();
      if (!currentPlaylist) {
        if (player) {
          const previousPlayer = player;
          player = null;
          previousPlayer.destroy();
        }
        radio.querySelector(".radio-video").replaceChildren();
        trackTitle.textContent = "No hay listas disponibles.";
        return;
      }
      trackTitle.textContent = "Cargando lista…";
      createPlayer();
    };

    let catalogs;
    try {
      catalogs = await Promise.all(catalogFiles.map(async ({ id, file }) => {
        const response = await fetch(file);
        if (!response.ok) throw new Error(`${file} (${response.status})`);
        const data = await response.json();
        return { id, title: data.franquicia || id, playlists: Array.isArray(data.playlists) ? data.playlists : [] };
      }));
    } catch (error) {
      console.error("No se pudieron cargar las playlists de Megaroad Radio:", error);
      setOption(playlistSelect, "", "Catálogo no disponible");
      playlistSelect.disabled = true;
      trackTitle.textContent = "No se pudo cargar el catálogo de música.";
      return;
    }

    const playlists = catalogs.flatMap(catalog => catalog.playlists
      .map(item => ({
        title: item.titulo,
        displayTitle: `${catalog.title} · ${item.titulo}`,
        id: playlistIdFromLink(item.link)
      }))
      .filter(item => item.title && item.id));
    playlistSelect.replaceChildren();
    if (!playlists.length) {
      setOption(playlistSelect, "", "Todavía no hay listas disponibles");
      playlistSelect.disabled = true;
      trackTitle.textContent = "Todavía no hay listas disponibles.";
      return;
    }
    playlists.forEach(item => playlistSelect.add(new Option(item.displayTitle, item.id)));
    playlistSelect.disabled = false;
    playlistSelect.value = playlists[0].id;
    loadPlaylist(playlistSelect.value);
    playlistSelect.addEventListener("change", () => loadPlaylist(playlistSelect.value));

    window.onYouTubeIframeAPIReady = () => {
      apiReady = true;
      createPlayer();
    };
    if (!window.YT?.Player) {
      const api = document.createElement("script");
      api.src = "https://www.youtube.com/iframe_api";
      document.head.append(api);
    } else {
      apiReady = true;
      createPlayer();
    }

    [["playBtn", "playVideo"], ["pauseBtn", "pauseVideo"], ["stopBtn", "stopVideo"], ["nextBtn", "nextVideo"], ["prevBtn", "previousVideo"]].forEach(([id, method]) => {
      radio.querySelector(`#${id}`)?.addEventListener("click", () => {
        if (!ready || !player) return;
        player[method]();
        if (method === "stopVideo") playButton?.classList.remove("is-playing");
      });
    });
    randomButton?.addEventListener("click", () => {
      shuffleEnabled = !shuffleEnabled;
      updateModeButton(randomButton, shuffleEnabled, "shuffle", "Aleatorio", "Aleatorio");
      if (ready && player) player.setShuffle?.(shuffleEnabled);
    });
    repeatButton?.addEventListener("click", () => {
      loopEnabled = !loopEnabled;
      updateModeButton(repeatButton, loopEnabled, "repeat", "Repetición de lista", "Repetición de lista");
      if (ready && player) player.setLoop?.(loopEnabled);
    });
    progress.addEventListener("click", event => {
      if (!ready || !player) return;
      const duration = player.getDuration() || 0;
      const bounds = progress.getBoundingClientRect();
      if (duration && bounds.width) player.seekTo(duration * Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)), true);
      update();
    });
    window.addEventListener("pagehide", () => {
      if (timer) clearInterval(timer);
      if (player) player.destroy();
    }, { once: true });
  };

  if (document.querySelector("#megaroad-radio")) window.setupMegaroadRadio(document);
  else window.addEventListener("site-shell:loaded", () => window.setupMegaroadRadio(document), { once: true });
})();
