(() => {
  const catalog = document.querySelector("#lecturas-tree");
  const catalogStatus = document.querySelector("#catalogo-status");
  const frame = document.querySelector("#pdf-frame");
  const empty = document.querySelector("#pdf-empty");
  const status = document.querySelector("#pdf-status");
  const title = document.querySelector("#lecturas-titulo");
  let torrentClientPromise;
  let activeTorrentClient;

  function drivePreviewUrl(value) {
    let url;
    try { url = new URL(value.trim()); } catch { return ""; }
    if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "drive.google.com") return "";

    let fileId = url.searchParams.get("id") || "";
    if (!fileId) fileId = url.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]+)\/(?:view|preview)\/?$/)?.[1] || "";
    if (!/^[A-Za-z0-9_-]+$/.test(fileId)) return "";
    return `https://drive.google.com/file/d/${fileId}/preview`;
  }

  function openDriveFile(value, label = "Documento PDF", kind = "pdf") {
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
      "wss://tracker.btorrent.xyz",
      "wss://tracker.fastcast.nz",
      "wss://tracker.openwebtorrent.com"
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

  function showTorrentFile(file, preview, message, torrentFiles = []) {
    const name = file.name || "archivo";
    const extension = name.split(".").pop().toLowerCase();
    if (!["pdf", "png", "jpg", "jpeg", "webp", "gif"].includes(extension)) {
      message.textContent = /^(cbz|cbr)$/.test(extension)
        ? `Encontré “${name}”, pero este formato comprimido todavía necesita su lector de páginas.`
        : `Encontré “${name}”, pero este tipo de archivo no se puede mostrar aquí todavía.`;
      preview.replaceChildren();
      return;
    }
    message.textContent = `Abriendo ${name}…`;
    file.getBlobURL((error, url) => {
      if (error || !url) {
        message.textContent = `No se pudo abrir “${name}”.`;
        return;
      }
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
        previous.addEventListener("click", () => showTorrentFile(imageFiles[currentIndex - 1], preview, message, torrentFiles));
        const next = document.createElement("button");
        next.type = "button";
        next.textContent = "Siguiente →";
        next.disabled = currentIndex < 0 || currentIndex >= imageFiles.length - 1;
        next.addEventListener("click", () => showTorrentFile(imageFiles[currentIndex + 1], preview, message, torrentFiles));
        gallery.append(previous, next);
        preview.replaceChildren(image, gallery);
      }
      message.textContent = name;
    });
  }

  async function openTorrent(magnet, label) {
    frame.src = "about:blank";
    frame.hidden = true;
    empty.hidden = true;
    title.textContent = label;
    document.querySelector(".torrent-panel")?.remove();
    const panel = document.createElement("div");
    panel.className = "torrent-panel";
    panel.innerHTML = '<p class="torrent-message" role="status" aria-live="polite">Conectando con el torrent…</p><div class="torrent-files"></div><div class="torrent-preview"></div>';
    document.querySelector(".pdf-frame-wrap").append(panel);
    const message = panel.querySelector(".torrent-message");
    const fileList = panel.querySelector(".torrent-files");
    const preview = panel.querySelector(".torrent-preview");
    try {
      const client = await loadTorrentClient();
      client.add(addTorrentTrackers(magnet), torrent => {
        if (!panel.isConnected) return;
        message.textContent = `Torrent encontrado: ${torrent.name}. Buscando archivos…`;
        if (!torrent.files.length) {
          message.textContent = "Se conectó, pero el torrent todavía no entregó la lista de archivos.";
          return;
        }
        fileList.replaceChildren(...torrent.files.map(file => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "torrent-file";
          button.textContent = file.name;
          button.addEventListener("click", () => showTorrentFile(file, preview, message, torrent.files));
          return button;
        }));
        message.textContent = `${torrent.files.length} archivo(s) encontrados. Elegí uno para abrirlo.`;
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
