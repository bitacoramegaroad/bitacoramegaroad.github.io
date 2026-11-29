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

  async function load() {
    try {
      if (!id) throw new Error("No se indicó qué publicación mostrar.");
      const catalogUrl = new URL("data/publicaciones.json", document.baseURI);
      catalogUrl.searchParams.set("_", Date.now().toString());
      const catalogResponse = await fetch(catalogUrl, { cache: "no-store" });
      if (!catalogResponse.ok) throw new Error("No se pudo cargar el catálogo.");
      const catalog = await catalogResponse.json();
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
    } catch (error) {
      title.textContent = "Publicación no disponible";
      status.textContent = error.message || "No se pudo cargar la publicación.";
      console.error(error);
    }
  }

  load();
})();
