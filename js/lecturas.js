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
  let currentBookKeyHandler;
  let currentPdfDocument;

  function getUnarchiver() {
    if (typeof Unarchiver !== "undefined") return Unarchiver;
    return window.Unarchiver || null;
  }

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
        const loadedReader = getUnarchiver();
        if (loadedReader) return resolve(loadedReader);
        const script = document.createElement("script");
        script.src = "https://xenova.github.io/unarchiver.js/dist/unarchiver.min.js";
        script.onload = () => {
          const reader = getUnarchiver();
          reader ? resolve(reader) : reject(new Error("No cargó el lector de archivos comprimidos."));
        };
        script.onerror = () => reject(new Error("No se pudo descargar el lector de archivos comprimidos."));
        document.head.append(script);
      });
    }
    return unarchiverPromise.then(async reader => {
      await reader.load([format]);
      return reader;
    });
  }

  async function loadPdfJs() {
    if (!window.pdfReaderPromise) {
      window.pdfReaderPromise = import("https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.mjs").then(pdfjs => {
        pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.mjs";
        return pdfjs;
      });
    }
    return window.pdfReaderPromise;
  }

  async function renderBook(pages, label, preview, message, direction = "ltr") {
    if (!pages.length) throw new Error("El tomo no contiene páginas que se puedan mostrar.");
    preview.replaceChildren();
    status.textContent = `${label} — ${pages.length} páginas. Usá los botones o las flechas del teclado.`;
    if (currentArchiveUrl) URL.revokeObjectURL(currentArchiveUrl);
    if (currentTorrentFileUrl) URL.revokeObjectURL(currentTorrentFileUrl);
    currentArchiveUrl = "";
    currentTorrentFileUrl = "";
    if (currentBookKeyHandler) document.removeEventListener("keydown", currentBookKeyHandler);

    const book = document.createElement("section");
    book.className = `book-reader ${direction === "rtl" ? "book-reader-rtl" : ""}`;
    book.setAttribute("aria-label", `Visor de ${label}`);
    const stage = document.createElement("div");
    stage.className = "book-stage";
    const sheet = document.createElement("div");
    sheet.className = "book-sheet";
    const image = document.createElement("img");
    image.className = "book-page-image";
    image.alt = "";
    image.draggable = false;
    sheet.append(image);
    const previous = document.createElement("button");
    previous.type = "button";
    previous.className = "book-nav book-nav-previous";
    const next = document.createElement("button");
    next.type = "button";
    next.className = "book-nav book-nav-next";
    const controls = document.createElement("div");
    controls.className = "book-controls";
    const counter = document.createElement("span");
    counter.className = "book-counter";
    const back = document.createElement("button");
    back.type = "button";
    const forward = document.createElement("button");
    forward.type = "button";
    controls.append(back, counter, forward);
    stage.append(sheet, previous, next);
    book.append(stage, controls);
    preview.append(book);

    let index = 0;
    let lastIndex = 0;
    const stepBack = direction === "rtl" ? "→ Anterior" : "← Anterior";
    const stepForward = direction === "rtl" ? "Siguiente ←" : "Siguiente →";
    previous.textContent = "‹";
    next.textContent = "›";
    previous.setAttribute("aria-label", "Página anterior");
    next.setAttribute("aria-label", "Página siguiente");
    back.textContent = stepBack;
    forward.textContent = stepForward;

    async function goTo(nextIndex, animate = true) {
      lastIndex = index;
      index = Math.max(0, Math.min(nextIndex, pages.length - 1));
      message.textContent = `Preparando página ${index + 1} de ${pages.length}…`;
      const pageBlob = await pages[index].getBlob();
      const url = URL.createObjectURL(pageBlob);
      if (currentBookPageUrl) URL.revokeObjectURL(currentBookPageUrl);
      currentBookPageUrl = url;
      image.classList.remove("book-page-turn-forward", "book-page-turn-backward");
      if (animate) {
        void image.offsetWidth;
        image.classList.add(index > lastIndex ? "book-page-turn-forward" : "book-page-turn-backward");
      }
      image.src = url;
      image.alt = `${label}, página ${index + 1}`;
      counter.textContent = `${index + 1} / ${pages.length}`;
      previous.disabled = index === 0;
      next.disabled = index === pages.length - 1;
      back.disabled = index === 0;
      forward.disabled = index === pages.length - 1;
      message.textContent = pages[index].name || `${label} — página ${index + 1}`;
    }

    const previousPage = () => { if (index > 0) void goTo(index - 1); };
    const nextPage = () => { if (index < pages.length - 1) void goTo(index + 1); };
    previous.addEventListener("click", previousPage);
    back.addEventListener("click", previousPage);
    next.addEventListener("click", nextPage);
    forward.addEventListener("click", nextPage);
    currentBookKeyHandler = event => {
      if (event.key === "ArrowLeft") (direction === "rtl" ? nextPage : previousPage)();
      if (event.key === "ArrowRight") (direction === "rtl" ? previousPage : nextPage)();
    };
    document.addEventListener("keydown", currentBookKeyHandler);
    await goTo(0, false);
  }

  let currentBookPageUrl = "";

  async function showArchive(blob, fileName, preview, message) {
    const extension = fileName.toLowerCase().endsWith(".cbz") ? "zip" : "rar";
    message.textContent = `Abriendo ${fileName}…`;
    preview.replaceChildren();
    try {
      const reader = await loadUnarchiver(extension);
      if (currentArchive) {
        try { reader.close(currentArchive); } catch { /* ya estaba cerrado */ }
        currentArchive = null;
      }
      currentArchive = await reader.open(new File([blob], fileName));
      const pages = currentArchive.entries
        .filter(entry => entry.is_file && /\.(jpe?g|png|webp|gif)$/i.test(entry.name))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      if (!pages.length) throw new Error("El archivo no contiene páginas JPG, PNG, WEBP o GIF.");
      await renderBook(pages.map(entry => ({ name: entry.name, getBlob: () => entry.read() })), fileName, preview, message, "rtl");
      return true;
    } catch (error) {
      showArchiveError(error);
      return false;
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
    if (currentArchive) {
      try { getUnarchiver()?.close(currentArchive); } catch { /* se libera al cambiar de archivo */ }
      currentArchive = null;
    }
    if (currentPdfDocument) {
      currentPdfDocument.destroy?.();
      currentPdfDocument = null;
    }
    const name = file.name || "archivo";
    const extension = name.split(".").pop().toLowerCase();
    if (typeof file.blob !== "function") {
      message.textContent = "El lector del torrent no ofrece el contenido del archivo en este navegador.";
      return;
    }
    if (extension === "cbr" || extension === "cbz") {
      message.textContent = `Descargando ${name} para extraer sus páginas…`;
      try { return await showArchive(await file.blob(), name, preview, message); }
      catch (readError) { message.textContent = `No se pudo extraer “${name}”: ${readError.message || "error de lectura"}`; return false; }
    }
    if (!["pdf", "png", "jpg", "jpeg", "webp", "gif"].includes(extension)) {
      return false;
    }
    try {
      if (extension === "pdf") {
        message.textContent = `Preparando ${name}…`;
        const pdfjs = await loadPdfJs();
        const bytes = new Uint8Array(await file.blob().then(blob => blob.arrayBuffer()));
        currentPdfDocument?.destroy?.();
        currentPdfDocument = await pdfjs.getDocument({ data: bytes }).promise;
        const pages = Array.from({ length: currentPdfDocument.numPages }, (_, pageIndex) => ({
          name: `${name} — página ${pageIndex + 1}`,
          getBlob: async () => {
            const pdfPage = await currentPdfDocument.getPage(pageIndex + 1);
            const viewport = pdfPage.getViewport({ scale: 1.45 });
            const canvas = document.createElement("canvas");
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            await pdfPage.render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
            const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .92));
            canvas.width = 0;
            canvas.height = 0;
            if (!blob) throw new Error("No se pudo convertir una página del PDF.");
            return blob;
          }
        }));
        await renderBook(pages, name, preview, message, "rtl");
        return true;
      } else {
        const imageFiles = torrentFiles.filter(candidate => /\.(jpe?g|png|webp|gif)$/i.test(candidate.name))
          .sort((a, b) => (a.path || a.name).localeCompare(b.path || b.name, undefined, { numeric: true }));
        await renderBook(imageFiles.map(candidate => ({ name: candidate.path || candidate.name, getBlob: () => candidate.blob() })), name, preview, message, "rtl");
        return true;
      }
    } catch (error) {
      message.textContent = `No se pudo abrir “${name}”: ${error.message || "error de lectura"}`;
      return false;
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
        status.textContent = "Tomo conectado. Preparando el visor de páginas…";
        fileList.hidden = true;
        const supported = currentTorrent.files.filter(file => /\.(cbr|cbz|pdf)$/i.test(file.name));
        const images = currentTorrent.files.filter(file => /\.(jpe?g|png|webp|gif)$/i.test(file.name));
        supported.sort((a, b) => {
          const rank = file => /\.cbr$/i.test(file.name) ? 0 : /\.cbz$/i.test(file.name) ? 1 : 2;
          return rank(a) - rank(b);
        });
        const sources = [...supported, ...(images.length ? [images[0]] : [])];
        if (!sources.length) {
          message.textContent = "El tomo no contiene páginas en un formato que pueda mostrar.";
          return;
        }
        void (async () => {
          for (const source of sources) {
            const opened = await showTorrentFile(source, preview, message, currentTorrent.files);
            if (opened) return;
          }
        })();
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
