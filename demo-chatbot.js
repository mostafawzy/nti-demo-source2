(() => {
  "use strict";
  const script = document.currentScript;
  const pageUrl = new URL("/chatbot.html", script.src);
  const root = document.createElement("div");
  const shadow = root.attachShadow({mode:"open"});
  shadow.innerHTML = `
    <style>
      :host{position:fixed;right:24px;bottom:22px;z-index:2147483000;font-family:Arial,Tahoma,sans-serif}
      button{cursor:pointer;font:inherit}
      .launcher{width:60px;height:60px;border:0;border-radius:50%;background:#f2f3f5;color:#0c4c7d;box-shadow:0 5px 20px #17324a35;font-size:26px}
      .panel{position:absolute;right:0;bottom:74px;width:min(390px,calc(100vw - 28px));height:min(590px,calc(100dvh - 110px));background:#fff;border:1px solid #d6e1eb;border-radius:16px;overflow:hidden;box-shadow:0 12px 38px #17324a35}
      .panel[hidden]{display:none}
      iframe{width:100%;height:100%;border:0}
      @media(max-width:600px){:host{right:12px;bottom:12px}.panel{right:auto;left:0;bottom:72px;width:min(370px,calc(100vw - 24px));height:min(570px,calc(100dvh - 100px))}}
    </style>
    <section class="panel" hidden><iframe title="Ask NTI chatbot" allow="microphone"></iframe></section>
    <button class="launcher" type="button" aria-label="Open Ask NTI chatbot" aria-expanded="false">✦</button>`;
  const panel=shadow.querySelector(".panel"), button=shadow.querySelector(".launcher"), frame=shadow.querySelector("iframe");
  button.addEventListener("click",()=>{
    const open=panel.hidden; panel.hidden=!open; button.setAttribute("aria-expanded",String(open));
    button.textContent=open?"×":"✦"; button.setAttribute("aria-label",open?"Close Ask NTI chatbot":"Open Ask NTI chatbot");
    if(open&&!frame.src) frame.src=pageUrl.href;
  });
  document.body.append(root);
})();