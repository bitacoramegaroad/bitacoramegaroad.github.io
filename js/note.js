(() => {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id");
  const title = document.querySelector("#note-title");
  const content = document.querySelector("#note-content");
  const status = document.querySelector("#note-status");

  function sanitize(html, baseUrl) {
    const documentFragment = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
    const wrapper = documentFragment.body.firstElementChild;
    wrapper.querySelectorAll("iframe").forEach(frame => {
      try {
        const url = new URL(frame.getAttribute("src") || "", baseUrl);
        const drivePreview = url.protocol === "https:" && url.hostname.toLowerCase() === "drive.google.com" &&
          /^\/file\/d\/[A-Za-z0-9_-]+\/preview\/?$/.test(url.pathname);
        if (!drivePreview) {
          frame.remove();
          return;
        }
        [...frame.attributes].forEach(attribute => {
          if (!["src", "title", "loading", "referrerpolicy", "allowfullscreen", "style"].includes(attribute.name.toLowerCase())) {
            frame.removeAttribute(attribute.name);
          }
        });
        frame.setAttribute("src", url.href);
      } catch {
        frame.remove();
      }
    });
    wrapper.querySelectorAll("script, style, object, embed, form, button, noscript").forEach(node => node.remove());
    wrapper.querySelectorAll("*").forEach(node => {
      [...node.attributes].forEach(attribute => {
        const name = attribute.name.toLowerCase();
        if (name.startsWith("on") || name === "srcset") {
          node.removeAttribute(attribute.name);
          return;
        }
        if (name === "style") {
          const allowedValues = {
            width: new Set(["100%", "56px"]),
            height: new Set(["700px", "100%", "48px"]),
            border: new Set(["0"]),
            display: new Set(["block"]),
            position: new Set(["relative", "absolute"]),
            top: new Set(["0"]),
            right: new Set(["0"]),
            "z-index": new Set(["2"]),
            background: new Set(["transparent"]),
            "font-size": new Set([".85em"]),
            "font-style": new Set(["italic"]),
            "text-align": new Set(["center"]),
            margin: new Set(["0 auto", "1.5em auto"]),
            "margin-top": new Set([".4em"])
          };
          const safeStyle = attribute.value.split(";").map(rule => {
            const separator = rule.indexOf(":");
            if (separator < 0) return "";
            const property = rule.slice(0, separator).trim().toLowerCase();
            const value = rule.slice(separator + 1).trim().toLowerCase();
            return allowedValues[property]?.has(value) ? `${property}:${value}` : "";
          }).filter(Boolean).join(";");
          if (safeStyle) node.setAttribute("style", safeStyle);
          else node.removeAttribute("style");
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
    const youtubeHosts = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"]);
    let videoId = "";
    if (host === "youtu.be") {
      videoId = url.pathname.split("/").filter(Boolean)[0] || "";
    } else if (youtubeHosts.has(host)) {
      if (url.pathname === "/watch") videoId = url.searchParams.get("v") || "";
      else if (/^\/(?:shorts|embed|live)\//.test(url.pathname)) videoId = url.pathname.split("/")[2] || "";
      else if (url.pathname === "/playlist") {
        const listId = url.searchParams.get("list") || "";
        return /^[A-Za-z0-9_-]{6,}$/.test(listId)
          ? `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(listId)}`
          : "";
      }
    } else {
      return "";
    }

    return /^[A-Za-z0-9_-]{6,}$/.test(videoId)
      ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`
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

  async function load() {
    try {
      if (!id) throw new Error("No se indicó qué publicación mostrar.");
      const catalogUrl = new URL("data/publicaciones.json", document.baseURI);
      catalogUrl.searchParams.set("_", Date.now().toString());
      const catalogResponse = await fetch(catalogUrl, { cache: "no-store" });
      if (!catalogResponse.ok) throw new Error("No se pudo cargar el catálogo.");
      const catalogData = await catalogResponse.json();
      const catalog = Array.isArray(catalogData)
        ? catalogData
        : (Array.isArray(catalogData.publications) ? catalogData.publications : []);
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
    } catch (error) {
      title.textContent = "Publicación no disponible";
      status.textContent = error.message || "No se pudo cargar la publicación.";
      console.error(error);
    }
  }

  load();
})();
