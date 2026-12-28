(() => {
  const catalog = document.querySelector("#lecturas-tree");
  const catalogStatus = document.querySelector("#catalogo-status");
  const frame = document.querySelector("#pdf-frame");
  const empty = document.querySelector("#pdf-empty");
  const status = document.querySelector("#pdf-status");
  const title = document.querySelector("#lecturas-titulo");

  function drivePreviewUrl(value) {
    let url;
    try { url = new URL(value.trim()); } catch { return ""; }
    if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "drive.google.com") return "";

    let fileId = url.searchParams.get("id") || "";
    if (!fileId) fileId = url.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]+)\/(?:view|preview)\/?$/)?.[1] || "";
    if (!/^[A-Za-z0-9_-]+$/.test(fileId)) return "";
    return `https://drive.google.com/file/d/${fileId}/preview`;
  }

  function openDriveFile(value, label = "PDF de Google Drive", kind = "pdf") {
    const previewUrl = drivePreviewUrl(value);
    if (!previewUrl) {
      status.textContent = "El archivo del catálogo no tiene un enlace HTTPS válido de Google Drive.";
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
      ? "Prueba de vista previa del CBR en Drive. Si Drive no muestra las páginas, hará falta el lector de CBR."
      : "Si el visor no carga, revisá que el PDF permita acceso a cualquiera que tenga el vínculo.";
    document.querySelectorAll(".tree-leaf[aria-pressed='true']").forEach(item => item.setAttribute("aria-pressed", "false"));
    return true;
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
      if (openDriveFile(file.url || "", file.titulo || "Archivo de Drive", kind)) {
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
