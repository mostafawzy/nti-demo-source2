(() => {
  const key = "nti-demo-widget";
  const script = document.currentScript;
  const params = new URLSearchParams(location.search);
  const requested = params.get("chatbot");
  if (requested) {
    try {
      const url = new URL(requested);
      if (url.protocol === "https:") sessionStorage.setItem(key, url.href);
    } catch {
      // Leave the existing widget configuration available.
    }
  }
  if (params.get("chatbot") === "") sessionStorage.removeItem(key);

  let routes;
  window.NTIDemo = {
    async resolveLink(value) {
      const url = new URL(value, "https://www.nti.sci.eg");
      if (!["https:", "http:"].includes(url.protocol)) throw new Error("Unsupported link protocol");
      if (!["www.nti.sci.eg", "nti.sci.eg"].includes(url.hostname)) return url.href;
      routes ??= fetch(new URL("/nti-routes.json", script.src)).then(response => {
        if (!response.ok) throw new Error("Demo routes unavailable");
        return response.json();
      });
      const query = new URLSearchParams(url.search);
      query.sort();
      const path = url.pathname.endsWith(".php") && query.size ? url.pathname + "?" + query : url.pathname;
      const known = await routes.catch(() => ({}));
      const mapped = known[path] ?? known[path + "/"];
      const original = new URL("https://www.nti.sci.eg");
      original.pathname = url.pathname;
      original.search = url.search;
      original.hash = url.hash;
      return typeof mapped === "string" && mapped.startsWith("/") && !mapped.startsWith("//")
        ? new URL(url.pathname + url.search + url.hash, script.src).href
        : original.href;
    }
  };

  document.addEventListener("click", event => {
    const card = event.target.closest(".courseLinks a[data-target]");
    if (card && card.dataset.target !== "0") {
      sessionStorage.setItem("nti-demo-selected-track", card.querySelector("div")?.textContent.trim() || card.dataset.target);
    }
  });

  window.addEventListener("submit", event => {
    if (event.target instanceof HTMLFormElement && !event.target.hasAttribute("data-demo-form") && !["/demo-tools", "/demo-tools.html"].includes(location.pathname)) {
      event.preventDefault();
      alert("Form submission is disabled on the private NTI demo. Use the official site to submit.");
    }
  }, true);

  const widget = sessionStorage.getItem(key);
  if (!widget) return;
  const controls = document.createElement("div");
  const shadow = controls.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { position:fixed; right:108px; bottom:16px; z-index:2147483000; font:16px system-ui; }
      button { display:block; margin-left:auto; border:0; background:#103766; color:white; padding:12px 18px; border-radius:24px; cursor:pointer }
      section { margin-bottom:8px; width:min(390px,calc(100vw - 124px)); height:min(570px,calc(100dvh - 90px)); background:white; border:1px solid #bac6d0; border-radius:14px; overflow:hidden; box-shadow:0 12px 40px #0003 }
      iframe { width:100%; height:100%; border:0 }
    </style>
    <section hidden></section><button type="button" aria-expanded="false">Chat</button>
  `;
  const panel = shadow.querySelector("section");
  const button = shadow.querySelector("button");
  button.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    button.textContent = panel.hidden ? "Chat" : "Close chat";
    button.setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden && !panel.firstChild) {
      const frame = document.createElement("iframe");
      frame.title = "NTI chatbot";
      frame.allow = "microphone; autoplay";
      frame.src = widget;
      panel.append(frame);
    }
  });
  document.body.append(controls);
})();
