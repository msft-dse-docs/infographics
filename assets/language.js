(function start(script) {
  "use strict";

  if (document.readyState === "loading") {
    document.addEventListener("readystatechange", () => start(script), { once: true });
    return;
  }
  const key = "infographic-library.language";
  const english = document.documentElement.lang || "en";
  const locale = new URL(`es/${script.dataset.page}.json`, script.src);
  const attributes = ["aria-label", "aria-description", "title", "alt", "placeholder"];
  const skip = "script, style, noscript, template, pre, code, kbd, samp, [translate=no], #library-language";
  const common = {
    "Back": "Volver",
    "to Infographic Library": "a la biblioteca",
    "Back to Infographic Library": "Volver a la biblioteca de infografías",
    "Infographic disclaimer": "Aviso sobre la infografía",
    "This infographic is an educational summary and is not official product documentation.": "Esta infografía es un resumen educativo y no constituye documentación oficial del producto.",
    "For authoritative and up-to-date information, visit": "Para obtener información oficial y actualizada, consulta",
    "Valid as of {0}": "Vigente al {0}",
    "Content last validated on {0}": "Última validación del contenido: {0}"
  };
  const copy = {
    en: { blocked: "Your browser won’t save this preference.", note: "" },
    es: {
      blocked: "El navegador no guardará esta preferencia.",
      note: "Traducción asistida. Consulta la versión en inglés y las fuentes oficiales para confirmar detalles técnicos.",
      loading: "Cargando la traducción…",
      failed: "La traducción no está disponible en esta página. Se muestra la versión en inglés."
    }
  };

  let memory;
  let blocked = false;
  let applied = "en";
  let requested = "en";
  let loading = false;
  let failed = false;
  let dictionary, rules, pending;
  const originals = new WeakMap();
  const normalize = value => value.replace(/\s+/gu, " ").trim();
  const valid = value => value === "en" || value === "es";

  function preference() {
    try { return localStorage.getItem(key) || memory; }
    catch { blocked = true; return memory; }
  }

  function save(value) {
    memory = value;
    try { localStorage.setItem(key, value); }
    catch { blocked = true; }
  }

  const bar = document.createElement("div");
  bar.id = "library-language";
  bar.innerHTML = `
    <label for="library-language-choice"><span lang="en">Language</span> / <span lang="es">Idioma</span></label>
    <select id="library-language-choice">
      <option value="en" lang="en">English</option>
      <option value="es" lang="es">Español</option>
    </select>
    <span role="status" aria-live="polite"></span>`;
  const select = bar.querySelector("select");
  const status = bar.querySelector("[role=status]");
  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = new URL("language.css", script.src).href;
  document.head.append(stylesheet);
  document.body.prepend(bar);

  function statusText() {
    const message = requested === "es" && (loading ? copy.es.loading : failed ? copy.es.failed : copy.es.note);
    status.lang = requested;
    status.textContent = [message, blocked && copy[requested].blocked].filter(Boolean).join(" ");
  }

  function compile(table) {
    const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const keys = Object.keys(table).filter(text => /\{\d+\}/.test(text));
    dictionary = table;
    rules = keys.map(text => {
      const positions = [];
      const pattern = text.split(/(\{\d+\})/).map(piece => {
        const index = /^\{(\d+)\}$/.exec(piece);
        if (!index) return escape(piece);
        positions.push(Number(index[1]));
        return "(.+?)";
      }).join("");
      return [new RegExp(`^${pattern}$`, "u"), positions, table[text]];
    });
  }

  function translated(value) {
    const text = normalize(value);
    if (!text) return value;
    let result = Object.hasOwn(dictionary, text) ? dictionary[text] : undefined;
    if (result === undefined) {
      for (const [pattern, positions, template] of rules) {
        const match = pattern.exec(text);
        if (!match) continue;
        result = template.replace(/\{(\d+)\}/g, (token, index) => {
          const position = positions.indexOf(Number(index));
          if (position === -1) return token;
          const capture = match[position + 1];
          return Object.hasOwn(dictionary, capture) ? dictionary[capture] : capture;
        });
        break;
      }
    }
    return result === undefined || result === text ? value
      : value.replace(/\S[\s\S]*\S|\S/u, () => result);
  }

  function update(node, attribute) {
    const current = attribute ? node.getAttribute(attribute) : node.data;
    if (current === null) return;
    let records = originals.get(node);
    const previous = records?.get(attribute);
    const original = previous?.result === current ? previous.original : current;
    const result = applied === "es" ? translated(original) : original;
    if (result === current) return;
    if (applied === "es") {
      if (!records) originals.set(node, records = new Map());
      records.set(attribute, { original, result });
    } else {
      records?.delete(attribute);
    }
    if (attribute) node.setAttribute(attribute, result);
    else node.data = result;
  }

  function scan(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.parentElement && !node.parentElement.closest(skip)) update(node, null);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || node.closest(skip)) return;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: candidate => candidate.nodeType === Node.ELEMENT_NODE && candidate.matches(skip)
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    for (let item = node; item; item = walker.nextNode()) {
      if (item.nodeType === Node.TEXT_NODE) update(item, null);
      else attributes.forEach(attribute => update(item, attribute));
    }
  }

  const observer = new MutationObserver(changes => {
    for (const change of changes) {
      if (change.type === "attributes") {
        if (!change.target.closest(skip)) update(change.target, change.attributeName);
      } else if (change.type === "characterData") {
        scan(change.target);
      } else {
        change.addedNodes.forEach(scan);
      }
    }
  });

  function apply(value) {
    if (applied === value) return;
    applied = value;
    observer.disconnect();
    scan(document.body);
    const title = document.querySelector("title");
    if (title) scan(title);
    document.documentElement.lang = value === "es" ? "es-419" : english;
    if (value === "es") observer.observe(document.body, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: attributes
    });
    document.dispatchEvent(new CustomEvent("library-language-change", { detail: { language: value } }));
  }

  function load() {
    if (!pending) pending = fetch(locale).then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    }).then(entries => {
      if (!entries || typeof entries !== "object" || Array.isArray(entries)
          || Object.values(entries).some(value => typeof value !== "string")) {
        throw new Error("Invalid translation dictionary");
      }
      compile({ ...common, ...entries });
    }).catch(error => {
      pending = undefined;
      throw error;
    });
    return pending;
  }

  async function choose(value) {
    if (!valid(value)) value = "en";
    requested = value;
    select.value = value;
    failed = false;
    loading = value === "es" && !dictionary;
    statusText();
    if (value === "en") {
      apply("en");
      return;
    }
    try {
      if (!dictionary) await load();
      if (requested === "es") apply("es");
    } catch (error) {
      if (requested === "es") failed = true;
      console.warn("Infographic Spanish translation unavailable:", error.message);
    } finally {
      loading = false;
      statusText();
    }
  }

  select.addEventListener("change", () => {
    save(select.value);
    choose(select.value);
  });
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) {
      memory = undefined;
      choose(preference());
    }
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) choose(preference());
  });
  choose(preference());
})(document.currentScript);
