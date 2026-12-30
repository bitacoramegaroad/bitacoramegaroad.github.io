(() => {
  const catalog = document.querySelector("#lecturas-tree");
  const catalogStatus = document.querySelector("#catalogo-status");
  const empty = document.querySelector("#pdf-empty");
  const status = document.querySelector("#pdf-status");
  const title = document.querySelector("#lecturas-titulo");
  const debugLog = document.querySelector("#debug-log");
  const debugPanel = document.querySelector("#lecturas-debug");
  const debugEnabled = new URLSearchParams(window.location.search).get("debug") === "1";
  let torrentClientPromise;
  let activeTorrentClient;
  let rarReaderPromise;
  let jsZipPromise;
  let currentArchive;
  let currentArchiveUrl = "";
  let currentTorrentFileUrl = "";
  let currentBookKeyHandler;
  let currentPdfDocument;
  let currentBookPageUrls = [];
  const imagePagePattern = /\.(jpe?g|png|apng|webp|gif|avif|bmp)$/i;

  function imageMimeType(fileName) {
    const extension = fileName.split(".").pop().toLowerCase();
    if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
    if (extension === "apng") return "image/apng";
    if (extension === "svg") return "image/svg+xml";
    return `image/${extension}`;
  }

  function logEvent(message, level = "INFO") {
    const stamp = new Date().toLocaleTimeString();
    const line = `[${stamp}] [${level}] ${message}`;
    console[level === "ERROR" ? "error" : level === "WARN" ? "warn" : "info"](line);
    if (!debugLog) return;
    if (debugLog.textContent === "Iniciando la Biblioteca Online…") debugLog.textContent = "";
    debugLog.textContent += `${line}\n`;
    debugLog.scrollTop = debugLog.scrollHeight;
  }

  if (debugEnabled) debugPanel?.removeAttribute("hidden");
  else debugPanel?.remove();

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

  function ensureTorrentPanel(label) {
    empty.hidden = true;
    title.textContent = label;
    document.querySelector(".torrent-panel")?.remove();
    const panel = document.createElement("div");
    panel.className = "torrent-panel is-loading";
    panel.setAttribute("aria-busy", "true");
    panel.innerHTML = '<p class="torrent-message" role="status" aria-live="polite"></p><div class="torrent-files"></div><div class="torrent-preview"></div>';
    document.querySelector(".pdf-frame-wrap").append(panel);
    return panel;
  }

  async function loadRarReader() {
    if (!rarReaderPromise) {
      logEvent("Cargando el decodificador RAR para archivos CBR recibidos por torrent.");
      rarReaderPromise = import("https://unpkg.com/unrarit@0.0.5/dist/unrarit.module.js").then(module => {
        if (typeof module.unrar !== "function") throw new Error("El decodificador RAR no expuso la función de lectura.");
        logEvent("Decodificador RAR listo.");
        return module;
      }).catch(error => {
        logEvent(`No se pudo cargar el decodificador RAR: ${error.message || error}`, "ERROR");
        throw error;
      });
    }
    return rarReaderPromise;
  }

  function loadJsZip() {
    if (!jsZipPromise) {
      logEvent("Buscando JSZip local para leer ZIP/CBZ; el lector RAR queda independiente.");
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
      if (typeof Map.prototype.getOrInsertComputed !== "function") {
        Object.defineProperty(Map.prototype, "getOrInsertComputed", {
          configurable: true,
          writable: true,
          value: function (key, callback) {
            if (this.has(key)) return this.get(key);
            const value = callback(key);
            this.set(key, value);
            return value;
          }
        });
        logEvent("Compatibilidad agregada para navegadores sin Map.getOrInsertComputed.");
      }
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

  async function getPageDimensions(page) {
    if (typeof page.getDimensions === "function") return page.getDimensions();
    const blob = await page.getBlob();
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(blob);
      const dimensions = { width: bitmap.width, height: bitmap.height };
      bitmap.close?.();
      return dimensions;
    }
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return { width: image.naturalWidth, height: image.naturalHeight };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function renderBook(pages, label, preview, message, direction = "ltr", allowDirectionToggle = false, knownDimensions = null) {
    if (!pages.length) throw new Error("El tomo no contiene páginas que se puedan mostrar.");
    let readingDirection = direction;
    preview.replaceChildren();
    message.textContent = "Analizando orientación de las páginas…";
    const dimensions = knownDimensions || [];
    if (!knownDimensions) {
      for (let start = 0; start < pages.length; start += 6) {
        const batch = pages.slice(start, start + 6);
        const batchDimensions = await Promise.all(batch.map(page => getPageDimensions(page)));
        dimensions.push(...batchDimensions);
        message.textContent = `Analizando orientación… ${Math.min(start + batch.length, pages.length)} de ${pages.length}`;
      }
    }
    const spreads = [];
    for (let pageIndex = 0; pageIndex < pages.length;) {
      if (dimensions[pageIndex].width > dimensions[pageIndex].height) {
        spreads.push({ indices: [pageIndex], double: true });
        pageIndex += 1;
      } else {
        const nextIndex = pageIndex + 1;
        if (nextIndex < pages.length && dimensions[nextIndex].height >= dimensions[nextIndex].width) {
          spreads.push({ indices: [pageIndex, nextIndex], double: false });
          pageIndex += 2;
        } else {
          spreads.push({ indices: [pageIndex], double: false });
          pageIndex += 1;
        }
      }
    }
    const spreadCount = spreads.length;
    const doublePageCount = spreads.filter(spread => spread.double).length;
    logEvent(`Orientación analizada: ${doublePageCount} imagen(es) horizontal(es) detectada(s) como doble página.`);
    status.textContent = "Libro listo para leer.";
    currentBookPageUrls.forEach(url => URL.revokeObjectURL(url));
    currentBookPageUrls = [];
    if (currentArchiveUrl) URL.revokeObjectURL(currentArchiveUrl);
    if (currentTorrentFileUrl) URL.revokeObjectURL(currentTorrentFileUrl);
    currentArchiveUrl = "";
    currentTorrentFileUrl = "";
    if (currentBookKeyHandler) document.removeEventListener("keydown", currentBookKeyHandler);

    const book = document.createElement("section");
    book.className = `book-reader ${readingDirection === "rtl" ? "book-reader-rtl" : ""}`;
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
    const doubleImage = document.createElement("img");
    for (const image of [leftImage, rightImage]) {
      image.className = "book-page-image";
      image.alt = "";
      image.draggable = false;
      image.hidden = true;
    }
    doubleImage.className = "book-double-page";
    doubleImage.alt = "";
    doubleImage.draggable = false;
    doubleImage.hidden = true;
    leftPage.append(leftImage);
    rightPage.append(rightImage);
    sheet.append(leftPage, rightPage, doubleImage);
    const previous = document.createElement("button");
    previous.type = "button";
    previous.className = "book-control book-control-previous";
    const next = document.createElement("button");
    next.type = "button";
    next.className = "book-control book-control-next";
    const controls = document.createElement("div");
    controls.className = "book-controls";
    const counter = document.createElement("span");
    counter.className = "book-counter";
    controls.append(previous, counter, next);
    let invertButton;
    if (allowDirectionToggle) {
      invertButton = document.createElement("button");
      invertButton.type = "button";
      invertButton.className = "book-control book-control-toggle";
      invertButton.setAttribute("aria-label", readingDirection === "rtl" ? "Lectura oriental" : "Lectura occidental");
      invertButton.title = "Cambiar el sentido de lectura";
      invertButton.innerHTML = `<span class="book-switch-label">Lectura ${readingDirection === "rtl" ? "oriental" : "occidental"}</span><span class="book-switch-track" aria-hidden="true"><span class="book-switch-order book-switch-order-western">123</span><span class="book-switch-order book-switch-order-eastern">321</span><span class="book-switch-thumb"></span></span>`;
      invertButton.setAttribute("aria-pressed", String(readingDirection === "rtl"));
      controls.append(invertButton);
    }
    stage.append(sheet);
    book.append(stage, controls);
    preview.append(book);

    let spreadIndex = 0;
    let isTurning = false;
    previous.textContent = readingDirection === "rtl" ? "Anterior →" : "← Anterior";
    next.textContent = readingDirection === "rtl" ? "← Siguiente" : "Siguiente →";
    previous.setAttribute("aria-label", "Anterior");
    next.setAttribute("aria-label", "Siguiente");

    function visualIndices(spread) {
      if (spread.double) return { left: null, right: null, double: spread.indices[0] };
      if (spread.indices.length === 1) {
        return readingDirection === "rtl"
          ? { left: null, right: spread.indices[0], double: null }
          : { left: spread.indices[0], right: null, double: null };
      }
      return readingDirection === "rtl"
        ? { left: spread.indices[1], right: spread.indices[0], double: null }
        : { left: spread.indices[0], right: spread.indices[1], double: null };
    }

    async function setImage(image, pageIndex) {
      if (pageIndex === null || pageIndex === undefined || pageIndex < 0 || pageIndex >= pages.length) {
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
      if (isTurning) return false;
      const targetSpread = Math.max(0, Math.min(nextIndex, spreadCount - 1));
      if (targetSpread === spreadIndex && (leftImage.src || rightImage.src || doubleImage.src)) return true;
      const oldSpreadIndex = spreadIndex;
      const oldSpread = spreads[oldSpreadIndex];
      const newSpread = spreads[targetSpread];
      const targetVisual = visualIndices(newSpread);
      const visibleIndices = newSpread.indices;
      let fadeTurn = false;
      let turnUrl = "";
      if (animate && targetSpread !== oldSpreadIndex) {
        isTurning = true;
        message.textContent = "Pasando página…";
        const turningForward = targetSpread > oldSpreadIndex;
        if (oldSpread.double || newSpread.double) {
          fadeTurn = true;
          sheet.classList.add("book-sheet-turning-double");
          await new Promise(resolve => window.setTimeout(resolve, 140));
        } else {
          const sourceImage = turningForward
            ? (readingDirection === "rtl" ? leftImage : rightImage)
            : (readingDirection === "rtl" ? rightImage : leftImage);
          const reversePageIndex = turningForward
            ? (readingDirection === "rtl" ? targetVisual.left : targetVisual.right)
            : (readingDirection === "rtl" ? targetVisual.right : targetVisual.left);
          const overlay = document.createElement("div");
          overlay.className = "book-turn-leaf";
          const front = document.createElement("img");
          front.className = "book-turn-face book-turn-front";
          front.src = sourceImage.src;
          front.alt = "";
          const back = document.createElement("img");
          back.className = "book-turn-face book-turn-back";
          back.alt = "";
          try {
            if (reversePageIndex !== null && reversePageIndex !== undefined) {
              turnUrl = URL.createObjectURL(await pages[reversePageIndex].getBlob());
              back.src = turnUrl;
            }
          } catch (error) {
            isTurning = false;
            message.textContent = "No se pudo cargar esta apertura.";
            logEvent(`No se pudo preparar el dorso de la página: ${error.message || error}`, "ERROR");
            return false;
          }
          overlay.append(front, back);
          sheet.append(overlay);
          const turnClass = readingDirection === "rtl"
            ? (turningForward ? "book-turn-forward-rtl" : "book-turn-backward-rtl")
            : (turningForward ? "book-turn-forward" : "book-turn-backward");
          overlay.classList.add(turnClass);
          await new Promise(resolve => {
            let completed = false;
            const finish = () => {
              if (completed) return;
              completed = true;
              overlay.remove();
              resolve();
            };
            overlay.addEventListener("animationend", finish, { once: true });
            window.setTimeout(finish, 850);
          });
          if (turnUrl) URL.revokeObjectURL(turnUrl);
        }
      }

      const oldPageUrls = currentBookPageUrls;
      currentBookPageUrls = [];
      try {
        if (newSpread.double) {
          leftImage.hidden = true;
          rightImage.hidden = true;
          doubleImage.hidden = false;
          const blob = await pages[targetVisual.double].getBlob();
          const url = URL.createObjectURL(blob);
          currentBookPageUrls.push(url);
          doubleImage.src = url;
          doubleImage.alt = `${label}, página doble ${targetVisual.double + 1}`;
        } else {
          doubleImage.hidden = true;
          doubleImage.removeAttribute("src");
          await Promise.all([setImage(leftImage, targetVisual.left), setImage(rightImage, targetVisual.right)]);
        }
      } catch (error) {
        oldPageUrls.forEach(url => URL.revokeObjectURL(url));
        currentBookPageUrls.forEach(url => URL.revokeObjectURL(url));
        currentBookPageUrls = [];
        sheet.classList.remove("book-sheet-turning-double");
        isTurning = false;
        message.textContent = "No se pudo cargar esta apertura.";
        logEvent(`No se pudo renderizar esta apertura: ${error.message || error}`, "ERROR");
        return false;
      }
      spreadIndex = targetSpread;
      const firstPage = visibleIndices[0] + 1;
      const lastPage = visibleIndices[visibleIndices.length - 1] + 1;
      counter.textContent = newSpread.double
        ? `${firstPage} (doble) / ${pages.length}`
        : visibleIndices.length === 1
          ? `${firstPage} / ${pages.length}`
          : `${firstPage}–${lastPage} / ${pages.length}`;
      previous.disabled = spreadIndex === 0;
      next.disabled = spreadIndex === spreadCount - 1;
      message.textContent = "Libro listo para leer.";
      const panel = message.closest(".torrent-panel");
      panel?.classList.remove("is-loading", "is-error");
      panel?.setAttribute("aria-busy", "false");
      logEvent(`Visor: ${newSpread.double ? `página doble ${firstPage}` : `páginas ${visibleIndices.map(pageIndex => pageIndex + 1).join(" y ")}`} de ${pages.length}.`);
      oldPageUrls.forEach(url => URL.revokeObjectURL(url));
      if (fadeTurn) window.requestAnimationFrame(() => sheet.classList.remove("book-sheet-turning-double"));
      isTurning = false;
      return true;
    }

    const previousPage = () => { if (spreadIndex > 0) void goTo(spreadIndex - 1); };
    const nextPage = () => { if (spreadIndex < spreadCount - 1) void goTo(spreadIndex + 1); };
    previous.addEventListener("click", previousPage);
    next.addEventListener("click", nextPage);
    leftPage.addEventListener("click", readingDirection === "rtl" ? nextPage : previousPage);
    rightPage.addEventListener("click", readingDirection === "rtl" ? previousPage : nextPage);
    currentBookKeyHandler = event => {
      if (event.key === "ArrowLeft") readingDirection === "rtl" ? nextPage() : previousPage();
      if (event.key === "ArrowRight") readingDirection === "rtl" ? previousPage() : nextPage();
    };
    document.addEventListener("keydown", currentBookKeyHandler);
    if (invertButton) {
      invertButton.addEventListener("click", () => {
        const nextDirection = readingDirection === "rtl" ? "ltr" : "rtl";
        logEvent(`Lectura invertida ${nextDirection === "rtl" ? "activada" : "desactivada"} para “${label}”.`);
        void renderBook(pages, label, preview, message, nextDirection, true, dimensions);
      });
    }
    logEvent(`Visor preparado: ${label}; ${pages.length} imágenes en ${spreadCount} aperturas, incluidas ${doublePageCount} dobles; dirección ${readingDirection === "rtl" ? "derecha a izquierda" : "izquierda a derecha"}.`);
    const firstSpreadLoaded = await goTo(0, false);
    if (!firstSpreadLoaded) {
      if (currentBookKeyHandler) document.removeEventListener("keydown", currentBookKeyHandler);
      currentBookKeyHandler = null;
      throw new Error("No se pudo renderizar la primera apertura del archivo.");
    }
  }

  async function showArchive(blob, fileName, preview, message, direction = "ltr", allowDirectionToggle = false) {
    const extension = /\.(?:cbz|zip)$/i.test(fileName) ? "zip" : "rar";
    message.textContent = "Abriendo el libro…";
    preview.replaceChildren();
    try {
      if (extension === "zip") {
        logEvent(`Abriendo CBZ “${fileName}” con JSZip (${(blob.size / 1048576).toFixed(1)} MiB).`);
        const JSZip = await loadJsZip();
        const archive = await JSZip.loadAsync(blob);
        const pages = Object.values(archive.files)
          .filter(entry => !entry.dir && !/(^|\/)(?:__MACOSX|\.DS_Store)(?:\/|$)/i.test(entry.name) && !/(^|\/)\._/i.test(entry.name) && imagePagePattern.test(entry.name))
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        if (!pages.length) throw new Error("El ZIP/CBZ no contiene páginas JPG, PNG, APNG, WEBP, GIF, AVIF o BMP.");
        logEvent(`CBZ leído con JSZip: ${pages.length} páginas. Primera: ${pages[0].name}; última: ${pages[pages.length - 1].name}.`);
        const pageItems = pages.map(entry => ({
          name: entry.name,
          getBlob: async () => {
            const bytes = await entry.async("uint8array");
            return new Blob([bytes], { type: imageMimeType(entry.name) });
          }
        }));
        await renderBook(pageItems, fileName, preview, message, direction, allowDirectionToggle);
        return true;
      }
      const rarReader = await loadRarReader();
      logEvent(`Abriendo CBR/RAR “${fileName}” (${(blob.size / 1048576).toFixed(1)} MiB).`);
      const archive = await rarReader.unrar(blob);
      currentArchive = archive;
      const pages = Object.values(archive.entries)
        .filter(entry => !entry.isDirectory && imagePagePattern.test(entry.name))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      if (!pages.length) throw new Error("El CBR no contiene páginas JPG, PNG, APNG, WEBP, GIF, AVIF o BMP.");
      logEvent(`Archivo comprimido leído: CBR/RAR “${fileName}”; ${pages.length} páginas de imagen. Primera: ${pages[0].name}; última: ${pages[pages.length - 1].name}.`);
      await renderBook(pages.map(entry => ({ name: entry.name, getBlob: () => entry.blob(imageMimeType(entry.name)) })), fileName, preview, message, direction, allowDirectionToggle);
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
    if (message) {
      message.textContent = "No se pudo abrir este título en este momento.";
      message.closest(".torrent-panel")?.classList.add("is-error");
    }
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
      // WebTorrent 3 uses the newer Uint8Array base64/hex helpers. Older
      // Chromium versions do not provide them, so add compatible fallbacks
      // before importing the module (its helpers are captured at import time).
      if (typeof Uint8Array.prototype.toBase64 !== "function") {
        Object.defineProperty(Uint8Array.prototype, "toBase64", {
          configurable: true,
          writable: true,
          value: function () {
            let binary = "";
            const chunkSize = 0x8000;
            for (let offset = 0; offset < this.length; offset += chunkSize) {
              binary += String.fromCharCode(...this.subarray(offset, offset + chunkSize));
            }
            return btoa(binary);
          }
        });
      }
      if (typeof Uint8Array.fromBase64 !== "function") {
        Object.defineProperty(Uint8Array, "fromBase64", {
          configurable: true,
          writable: true,
          value: value => Uint8Array.from(atob(value), character => character.charCodeAt(0))
        });
      }
      if (typeof Uint8Array.prototype.toHex !== "function") {
        Object.defineProperty(Uint8Array.prototype, "toHex", {
          configurable: true,
          writable: true,
          value: function () {
            return Array.from(this, byte => byte.toString(16).padStart(2, "0")).join("");
          }
        });
      }
      if (typeof Uint8Array.fromHex !== "function") {
        Object.defineProperty(Uint8Array, "fromHex", {
          configurable: true,
          writable: true,
          value: value => {
            if (value.length % 2 || /[^\da-f]/i.test(value)) throw new TypeError("Cadena hexadecimal inválida.");
            return Uint8Array.from(value.match(/.{2}/g) || [], pair => parseInt(pair, 16));
          }
        });
      }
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

  async function showTorrentFile(file, preview, message, torrentFiles = [], direction = "ltr", allowDirectionToggle = false) {
    if (currentArchive) {
      currentArchive = null;
    }
    if (currentPdfDocument) {
      currentPdfDocument.destroy?.();
      currentPdfDocument = null;
    }
    const name = file.name || "archivo";
    const extension = name.split(".").pop().toLowerCase();
    if (typeof file.blob !== "function") {
      message.textContent = "No se pudo preparar el contenido para leer.";
      return;
    }
    if (["cbr", "cbz", "zip"].includes(extension)) {
      message.textContent = "Preparando la lectura…";
      try {
        logEvent(`Seleccionado desde torrent: ${name} (${extension.toUpperCase()}), ${(file.length / 1048576).toFixed(1)} MiB.`);
        return await showArchive(await file.blob(), name, preview, message, direction, allowDirectionToggle);
      }
      catch (readError) { message.textContent = "No se pudo preparar la lectura."; logEvent(`No se pudo preparar el archivo comprimido: ${readError.message || readError}`, "ERROR"); return false; }
    }
    if (!["pdf", "jpg", "jpeg", "png", "apng", "webp", "gif", "avif", "bmp"].includes(extension)) {
      return false;
    }
    try {
      if (extension === "pdf") {
        logEvent(`Seleccionado desde torrent: ${name} (PDF), ${(file.length / 1048576).toFixed(1)} MiB.`);
        message.textContent = "Preparando la lectura…";
        const pdfjs = await loadPdfJs();
        const bytes = new Uint8Array(await file.blob().then(blob => blob.arrayBuffer()));
        currentPdfDocument?.destroy?.();
        currentPdfDocument = await pdfjs.getDocument({ data: bytes }).promise;
        logEvent(`PDF abierto: ${currentPdfDocument.numPages} páginas.`);
        const pages = Array.from({ length: currentPdfDocument.numPages }, (_, pageIndex) => ({
          name: `${name} — página ${pageIndex + 1}`,
          getDimensions: async () => {
            const pdfPage = await currentPdfDocument.getPage(pageIndex + 1);
            const viewport = pdfPage.getViewport({ scale: 1 });
            return { width: viewport.width, height: viewport.height };
          },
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
        await renderBook(pages, name, preview, message, direction, allowDirectionToggle);
        return true;
      } else {
        const imageFiles = torrentFiles.filter(candidate => imagePagePattern.test(candidate.name))
          .sort((a, b) => (a.path || a.name).localeCompare(b.path || b.name, undefined, { numeric: true }));
        logEvent(`Usando carpeta de imágenes: ${imageFiles.length} páginas; rango ${imageFiles[0]?.name || "vacío"} a ${imageFiles.at(-1)?.name || "vacío"}.`);
        await renderBook(imageFiles.map(candidate => ({ name: candidate.path || candidate.name, getBlob: () => candidate.blob() })), name, preview, message, direction, allowDirectionToggle);
        return true;
      }
    } catch (error) {
      message.textContent = "No se pudo abrir este título en este momento.";
      logEvent(`No se pudo preparar “${name}”: ${error.message || error}`, "ERROR");
      return false;
    }
  }

  async function openTorrent(magnet, label, direction = "ltr", allowDirectionToggle = false, preferredFileName = "") {
    const panel = ensureTorrentPanel(label);
    const message = panel.querySelector(".torrent-message");
    const fileList = panel.querySelector(".torrent-files");
    const preview = panel.querySelector(".torrent-preview");
    status.textContent = "Preparando el tomo…";
    message.textContent = "Preparando tu lectura… Puede tardar unos momentos.";
    logEvent(`Solicitando torrent para “${label}”. Los trackers WebSocket del catálogo/código anuncian la búsqueda.`);
    try {
      const client = await loadTorrentClient();
      let ready = false;
      const timeout = window.setTimeout(() => {
        if (!ready && panel.isConnected) {
          message.textContent = "Este título no está disponible en este momento. Probá de nuevo más tarde.";
          status.textContent = "No se pudo abrir la lectura. Probá de nuevo más tarde.";
          panel.classList.add("is-error");
          logEvent("Tiempo de espera agotado: no llegaron metadatos desde ningún par compatible con WebTorrent/WebRTC.", "WARN");
        }
      }, 30000);
      const torrent = client.add(addTorrentTrackers(magnet), currentTorrent => {
        ready = true;
        window.clearTimeout(timeout);
        if (!panel.isConnected) return;
        logEvent(`Metadatos recibidos: ${currentTorrent.name}; ${currentTorrent.files.length} archivos; infohash ${currentTorrent.infoHash}.`);
        currentTorrent.files.forEach(file => logEvent(`Torrent: ${file.path || file.name} (${(file.length / 1048576).toFixed(2)} MiB).`));
        message.textContent = "Encontré el título. Preparando la lectura…";
        if (!currentTorrent.files.length) {
          message.textContent = "No se pudo abrir este título en este momento.";
          panel.classList.add("is-error");
          return;
        }
        status.textContent = "Preparando la lectura…";
        fileList.hidden = true;
        const supported = currentTorrent.files.filter(file => /\.(cbr|cbz|zip|pdf)$/i.test(file.name));
        const images = currentTorrent.files.filter(file => imagePagePattern.test(file.name));
        supported.sort((a, b) => a.length - b.length || (a.path || a.name).localeCompare(b.path || b.name, undefined, { numeric: true }));
        const preferred = preferredFileName
          ? currentTorrent.files.find(file => file.name === preferredFileName || (file.path || "").endsWith(`/${preferredFileName}`))
          : null;
        const sources = preferredFileName
          ? (preferred ? [preferred] : [])
          : [...supported, ...(images.length ? [images[0]] : [])];
        if (preferredFileName && !preferred) {
          logEvent(`No se encontró “${preferredFileName}” dentro del torrent.`, "ERROR");
        }
        if (!preferredFileName && supported.length) {
          logEvent(`Alternativas ordenadas por tamaño (menor primero): ${supported.map(file => `${file.path || file.name} (${(file.length / 1048576).toFixed(2)} MiB)`).join("; ")}.`);
        }
        if (!sources.length) {
          message.textContent = "No se pudo abrir este título en este momento.";
          panel.classList.add("is-error");
          return;
        }
        void (async () => {
          for (const source of sources) {
            panel.classList.remove("is-error");
            logEvent(`Probando origen ${source.name} (${source.name.split(".").pop().toUpperCase()}).`);
            const opened = await showTorrentFile(source, preview, message, currentTorrent.files, direction, allowDirectionToggle);
            if (opened) {
              logEvent(`Origen elegido para el visor: ${source.name}.`);
              return;
            }
            logEvent(`No se pudo abrir ${source.name}; probando la siguiente opción.`, "WARN");
          }
          logEvent("No se pudo abrir ningún archivo compatible del tomo.", "ERROR");
          message.textContent = "No se pudo abrir este título en este momento. Probá de nuevo más tarde.";
          status.textContent = "No se pudo abrir la lectura.";
          panel.classList.add("is-error");
        })();
      });
      torrent.on("wire", () => {
        if (!ready && panel.isConnected) {
          message.textContent = "Conectando con el título…";
          logEvent("Conexión con un par; esperando los metadatos del torrent.");
        }
      });
      torrent.on("error", error => {
        window.clearTimeout(timeout);
        if (panel.isConnected) {
          logEvent(`Error del torrent: ${error.message || error}`, "ERROR");
          message.textContent = "No se pudo abrir este título en este momento.";
          panel.classList.add("is-error");
          status.textContent = "No se pudo abrir este tomo. Probá de nuevo más tarde.";
        }
      });
    } catch (error) {
      console.error("No se pudo iniciar la lectura del torrent:", error);
      logEvent(`No se pudo iniciar la lectura del tomo: ${error.message || error}`, "ERROR");
      message.textContent = "No se pudo abrir este título en este momento. Probá de nuevo más tarde.";
      panel.classList.add("is-error");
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

  function createFileButton(file, formatId, volume = {}) {
    const label = volume.titulo || file.lecturaLabel || "Abrir lectura";
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tree-leaf";
    button.textContent = label;
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      const kind = (file.tipo || "pdf").toLowerCase();
      if (kind === "torrent") {
        const direction = file.direccionLectura === "rtl" ? "rtl" : "ltr";
        const readerTitle = `${file.titulo || "Torrent"} — ${label}`;
        openTorrent(file.magnet || "", readerTitle, direction, formatId === "manga", volume.archivo || "");
        document.querySelectorAll(".tree-leaf[aria-pressed='true']").forEach(item => item.setAttribute("aria-pressed", "false"));
        button.setAttribute("aria-pressed", "true");
        return;
      }
      status.textContent = "Este ejemplar todavía no tiene un torrent configurado.";
      logEvent(`Se ignoró “${file.titulo || "Archivo"}”: el catálogo acepta únicamente ejemplares con magnet de torrent.`, "ERROR");
    });
    item.append(button);
    return item;
  }

  function createFormat(format) {
    const files = Array.isArray(format.archivos) ? format.archivos : [];
    const children = files.map(file => {
      const volumes = Array.isArray(file.tomos) && file.tomos.length
        ? file.tomos
        : [{ titulo: file.lecturaLabel || "Abrir lectura" }];
      return createMenu(
        file.titulo || "Título sin nombre",
        volumes.map(volume => createFileButton(file, format.id, volume)),
        "work-menu"
      );
    });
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
