(() => {
  const catalog = document.querySelector("#lecturas-tree");
  const catalogStatus = document.querySelector("#catalogo-status");
  const frame = document.querySelector("#pdf-frame");
  const empty = document.querySelector("#pdf-empty");
  const status = document.querySelector("#pdf-status");
  const title = document.querySelector("#lecturas-titulo");
  let torrentClientPromise;
  let activeTorrentClient;
  let unarchiverPromise;
  let currentArchive;
  let currentArchiveUrl = "";
  let currentTorrentFileUrl = "";

  function ensureTorrentPanel(label) {
    frame.src = "about:blank";
    frame.hidden = true;
    empty.hidden = true;
    title.textContent = label;
    document.querySelector(".torrent-panel")?.remove();
    const panel = document.createElement("div");
    panel.className = "torrent-panel";
    panel.innerHTML = '<p class="torrent-message" role="status" aria-live="polite"></p><div class="torrent-files"></div><div class="torrent-preview"></div>';
    document.querySelector(".pdf-frame-wrap").append(panel);
    return panel;
  }

  function loadUnarchiver(format) {
    if (!unarchiverPromise) {
      unarchiverPromise = new Promise((resolve, reject) => {
        if (window.Unarchiver) return resolve(window.Unarchiver);
        const script = document.createElement("script");
        script.src = "https://xenova.github.io/unarchiver.js/dist/unarchiver.min.js";
        script.onload = () => window.Unarchiver ? resolve(window.Unarchiver) : reject(new Error("No cargó el lector de archivos comprimidos."));
        script.onerror = () => reject(new Error("No se pudo descargar el lector de archivos comprimidos."));
        document.head.append(script);
      });
    }
    return unarchiverPromise.then(async reader => {
      await reader.load([format]);
      return reader;
    });
  }

  async function showArchive(blob, fileName, preview, message) {
    const extension = fileName.toLowerCase().endsWith(".cbz") ? "zip" : "rar";
    message.textContent = `Abriendo ${fileName}…`;
    preview.replaceChildren();
    if (currentArchive && window.Unarchiver) {
      try { window.Unarchiver.close(currentArchive); } catch { /* el archivo ya se cerró */ }
    }
    if (currentArchiveUrl) URL.revokeObjectURL(currentArchiveUrl);
    currentArchiveUrl = "";
    try {
      const reader = await loadUnarchiver(extension);
      currentArchive = await reader.open(new File([blob], fileName));
      const pages = currentArchive.entries
        .filter(entry => entry.is_file && /\.(jpe?g|png|webp|gif)$/i.test(entry.name))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      if (!pages.length) throw new Error("El archivo no contiene páginas JPG, PNG, WEBP o GIF.");

      let pageIndex = 0;
      const image = document.createElement("img");
      image.alt = "Página del manga";
      const controls = document.createElement("div");
      controls.className = "torrent-gallery";
      const previous = document.createElement("button");
      previous.type = "button";
      previous.textContent = "← Anterior";
      const counter = document.createElement("span");
      counter.className = "archive-page-count";
      const next = document.createElement("button");
      next.type = "button";
      next.textContent = "Siguiente →";
      controls.append(previous, counter, next);
      preview.replaceChildren(image, controls);

      const renderPage = async index => {
        pageIndex = Math.max(0, Math.min(index, pages.length - 1));
        message.textContent = `Leyendo página ${pageIndex + 1} de ${pages.length}…`;
        const pageFile = await pages[pageIndex].read();
        if (currentArchiveUrl) URL.revokeObjectURL(currentArchiveUrl);
        currentArchiveUrl = URL.createObjectURL(pageFile);
        image.src = currentArchiveUrl;
        counter.textContent = `${pageIndex + 1} / ${pages.length}`;
        previous.disabled = pageIndex === 0;
        next.disabled = pageIndex === pages.length - 1;
        message.textContent = pages[pageIndex].name;
      };
      previous.addEventListener("click", () => renderPage(pageIndex - 1).catch(showArchiveError));
      next.addEventListener("click", () => renderPage(pageIndex + 1).catch(showArchiveError));
      await renderPage(0);
    } catch (error) {
      showArchiveError(error);
    }
  }

  function showArchiveError(error) {
    console.error("No se pudo abrir el archivo de lectura:", error);
    const message = document.querySelector(".torrent-message");
    if (message) message.textContent = `No se pudo abrir el archivo: ${error.message || "formato no compatible"}`;
  }

  async function openDriveArchive(value, label) {
    const panel = ensureTorrentPanel(label);
    const message = panel.querySelector(".torrent-message");
    const preview = panel.querySelector(".torrent-preview");
    const id = driveFileId(value);
    if (!id) {
      message.textContent = "El enlace del archivo no es válido.";
      return;
    }
    status.textContent = "Descargando el archivo para extraer sus páginas…";
    message.textContent = "Descargando archivo…";
    try {
      const response = await fetch(`https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`);
      if (!response.ok) throw new Error("Google Drive no permitió descargar el archivo.");
      await showArchive(await response.blob(), label, preview, message);
      status.textContent = "Archivo abierto.";
    } catch (error) {
      message.textContent = "Google Drive no permite que esta página lea el archivo directamente. Para abrir este CBR/CBZ, usá su copia del torrent o alojalo en un servidor que permita lectura desde la web.";
      status.textContent = "El servidor externo bloqueó la lectura del archivo.";
      console.warn("No se pudo leer el archivo externo desde el navegador:", error);
    }
  }

  function drivePreviewUrl(value) {
    let url;
    try { url = new URL(value.trim()); } catch { return ""; }
    if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "drive.google.com") return "";

    let fileId = url.searchParams.get("id") || "";
    if (!fileId) fileId = url.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]+)\/(?:view|preview)\/?$/)?.[1] || "";
    if (!/^[A-Za-z0-9_-]+$/.test(fileId)) return "";
    return `https://drive.google.com/file/d/${fileId}/preview`;
  }

  function driveFileId(value) {
    let url;
    try { url = new URL(value.trim()); } catch { return ""; }
    if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "drive.google.com") return "";
    const fileId = url.searchParams.get("id") || url.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]+)\/(?:view|preview)\/?$/)?.[1] || "";
    return /^[A-Za-z0-9_-]+$/.test(fileId) ? fileId : "";
  }

  function openDriveFile(value, label = "Documento PDF", kind = "pdf") {
    if (kind === "cbr" || kind === "cbz") {
      openDriveArchive(value, label);
      return true;
    }
    document.querySelector(".torrent-panel")?.remove();
    const previewUrl = drivePreviewUrl(value);
    if (!previewUrl) {
      status.textContent = "El archivo del catálogo no tiene una dirección HTTPS válida.";
      frame.src = "about:blank";
      frame.hidden = true;
      empty.hidden = false;
      return false;
    }
    frame.src = previewUrl;
    frame.title = label;
    frame.hidden = false;
    empty.hidden = true;
    title.textContent = label;
    status.textContent = kind === "cbr"
      ? "Este servidor no ofrece una vista previa para el CBR; hará falta el lector de archivos comprimidos."
      : "Si el visor no carga, revisá que el archivo permita el acceso público.";
    document.querySelectorAll(".tree-leaf[aria-pressed='true']").forEach(item => item.setAttribute("aria-pressed", "false"));
    return true;
  }

  function addTorrentTrackers(magnet) {
    const trackers = [
      "wss://tracker.openwebtorrent.com",
      "wss://tracker.webtorrent.dev"
    ];
    return trackers.reduce((result, tracker) => `${result}&tr=${encodeURIComponent(tracker)}`, magnet);
  }

  async function loadTorrentClient() {
    if (!torrentClientPromise) {
      torrentClientPromise = import("https://esm.sh/webtorrent@3.0.21/dist/webtorrent.min.js")
        .then(module => {
          const WebTorrent = module.default;
          if (!WebTorrent) throw new Error("No se pudo iniciar el lector de torrents.");
          activeTorrentClient ||= new WebTorrent();
          return activeTorrentClient;
        });
    }
    return torrentClientPromise;
  }

  async function showTorrentFile(file, preview, message, torrentFiles = []) {
    const name = file.name || "archivo";
    const extension = name.split(".").pop().toLowerCase();
    if (typeof file.blob !== "function") {
      message.textContent = "El lector del torrent no ofrece el contenido del archivo en este navegador.";
      return;
    }
    if (extension === "cbr" || extension === "cbz") {
      message.textContent = `Descargando ${name} para extraer sus páginas…`;
      try { await showArchive(await file.blob(), name, preview, message); }
      catch (readError) { message.textContent = `No se pudo extraer “${name}”: ${readError.message || "error de lectura"}`; }
      return;
    }
    if (!["pdf", "png", "jpg", "jpeg", "webp", "gif"].includes(extension)) {
      message.textContent = /^(cbz|cbr)$/.test(extension)
        ? `Encontré “${name}”, pero este formato comprimido todavía necesita su lector de páginas.`
        : `Encontré “${name}”, pero este tipo de archivo no se puede mostrar aquí todavía.`;
      preview.replaceChildren();
      return;
    }
    message.textContent = `Abriendo ${name}…`;
    try {
      if (currentTorrentFileUrl) URL.revokeObjectURL(currentTorrentFileUrl);
      const url = URL.createObjectURL(await file.blob());
      currentTorrentFileUrl = url;
      if (extension === "pdf") {
        const embedded = document.createElement("iframe");
        embedded.title = name;
        embedded.src = url;
        preview.replaceChildren(embedded);
      } else {
        const image = document.createElement("img");
        image.alt = name;
        image.src = url;
        const imageFiles = torrentFiles
          .filter(candidate => /\.(jpe?g|png|webp|gif)$/i.test(candidate.name))
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        const currentIndex = imageFiles.indexOf(file);
        const gallery = document.createElement("div");
        gallery.className = "torrent-gallery";
        const previous = document.createElement("button");
        previous.type = "button";
        previous.textContent = "← Anterior";
        previous.disabled = currentIndex <= 0;
        previous.addEventListener("click", () => { void showTorrentFile(imageFiles[currentIndex - 1], preview, message, torrentFiles); });
        const next = document.createElement("button");
        next.type = "button";
        next.textContent = "Siguiente →";
        next.disabled = currentIndex < 0 || currentIndex >= imageFiles.length - 1;
        next.addEventListener("click", () => { void showTorrentFile(imageFiles[currentIndex + 1], preview, message, torrentFiles); });
        gallery.append(previous, next);
        preview.replaceChildren(image, gallery);
      }
      message.textContent = name;
    } catch (error) {
      message.textContent = `No se pudo abrir “${name}”: ${error.message || "error de lectura"}`;
    }
  }

  async function openTorrent(magnet, label) {
    const panel = ensureTorrentPanel(label);
    const message = panel.querySelector(".torrent-message");
    const fileList = panel.querySelector(".torrent-files");
    const preview = panel.querySelector(".torrent-preview");
    status.textContent = "Buscando equipos compatibles que estén compartiendo este torrent…";
    try {
      const client = await loadTorrentClient();
      let ready = false;
      const timeout = window.setTimeout(() => {
        if (!ready && panel.isConnected) {
          message.textContent = "No llegó respuesta de ningún rastreador compatible. El torrent puede estar compartiéndose en qBittorrent, pero esta página necesita que ese cliente acepte conexiones WebTorrent/WebRTC.";
          status.textContent = "No se encontró todavía un equipo compatible con el navegador.";
        }
      }, 30000);
      const torrent = client.add(addTorrentTrackers(magnet), currentTorrent => {
        ready = true;
        window.clearTimeout(timeout);
        if (!panel.isConnected) return;
        message.textContent = `Torrent encontrado: ${currentTorrent.name}. Buscando archivos…`;
        if (!currentTorrent.files.length) {
          message.textContent = "Se conectó, pero el torrent todavía no entregó la lista de archivos.";
          return;
        }
        status.textContent = "Torrent conectado. Elegí PDF o una imagen JPG para abrirla.";
        fileList.replaceChildren(...currentTorrent.files.map(file => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "torrent-file";
          button.textContent = file.name;
          button.addEventListener("click", () => showTorrentFile(file, preview, message, currentTorrent.files));
          return button;
        }));
        message.textContent = `${currentTorrent.files.length} archivo(s) encontrados. Elegí uno para abrirlo.`;
      });
      torrent.on("wire", () => {
        if (!ready && panel.isConnected) message.textContent = "Encontré un equipo compartiendo; recibiendo la lista de archivos…";
      });
      torrent.on("error", error => {
        window.clearTimeout(timeout);
        if (panel.isConnected) {
          message.textContent = `Falló la lectura del torrent: ${error.message || "error de conexión"}`;
          status.textContent = "No se pudo leer el torrent.";
        }
      });
    } catch (error) {
      console.error("No se pudo iniciar la lectura del torrent:", error);
      message.textContent = "No se pudo iniciar la conexión del torrent. Revisá tu conexión o probá más tarde.";
    }
  }

  function createMenu(titleText, children, className = "") {
    const item = document.createElement("li");
    item.className = `menu-item ${className}`.trim();
    const button = document.createElement("button");
    button.type = "button";
    button.className = "menu-header";
    button.setAttribute("aria-expanded", "false");
    const icon = document.createElement("span");
    icon.className = "toggle-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "+";
    button.append(icon, document.createTextNode(titleText));
    const submenu = document.createElement("ul");
    submenu.className = "submenu";
    button.addEventListener("click", () => {
      const open = !item.classList.contains("active");
      [...item.parentElement.children].forEach(sibling => {
        if (sibling !== item && sibling.classList.contains("menu-item")) closeMenu(sibling);
      });
      item.classList.toggle("active", open);
      button.setAttribute("aria-expanded", String(open));
      icon.textContent = open ? "−" : "+";
    });
    children.forEach(child => submenu.append(child));
    item.append(button, submenu);
    return item;
  }

  function closeMenu(item) {
    item.classList.remove("active");
    const button = item.querySelector(":scope > .menu-header");
    if (button) {
      button.setAttribute("aria-expanded", "false");
      const icon = button.querySelector(".toggle-icon");
      if (icon) icon.textContent = "+";
    }
    item.querySelectorAll(".menu-item").forEach(descendant => closeMenu(descendant));
  }

  function createFileButton(file) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tree-leaf";
    button.textContent = file.titulo || "PDF sin título";
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      const kind = (file.tipo || "pdf").toLowerCase();
      if (kind === "torrent") {
        openTorrent(file.magnet || "", file.titulo || "Torrent");
        document.querySelectorAll(".tree-leaf[aria-pressed='true']").forEach(item => item.setAttribute("aria-pressed", "false"));
        button.setAttribute("aria-pressed", "true");
        return;
      }
      if (openDriveFile(file.url || "", file.titulo || "Archivo de lectura", kind)) {
        button.setAttribute("aria-pressed", "true");
      }
    });
    item.append(button);
    return item;
  }

  function createFormat(format) {
    const files = Array.isArray(format.archivos) ? format.archivos : [];
    const children = files.map(createFileButton);
    if (!children.length) {
      const emptyItem = document.createElement("li");
      emptyItem.className = "estado";
      emptyItem.textContent = "Todavía no hay archivos cargados.";
      children.push(emptyItem);
    }
    return createMenu(format.titulo || "Formato", children, "format-menu");
  }

  async function loadCatalog() {
    try {
      const response = await fetch("data/lecturas.json", { cache: "no-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      const franchises = Array.isArray(data.franquicias) ? data.franquicias : [];
      catalog.replaceChildren(...franchises.map(franchise =>
        createMenu(franchise.titulo || "Franquicia", (Array.isArray(franchise.formatos) ? franchise.formatos : []).map(createFormat))
      ));
      catalogStatus.textContent = franchises.length ? "Elegí una franquicia y un formato." : "Todavía no hay franquicias.";
    } catch (error) {
      console.error("No se pudo cargar el catálogo de lecturas:", error);
      catalogStatus.textContent = "No se pudo cargar el catálogo de lecturas.";
    }
  }

  document.querySelectorAll(".custom-cursor").forEach(cursor => {
    document.addEventListener("mousemove", event => {
      cursor.style.left = `${event.clientX}px`;
      cursor.style.top = `${event.clientY}px`;
    });
    document.addEventListener("mouseover", event => {
      if (event.target.closest("a, button")) cursor.classList.add("hover");
    });
    document.addEventListener("mouseout", event => {
      const interactive = event.target.closest("a, button");
      if (interactive && !interactive.contains(event.relatedTarget)) cursor.classList.remove("hover");
    });
  });

  loadCatalog();
})();
