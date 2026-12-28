(() => {
  const catalog = document.querySelector("#lecturas-tree");
  const catalogStatus = document.querySelector("#catalogo-status");
  const frame = document.querySelector("#pdf-frame");
  const empty = document.querySelector("#pdf-empty");
  const status = document.querySelector("#pdf-status");
  const title = document.querySelector("#lecturas-titulo");
  const debugLog = document.querySelector("#debug-log");
  let torrentClientPromise;
  let activeTorrentClient;
  let unarchiverPromise;
  let jsZipPromise;
  let currentArchive;
  let currentArchiveUrl = "";
  let currentTorrentFileUrl = "";
  let currentBookKeyHandler;
  let currentPdfDocument;
  let currentBookPageUrls = [];

  function logEvent(message, level = "INFO") {
    const stamp = new Date().toLocaleTimeString();
    const line = `[${stamp}] [${level}] ${message}`;
    console[level === "ERROR" ? "error" : level === "WARN" ? "warn" : "info"](line);
    if (!debugLog) return;
    if (debugLog.textContent === "Iniciando la Biblioteca Online…") debugLog.textContent = "";
    debugLog.textContent += `${line}\n`;
    debugLog.scrollTop = debugLog.scrollHeight;
  }

  document.querySelector("#clear-debug")?.addEventListener("click", () => {
    if (debugLog) debugLog.textContent = "Registro limpiado. Los nuevos eventos aparecerán acá.\n";
  });
  document.querySelector("#toggle-reader-size")?.addEventListener("click", event => {
    const button = event.currentTarget;
    const layout = document.querySelector(".lecturas-layout");
    const expanded = !layout.classList.contains("is-reader-expanded");
    layout.classList.toggle("is-reader-expanded", expanded);
    button.setAttribute("aria-pressed", String(expanded));
    button.textContent = expanded ? "Volver al tamaño normal" : "Ampliar visor";
    logEvent(`Visor ${expanded ? "agrandado dentro de la página" : "vuelto al tamaño normal"}.`);
  });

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
      logEvent("Cargando el extractor de archivos ZIP/RAR para este navegador.");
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

  function loadJsZip() {
    if (!jsZipPromise) {
      logEvent("Buscando JSZip local para leer el CBZ; el lector RAR queda independiente.");
      const JSZip = window.JSZip;
      if (!JSZip?.loadAsync) {
        const error = new Error("No se encontró js/vendor/jszip-3.10.1.min.js.");
        logEvent(error.message, "ERROR");
        return Promise.reject(error);
      }
      logEvent("JSZip local quedó listo para extraer páginas del CBZ.");
      jsZipPromise = Promise.resolve(JSZip);
    }
    return jsZipPromise;
  }

  async function loadPdfJs() {
    if (!window.pdfReaderPromise) {
      logEvent("Cargando PDF.js para convertir páginas del PDF al visor de libro.");
      window.pdfReaderPromise = import("https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.mjs").then(pdfjs => {
        pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.mjs";
        logEvent("PDF.js quedó listo.");
        return pdfjs;
      }).catch(error => {
        logEvent(`No se pudo cargar PDF.js: ${error.message || error}`, "ERROR");
        throw error;
      });
    }
    return window.pdfReaderPromise;
  }

  async function renderBook(pages, label, preview, message, direction = "ltr") {
    if (!pages.length) throw new Error("El tomo no contiene páginas que se puedan mostrar.");
    preview.replaceChildren();
    const spreadCount = Math.ceil(pages.length / 2);
    status.textContent = `${label} — ${pages.length} páginas.`;
    currentBookPageUrls.forEach(url => URL.revokeObjectURL(url));
    currentBookPageUrls = [];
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
    const leftPage = document.createElement("div");
    const rightPage = document.createElement("div");
    leftPage.className = rightPage.className = "book-page";
    const leftImage = document.createElement("img");
    const rightImage = document.createElement("img");
    for (const image of [leftImage, rightImage]) {
      image.className = "book-page-image";
      image.alt = "";
      image.draggable = false;
    }
    leftPage.append(leftImage);
    rightPage.append(rightImage);
    sheet.append(leftPage, rightPage);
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

    let spreadIndex = 0;
    let lastSpreadIndex = 0;
    let isTurning = false;
    previous.textContent = "‹";
    next.textContent = "›";
    previous.setAttribute("aria-label", "Anterior");
    next.setAttribute("aria-label", "Siguiente");
    back.textContent = "← Anterior";
    forward.textContent = "Siguiente →";

    async function setImage(image, pageIndex) {
      if (pageIndex >= pages.length) {
        image.removeAttribute("src");
        image.hidden = true;
        return;
      }
      image.hidden = false;
      const pageBlob = await pages[pageIndex].getBlob();
      const url = URL.createObjectURL(pageBlob);
      currentBookPageUrls.push(url);
      image.src = url;
      image.alt = `${label}, página ${pageIndex + 1}`;
    }

    async function goTo(nextIndex, animate = true) {
      if (isTurning) return;
      lastSpreadIndex = spreadIndex;
      spreadIndex = Math.max(0, Math.min(nextIndex, spreadCount - 1));
      const first = spreadIndex * 2;
      const second = first + 1;
      const leftIndex = direction === "rtl" ? second : first;
      const rightIndex = direction === "rtl" ? first : second;
      const visibleIndices = [first, second].filter(pageIndex => pageIndex < pages.length);
      message.textContent = `Preparando páginas ${visibleIndices.map(pageIndex => pageIndex + 1).join(" y ")}…`;
      const oldPageUrls = currentBookPageUrls;
      currentBookPageUrls = [];
      let overlay;
      let overlayDirection = "";
      if (animate && spreadIndex !== lastSpreadIndex) {
        const turningForward = spreadIndex > lastSpreadIndex;
        const sourceImage = turningForward ? rightImage : leftImage;
        if (sourceImage.src) {
          overlay = document.createElement("div");
          overlay.className = "book-turn-leaf";
          overlayDirection = turningForward ? "book-turn-forward" : "book-turn-backward";
          const snapshot = document.createElement("img");
          snapshot.src = sourceImage.src;
          snapshot.alt = "";
          overlay.append(snapshot);
          sheet.append(overlay);
          isTurning = true;
        }
      }
      try {
        await Promise.all([setImage(leftImage, leftIndex), setImage(rightImage, rightIndex)]);
      } catch (error) {
        overlay?.remove();
        oldPageUrls.forEach(url => URL.revokeObjectURL(url));
        isTurning = false;
        message.textContent = "No se pudo cargar esta apertura.";
        logEvent(`No se pudo renderizar esta apertura: ${error.message || error}`, "ERROR");
        return;
      }
      counter.textContent = visibleIndices.length === 1
        ? `${visibleIndices[0] + 1} / ${pages.length}`
        : `${visibleIndices[0] + 1}–${visibleIndices[1] + 1} / ${pages.length}`;
      previous.disabled = spreadIndex === 0;
      next.disabled = spreadIndex === spreadCount - 1;
      back.disabled = spreadIndex === 0;
      forward.disabled = spreadIndex === spreadCount - 1;
      message.textContent = `${label} — ${counter.textContent}`;
      logEvent(`Visor: páginas ${visibleIndices.map(pageIndex => pageIndex + 1).join(" y ")} de ${pages.length}.`);
      if (overlay) {
        let turnFinished = false;
        const finishTurn = () => {
          if (turnFinished) return;
          turnFinished = true;
          overlay.remove();
          oldPageUrls.forEach(url => URL.revokeObjectURL(url));
          isTurning = false;
        };
        overlay.addEventListener("animationend", finishTurn, { once: true });
        overlay.classList.add(overlayDirection);
        window.setTimeout(finishTurn, 700);
      } else {
        oldPageUrls.forEach(url => URL.revokeObjectURL(url));
      }
    }

    const previousPage = () => { if (spreadIndex > 0) void goTo(spreadIndex - 1); };
    const nextPage = () => { if (spreadIndex < spreadCount - 1) void goTo(spreadIndex + 1); };
    previous.addEventListener("click", previousPage);
    back.addEventListener("click", previousPage);
    next.addEventListener("click", nextPage);
    forward.addEventListener("click", nextPage);
    leftPage.addEventListener("click", () => direction === "rtl" ? nextPage() : previousPage());
    rightPage.addEventListener("click", () => direction === "rtl" ? previousPage() : nextPage());
    currentBookKeyHandler = event => {
      if (event.key === "ArrowLeft") previousPage();
      if (event.key === "ArrowRight") nextPage();
    };
    document.addEventListener("keydown", currentBookKeyHandler);
    logEvent(`Visor preparado: ${label}; ${pages.length} páginas en ${spreadCount} aperturas dobles; dirección ${direction === "rtl" ? "manga (derecha a izquierda)" : "izquierda a derecha"}.`);
    await goTo(0, false);
  }

  async function showArchive(blob, fileName, preview, message) {
    const extension = fileName.toLowerCase().endsWith(".cbz") ? "zip" : "rar";
    message.textContent = `Abriendo ${fileName}…`;
    preview.replaceChildren();
    try {
      if (extension === "zip") {
        logEvent(`Abriendo CBZ “${fileName}” con JSZip (${(blob.size / 1048576).toFixed(1)} MiB).`);
        const JSZip = await loadJsZip();
        const archive = await JSZip.loadAsync(blob);
        const pages = Object.values(archive.files)
          .filter(entry => !entry.dir && !/(^|\/)(?:__MACOSX|\.DS_Store)(?:\/|$)/i.test(entry.name) && !/(^|\/)\._/i.test(entry.name) && /\.(jpe?g|png|webp|gif)$/i.test(entry.name))
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        if (!pages.length) throw new Error("El CBZ no contiene páginas JPG, PNG, WEBP o GIF.");
        logEvent(`CBZ leído con JSZip: ${pages.length} páginas. Primera: ${pages[0].name}; última: ${pages[pages.length - 1].name}.`);
        const pageItems = pages.map(entry => ({
          name: entry.name,
          getBlob: async () => {
            const bytes = await entry.async("uint8array");
            const extension = entry.name.split(".").pop().toLowerCase();
            const mime = extension === "jpg" || extension === "jpeg" ? "image/jpeg" : `image/${extension}`;
            return new Blob([bytes], { type: mime });
          }
        }));
        await renderBook(pageItems, fileName, preview, message, "rtl");
        return true;
      }
      const reader = await loadUnarchiver(extension);
      logEvent(`Extractor listo; abriendo ${extension.toUpperCase()} “${fileName}” (${(blob.size / 1048576).toFixed(1)} MiB).`);
      if (currentArchive) {
        try { reader.close(currentArchive); } catch { /* ya estaba cerrado */ }
        currentArchive = null;
      }
      currentArchive = await reader.open(new File([blob], fileName));
      const pages = currentArchive.entries
        .filter(entry => entry.is_file && /\.(jpe?g|png|webp|gif)$/i.test(entry.name))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      if (!pages.length) throw new Error("El archivo no contiene páginas JPG, PNG, WEBP o GIF.");
      logEvent(`Archivo comprimido leído: CBR/RAR “${fileName}”; ${pages.length} páginas de imagen. Primera: ${pages[0].name}; última: ${pages[pages.length - 1].name}.`);
      await renderBook(pages.map(entry => ({ name: entry.name, getBlob: () => entry.read() })), fileName, preview, message, "rtl");
      return true;
    } catch (error) {
      showArchiveError(error);
      return false;
    }
  }

  function showArchiveError(error) {
    console.error("No se pudo abrir el archivo de lectura:", error);
    logEvent(`Falló la extracción del archivo comprimido: ${error.message || error}`, "ERROR");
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
    status.textContent = "Preparando el tomo…";
    message.textContent = "Descargando archivo…";
    try {
      logEvent(`Intentando leer “${label}” (ID externo ${id}) como archivo comprimido.`);
      const response = await fetch(`https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`);
      if (!response.ok) throw new Error("Google Drive no permitió descargar el archivo.");
      const opened = await showArchive(await response.blob(), label, preview, message);
      if (!opened) throw new Error("El archivo se descargó, pero no se pudieron extraer sus páginas.");
      status.textContent = "Archivo abierto.";
    } catch (error) {
      message.textContent = "No se pudo abrir este ejemplar en este momento.";
      status.textContent = "No se pudo abrir este ejemplar en este momento.";
      console.warn("No se pudo leer el archivo externo desde el navegador:", error);
      logEvent(`El servidor externo rechazó la lectura del archivo (CORS/permisos): ${error.message || error}`, "ERROR");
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
    if (kind === "pdf") logEvent(`PDF externo “${label}” abierto en el visor integrado; el archivo no está disponible para convertirlo al visor doble.`);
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
      logEvent("Cargando WebTorrent para navegador; requiere rastreadores WebSocket y pares compatibles.");
      torrentClientPromise = import("https://esm.sh/webtorrent@3.0.21/dist/webtorrent.min.js")
        .then(module => {
          const WebTorrent = module.default;
          if (!WebTorrent) throw new Error("No se pudo iniciar el lector de torrents.");
          activeTorrentClient ||= new WebTorrent();
          logEvent("WebTorrent quedó listo.");
          return activeTorrentClient;
        }).catch(error => {
          logEvent(`No se pudo cargar WebTorrent: ${error.message || error}`, "ERROR");
          throw error;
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
      try {
        logEvent(`Seleccionado desde torrent: ${name} (${extension.toUpperCase()}), ${(file.length / 1048576).toFixed(1)} MiB.`);
        return await showArchive(await file.blob(), name, preview, message);
      }
      catch (readError) { message.textContent = `No se pudo extraer “${name}”: ${readError.message || "error de lectura"}`; return false; }
    }
    if (!["pdf", "png", "jpg", "jpeg", "webp", "gif"].includes(extension)) {
      return false;
    }
    try {
      if (extension === "pdf") {
        logEvent(`Seleccionado desde torrent: ${name} (PDF), ${(file.length / 1048576).toFixed(1)} MiB.`);
        message.textContent = `Preparando ${name}…`;
        const pdfjs = await loadPdfJs();
        const bytes = new Uint8Array(await file.blob().then(blob => blob.arrayBuffer()));
        currentPdfDocument?.destroy?.();
        currentPdfDocument = await pdfjs.getDocument({ data: bytes }).promise;
        logEvent(`PDF abierto: ${currentPdfDocument.numPages} páginas.`);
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
        logEvent(`Usando carpeta de imágenes: ${imageFiles.length} páginas; rango ${imageFiles[0]?.name || "vacío"} a ${imageFiles.at(-1)?.name || "vacío"}.`);
        await renderBook(imageFiles.map(candidate => ({ name: candidate.path || candidate.name, getBlob: () => candidate.blob() })), name, preview, message, "rtl");
        return true;
      }
    } catch (error) {
      message.textContent = `No se pudo abrir “${name}”: ${error.message || "error de lectura"}`;
      logEvent(`No se pudo preparar “${name}”: ${error.message || error}`, "ERROR");
      return false;
    }
  }

  async function openTorrent(magnet, label, preferredFile = "") {
    const panel = ensureTorrentPanel(label);
    const message = panel.querySelector(".torrent-message");
    const fileList = panel.querySelector(".torrent-files");
    const preview = panel.querySelector(".torrent-preview");
    status.textContent = "Preparando el tomo…";
    logEvent(`Solicitando torrent para “${label}”. Los trackers WebSocket del catálogo/código anuncian la búsqueda.`);
    try {
      const client = await loadTorrentClient();
      let ready = false;
      const timeout = window.setTimeout(() => {
        if (!ready && panel.isConnected) {
          message.textContent = "No llegó respuesta de ningún rastreador compatible. El torrent puede estar compartiéndose en qBittorrent, pero esta página necesita que ese cliente acepte conexiones WebTorrent/WebRTC.";
          status.textContent = "El tomo no está disponible ahora. Probá de nuevo más tarde.";
          logEvent("Tiempo de espera agotado: no llegaron metadatos desde ningún par compatible con WebTorrent/WebRTC.", "WARN");
        }
      }, 30000);
      const torrent = client.add(addTorrentTrackers(magnet), currentTorrent => {
        ready = true;
        window.clearTimeout(timeout);
        if (!panel.isConnected) return;
        logEvent(`Metadatos recibidos: ${currentTorrent.name}; ${currentTorrent.files.length} archivos; infohash ${currentTorrent.infoHash}.`);
        currentTorrent.files.forEach(file => logEvent(`Torrent: ${file.path || file.name} (${(file.length / 1048576).toFixed(2)} MiB).`));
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
          const rank = file => /\.cbz$/i.test(file.name) ? 0 : /\.cbr$/i.test(file.name) ? 1 : 2;
          return rank(a) - rank(b);
        });
        const preferred = preferredFile
          ? currentTorrent.files.find(file => file.name === preferredFile || file.path === preferredFile)
          : null;
        const fallbackSources = [...supported, ...(images.length ? [images[0]] : [])];
        const sources = preferred
          ? [preferred, ...fallbackSources.filter(file => file !== preferred)]
          : fallbackSources;
        if (preferred) logEvent(`El catálogo pidió probar primero el archivo ${preferred.path || preferred.name}.`);
        if (!sources.length) {
          message.textContent = "El tomo no contiene páginas en un formato que pueda mostrar.";
          return;
        }
        void (async () => {
          for (const source of sources) {
            logEvent(`Probando origen ${source.name} (${source.name.split(".").pop().toUpperCase()}).`);
            const opened = await showTorrentFile(source, preview, message, currentTorrent.files);
            if (opened) {
              logEvent(`Origen elegido para el visor: ${source.name}.`);
              return;
            }
            logEvent(`No se pudo abrir ${source.name}; probando la siguiente opción.`, "WARN");
          }
          logEvent("No se pudo abrir ningún archivo compatible del tomo.", "ERROR");
        })();
      });
      torrent.on("wire", () => {
        if (!ready && panel.isConnected) {
          message.textContent = "Encontré un equipo compartiendo; recibiendo la lista de archivos…";
          logEvent("Conexión con un par; esperando los metadatos del torrent.");
        }
      });
      torrent.on("error", error => {
        window.clearTimeout(timeout);
        if (panel.isConnected) {
          logEvent(`Error del torrent: ${error.message || error}`, "ERROR");
          message.textContent = `Falló la lectura del torrent: ${error.message || "error de conexión"}`;
          status.textContent = "No se pudo abrir este tomo. Probá de nuevo más tarde.";
        }
      });
    } catch (error) {
      console.error("No se pudo iniciar la lectura del torrent:", error);
      logEvent(`No se pudo iniciar la lectura del tomo: ${error.message || error}`, "ERROR");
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
        openTorrent(file.magnet || "", file.titulo || "Torrent", file.archivoPreferido || "");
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
      logEvent(`Catálogo cargado: ${Array.isArray(data.franquicias) ? data.franquicias.length : 0} franquicias.`);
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
  logEvent("Página iniciada; listo para elegir un tomo.");
})();
