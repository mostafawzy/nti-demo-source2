(() => {
  "use strict";
  if (document.querySelector('script[data-ask-nti-widget]')) return;
  if (document.getElementById("nti-chat-preview")) return;
  const script = document.createElement("script");
  script.src = "/ask-nti-widget.js?v=5";
  script.defer = true;
  script.dataset.askNtiWidget = "true";
  document.head.appendChild(script);
})();
