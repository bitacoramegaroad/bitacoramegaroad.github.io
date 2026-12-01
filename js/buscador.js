(() => {
  function initSearch() {
  const normalize = value => (value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").replace(/\s+/g, " ").trim();
  const groups = { franchise: "Franquicia" };
  const form = document.querySelector("#site-search-form");
  const input = document.querySelector("#search-query");
  const filters = Object.fromEntries(Object.keys(groups).map(key => [key, document.querySelector(`#filter-${key}`)]));
  const output = document.querySelector("#publication-list");
  const status = document.querySelector("#publication-feed-status");
  const clearButton = document.querySelector("#clear-search");
  if (!form || !input || !filters.franchise || !output || !status || !clearButton) return;
  let publications = [];
  let featuredPublicationId = "";
  const pageParams = new URLSearchParams(window.location.search);
  let activeMenuTag = pageParams.get("filterTag") || "";
  input.value = pageParams.get("q") || "";
  const initialFilters = { franchise: pageParams.get("filterFranchise") || "" };
  const itemValues = (item, key) => key === "franchise" || key === "franchises" ? (Array.isArray(item.franchises) ? item.franchises : item.franchises ? [item.franchises] : []) : Array.isArray(item[key]) ? item[key] : item[key] ? [item[key]] : [];
  const dateValue = value => {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value || "");
    return match ? `${match[3]}-${match[2]}-${match[1]}` : value || "";
  };
  const categoryValue = item => item.category || (Array.isArray(item.menuTags) ? item.menuTags[0] : item.menuTags) || "";

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  }
  const noteLink = item => `nota.html?id=${encodeURIComponent(item.id || "")}`;
  function fillFilters() {
    for (const [key, label] of Object.entries(groups)) {
      const values = [...new Set(publications.flatMap(item => itemValues(item, key)))].sort((a, b) => a.localeCompare(b, "es"));
      const emptyLabel = "Todas";
      filters[key].innerHTML = `<option value="">${emptyLabel}</option>${values.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join("")}`;
      filters[key].setAttribute("aria-label", label);
    }
  }
  function safeContentHtml(html, baseUrl) {
    const resolvedBase = new URL(baseUrl, document.baseURI).href;
    const fragmentDoc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
    const wrapper = fragmentDoc.body.firstElementChild;
    wrapper.querySelectorAll("script, style, iframe, object, embed, form, button, noscript").forEach(node => node.remove());
    wrapper.querySelectorAll("*").forEach(node => {
      [...node.attributes].forEach(attribute => {
        const name = attribute.name.toLowerCase();
        if (name.startsWith("on") || name === "style" || name === "srcset") node.removeAttribute(attribute.name);
        else if ((name === "href" || name === "src") && attribute.value) {
          if (/^\s*javascript:/i.test(attribute.value)) node.removeAttribute(attribute.name);
          else {
            try { node.setAttribute(attribute.name, new URL(attribute.value, resolvedBase).href); } catch { node.removeAttribute(attribute.name); }
          }
        }
      });
    });
    return wrapper.innerHTML;
  }
  function renderPublication(item) {
    const tags = [...itemValues(item, "franchises").map(tag => `Franquicia: ${tag}`), ...itemValues(item, "tags")].map(tag => `<span class="search-tag">${escapeHtml(tag)}</span>`).join("");
    const body = item.contentHtml || "";
    return `<article class="publication-entry"><h2><a href="${noteLink(item)}">${escapeHtml(item.title)}</a></h2><div class="post-body-mock publication-body document-content">${body}</div>${tags ? `<div class="search-tags">${tags}</div>` : ""}</article>`;
  }
  function renderPublicationCard(item) {
    return `<a class="publication-card" href="${noteLink(item)}" aria-label="Abrir nota: ${escapeHtml(item.title)}"><svg class="publication-card-insignia" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="M50 3 C49 27 41 47 15 70 C32 70 44 79 50 97 C56 79 68 70 85 70 C59 47 51 27 50 3 Z" /><path class="publication-card-insignia-gap" d="M50 3 V97" /></svg><span>${escapeHtml(item.title)}</span></a>`;
  }
  function renderFeaturedPublication(item, label = "") {
    const preview = item.previewHtml || "";
    const author = item.author ? `<p class="featured-publication-author"><strong>Autor:</strong> ${escapeHtml(item.author)}</p>` : "";
    const kicker = label ? `<p class="featured-publication-kicker">${escapeHtml(label)}</p>` : "";
    return `<article class="featured-publication">${kicker}<h2><a href="${noteLink(item)}">${escapeHtml(item.title)}</a></h2>${author}<p class="featured-publication-preview">${preview}</p><a class="featured-publication-more" href="${noteLink(item)}">Leer nota completa <span aria-hidden="true">›</span></a></article>`;
  }
  function render() {
    const query = normalize(input.value).split(/\s+/).filter(Boolean);
    const hasFilter = Object.values(filters).some(select => select.value);
    const isBrowsing = query.length || hasFilter || activeMenuTag;
    const orderedPublications = publications
      .map((item, index) => ({ item, index }))
      .sort((a, b) => dateValue(b.item.date).localeCompare(dateValue(a.item.date)) || b.index - a.index)
      .map(entry => entry.item);
    const matches = orderedPublications.filter(item => {
      if (filters.franchise.value && !itemValues(item, "franchise").includes(filters.franchise.value)) return false;
      if (activeMenuTag && normalize(categoryValue(item)) !== normalize(activeMenuTag)) return false;
      const haystack = normalize([item.title, item.text, item.author, categoryValue(item), ...itemValues(item, "franchises"), ...itemValues(item, "tags")].join(" "));
      return query.every(word => haystack.includes(word));
    });
    const published = orderedPublications.filter(item => item.githubUrl);
    const latest = published[0];
    const visible = isBrowsing ? matches : (latest ? [latest] : []);
    const homepageFeatured = !isBrowsing
      ? published.find(item => item.id === featuredPublicationId && item.id !== latest?.id)
      : null;
    const olderPublications = !isBrowsing
      ? published.filter(item => item.id !== latest?.id && item.id !== homepageFeatured?.id).slice(0, 4)
      : [];
    output.classList.toggle("publication-catalog-list", Boolean(isBrowsing));
    output.classList.toggle("publication-home-preview", !isBrowsing);
    output.innerHTML = visible.length
      ? (isBrowsing
          ? visible.map(renderPublicationCard).join("")
          : [
              homepageFeatured ? renderFeaturedPublication(homepageFeatured, "Nota destacada") : "",
              renderFeaturedPublication(latest),
              olderPublications.length
                ? `<section class="previous-publications" aria-label="Publicaciones anteriores"><h2>Publicaciones anteriores</h2><div class="publication-home-list">${olderPublications.map(renderPublicationCard).join("")}</div></section>`
                : ""
            ].join(""))
      : '<p class="search-empty">No encontramos publicaciones con esos términos y etiquetas.</p>';
    if (isBrowsing) {
      status.textContent = `${visible.length} ${visible.length === 1 ? "publicación encontrada" : "publicaciones encontradas"}`;
      clearButton.hidden = false;
    } else {
      status.textContent = visible.length ? "Última publicación" : "Todavía no hay publicaciones.";
      clearButton.hidden = true;
    }
  }
  document.querySelectorAll(".sidebar-mock-list a[data-filter-tag]").forEach(link => {
    link.addEventListener("click", event => {
      event.preventDefault();
      activeMenuTag = link.dataset.filterTag || "";
      input.value = "";
      render();
      document.querySelectorAll(".sidebar-mock-list .menu-item.active").forEach(item => {
        item.classList.remove("active");
        const button = item.querySelector(":scope > .menu-header");
        if (button) button.setAttribute("aria-expanded", "false");
      });
      document.querySelector("#publication-feed").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
  clearButton.addEventListener("click", () => {
    input.value = ""; Object.values(filters).forEach(select => select.value = ""); activeMenuTag = ""; render();
  });
  async function load() {
    try {
      const catalogUrl = new URL("data/publicaciones.json", document.baseURI);
      catalogUrl.searchParams.set("_", Date.now().toString());
      const catalogController = new AbortController();
      const catalogTimeout = setTimeout(() => catalogController.abort(), 10000);
      let response;
      let catalog;
      try {
        response = await fetch(catalogUrl, { cache: "no-store", signal: catalogController.signal });
        if (!response.ok) throw new Error("No se pudo cargar el catálogo.");
      catalog = await response.json();
      } finally {
        clearTimeout(catalogTimeout);
      }
      publications = Array.isArray(catalog) ? catalog : (Array.isArray(catalog.publications) ? catalog.publications : []);
      featuredPublicationId = Array.isArray(catalog) ? "" : (catalog.featured || "");
      fillFilters();
      for (const [key, value] of Object.entries(initialFilters)) {
        if (value && [...filters[key].options].some(option => option.value === value)) filters[key].value = value;
      }
      render();

      await Promise.allSettled(publications.map(async item => {
        try {
          const contentUrl = item.githubUrl;
          if (!contentUrl) return;
          const articleController = new AbortController();
          const articleTimeout = setTimeout(() => articleController.abort(), 10000);
          let page;
          let pageText;
          try {
            page = await fetch(contentUrl, { cache: "no-cache", signal: articleController.signal });
            if (!page.ok) return;
            pageText = await page.text();
          } finally {
            clearTimeout(articleTimeout);
          }
          const source = new DOMParser().parseFromString(pageText, "text/html");
          const content = source.querySelector(".document-content") || source.querySelector("main") || source.body;
          item.text = [...content.querySelectorAll("h1, h2, h3, h4, p, li, blockquote")].map(node => node.textContent).join(" ").replace(/\s+/g, " ").trim();
          const displayContent = content.cloneNode(true);
          displayContent.querySelectorAll(".article-tags, .document-kicker, .document-author").forEach(node => node.remove());
          [...displayContent.querySelectorAll("p")].filter(node => /^Autor\s*:/i.test(node.textContent.trim())).forEach(node => node.remove());
          const firstHeading = displayContent.querySelector("h1");
          if (firstHeading && normalize(firstHeading.textContent) === normalize(item.title)) firstHeading.remove();
          item.contentHtml = safeContentHtml(displayContent.innerHTML, contentUrl);
          item.previewHtml = safeContentHtml([...displayContent.querySelectorAll("p")].map(node => node.innerHTML).join(" "), contentUrl);
        } catch { item.text = ""; }
      }));
      render();
    } catch (error) {
      status.textContent = error.name === "AbortError" ? "El catálogo tardó demasiado en responder. Recargá la página para intentar de nuevo." : "No se pudo cargar el catálogo de publicaciones.";
    }
  }
  form.addEventListener("submit", event => { event.preventDefault(); render(); });
  input.addEventListener("input", render);
  Object.values(filters).forEach(select => select.addEventListener("change", render));
  fillFilters();
  load();
  }

  if (document.querySelector("#site-search-form")) initSearch();
  else window.addEventListener("site-shell:loaded", initSearch, { once: true });
})();
