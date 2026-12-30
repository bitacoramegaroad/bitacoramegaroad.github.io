(() => {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id");
  const title = document.querySelector("#note-title");
  const content = document.querySelector("#note-content");
  const status = document.querySelector("#note-status");

  function sanitize(html, baseUrl) {
    const documentFragment = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
    const wrapper = documentFragment.body.firstElementChild;
    wrapper.querySelectorAll("script, style, iframe, object, embed, form, button, noscript").forEach(node => node.remove());
    wrapper.querySelectorAll("*").forEach(node => {
      [...node.attributes].forEach(attribute => {
        const name = attribute.name.toLowerCase();
        if (name.startsWith("on") || name === "style" || name === "srcset") {
          node.removeAttribute(attribute.name);
          return;
        }
        if ((name === "href" || name === "src") && attribute.value) {
          try {
            const url = new URL(attribute.value, baseUrl);
            if (!["http:", "https:", "mailto:"].includes(url.protocol) || (name === "src" && url.protocol === "mailto:")) node.removeAttribute(attribute.name);
            else node.setAttribute(attribute.name, url.href);
          } catch { node.removeAttribute(attribute.name); }
        }
      });
    });
    return wrapper.innerHTML;
  }

  function youtubeEmbedUrl(value) {
    let url;
    try { url = new URL(value); } catch { return ""; }
    if (url.protocol !== "https:") return "";

    const host = url.hostname.toLowerCase();
    const youtubeHosts = new Set(["youtube.com", "https://youtube.com", "https://youtube.com", "https://youtube.com"]);
    let videoId = "";
    if (host === "youtu.be") {
      videoId = url.pathname.split("/").filter(Boolean)[0] || "";
    } else if (youtubeHosts.has(host)) {
      if (url.pathname === "/watch") videoId = url.searchParams.get("v") || "";
      else if (/^\/(?:shorts|embed|live)\//.test(url.pathname)) videoId = url.pathname.split("/")[2] || "";
      else if (url.pathname === "/playlist") {
        const listId = url.searchParams.get("list") || "";
        return /^[A-Za-z0-9_-]{6,}$/.test(listId)
          ? `https://youtube-nocookie.com{encodeURIComponent(listId)}`
          : "";
      }
    } else {
      return "";
    }

    return /^[A-Za-z0-9_-]{6,}$/.test(videoId)
      ? `https://youtube-nocookie.com{encodeURIComponent(videoId)}`
      : "";
  }

  function embedStandaloneYoutubeLinks(root) {
    root.querySelectorAll("p").forEach(paragraph => {
      const nodes = [...paragraph.childNodes];
      const links = nodes.filter(node => node.nodeType === Node.ELEMENT_NODE && node.matches("a[href]"));
      let videoUrl = "";

      if (links.length === 1 && nodes.every(node =>
        node === links[0] || (node.nodeType === Node.TEXT_NODE && !node.textContent.trim())
      )) {
        const visibleUrl = links[0].textContent.trim().replace(/[.,!?;:]+$/u, "");
        try {
          if (new URL(visibleUrl).href === links[0].href) videoUrl = links[0].href;
        } catch { return; }
      } else if (links.length === 0 && nodes.every(node => node.nodeType === Node.TEXT_NODE)) {
        const plainUrl = paragraph.textContent.trim().replace(/[.,!?;:]+$/u, "");
        try {
          const parsed = new URL(plainUrl);
          if (parsed.href === plainUrl) videoUrl = parsed.href;
        } catch { return; }
      }

      const embedUrl = youtubeEmbedUrl(videoUrl);
      if (!embedUrl) return;

      const frame = document.createElement("iframe");
      frame.src = embedUrl;
      frame.title = "Reproductor de YouTube";
      frame.loading = "lazy";
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
      frame.allowFullscreen = true;

      const player = document.createElement("div");
      player.className = "note-video-embed";
      player.appendChild(frame);
      paragraph.replaceWith(player);
    });
  }
  function initImageGalleries(root) {
    root.querySelectorAll(".note-gallery").forEach(gallery => {
      const imgs = [...gallery.querySelectorAll("img")];
      if (imgs.length === 0) return;

      let currentIndex = 0;

      Object.assign(gallery.style, {
        maxWidth: "750px",
        margin: "2rem auto",
        border: "3px solid #222",
        borderRadius: "8px",
        backgroundColor: "#111",
        boxShadow: "0 6px 16px rgba(0, 0, 0, 0.35)",
        overflow: "hidden",
        position: "relative",
        userSelect: "none"
      });

      const stage = document.createElement("div");
      Object.assign(stage.style, {
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "450px",
        backgroundColor: "#1a1a1a"
      });

      imgs.forEach((img, idx) => {
        Object.assign(img.style, {
          display: idx === 0 ? "block" : "none",
          maxWidth: "100%",
          maxHeight: "82vh",
          width: "auto",
          height: "auto",
          objectFit: "contain",
          margin: "0 auto"
        });
        stage.appendChild(img);
      });

      const createNavBtn = (symbol, label, side) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.innerHTML = symbol;
        btn.setAttribute("aria-label", label);
        Object.assign(btn.style, {
          position: "absolute",
          top: "50%",
          transform: "translateY(-50%)",
          [side]: "10px",
          backgroundColor: "rgba(0, 0, 0, 0.65)",
          color: "#fff",
          border: "1px solid rgba(255, 255, 255, 0.3)",
          fontSize: "1.8rem",
          fontWeight: "bold",
          padding: "0.6rem 1rem",
          cursor: "pointer",
          borderRadius: "4px",
          zIndex: "10"
        });
        return btn;
      };

      const prevBtn = createNavBtn("&#10094;", "Anterior", "left");
      const nextBtn = createNavBtn("&#10095;", "Siguiente", "right");

      const footer = document.createElement("div");
      Object.assign(footer.style, {
        backgroundColor: "#222",
        color: "#eee",
        textAlign: "center",
        padding: "0.6rem",
        fontFamily: "sans-serif",
        fontSize: "0.95rem"
      });

      const updateView = (newIndex) => {
        currentIndex = (newIndex + imgs.length) % imgs.length;
        imgs.forEach((img, i) => {
          img.style.display = i === currentIndex ? "block" : "none";
        });
        footer.textContent = `Página ${currentIndex + 1} de ${imgs.length}`;
      };

      prevBtn.addEventListener("click", () => updateView(currentIndex - 1));
      nextBtn.addEventListener("click", () => updateView(currentIndex + 1));

      document.addEventListener("keydown", (e) => {
        if (e.key === "ArrowLeft") updateView(currentIndex - 1);
        if (e.key === "ArrowRight") updateView(currentIndex + 1);
      });

      stage.appendChild(prevBtn);
      stage.appendChild(nextBtn);
      gallery.innerHTML = "";
      gallery.appendChild(stage);
      gallery.appendChild(footer);
      updateView(0);
    });
  }
  async function load() {
    try {
      if (!id) throw new Error("No se indicó qué publicación mostrar.");
      const catalogUrl = new URL("data/publicaciones.json", document.baseURI);
      catalogUrl.searchParams.set("_", Date.now().toString());
      const catalogResponse = await fetch(catalogUrl, { cache: "no-store" });
      if (!catalogResponse.ok) throw new Error("No se pudo cargar el catálogo.");
      const rawCatalog = await catalogResponse.json();
      const catalog = Array.isArray(rawCatalog) ? rawCatalog : (rawCatalog.publications || []);
      const item = catalog.find(entry => entry.id === id);
      if (!item || !item.githubUrl) throw new Error("No encontramos esa publicación.");

      const articleResponse = await fetch(item.githubUrl, { cache: "no-cache" });
      if (!articleResponse.ok) throw new Error("La publicación no está disponible en este momento.");
      const source = new DOMParser().parseFromString(await articleResponse.text(), "text/html");
      const sourceContent = source.querySelector(".document-content");
      if (!sourceContent) throw new Error("El texto de la publicación no tiene el formato esperado.");

      const heading = source.querySelector("h1");
      const articleTitle = heading?.textContent.trim() || item.title;
      title.textContent = articleTitle;
      document.title = `${articleTitle} | La Bitácora del Megaroad`;
      const description = source.querySelector('meta[name="description"]')?.content;
      if (description) document.querySelector('meta[name="description"]').content = description;
      const articleBody = sourceContent.cloneNode(true);
      articleBody.querySelectorAll("h1").forEach(node => {
        if (node.textContent.trim() === articleTitle) node.remove();
      });
      content.innerHTML = sanitize(articleBody.innerHTML, item.githubUrl);
      embedStandaloneYoutubeLinks(content);
      initImageGalleries(content);
    } catch (error) {
      title.textContent = "Publicación no disponible";
      status.textContent = error.message || "No se pudo cargar la publicación.";
      console.error(error);
    }
  }

  load();
})();
