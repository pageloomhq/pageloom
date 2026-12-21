// Pageloom embedded editor loader (adr/0194). On the partner's page:
//   const editor = Pageloom.mount(document.getElementById('editor'), {
//     url,                                  // the `url` of POST /v1/workspaces/:w/embed-sessions
//     onReady() {}, onSaved({ revision }) {}, onError({ code }) {},
//   });
//   editor.setToken(newToken);               // a new session's token, before the old one expires
//   editor.destroy();
// Make embed sessions on your server: the API key that makes them never belongs in a browser.
(() => {
  function mount(element, options) {
    const url = new URL(options.url);
    const frame = document.createElement('iframe');
    frame.src = url.href;
    frame.title = options.title || 'Template editor';
    frame.style.cssText = 'border:0;width:100%;height:100%';
    frame.allow = 'clipboard-read; clipboard-write';
    element.appendChild(frame);
    const onMessage = (event) => {
      if (event.origin !== url.origin || event.source !== frame.contentWindow) return;
      const data = event.data || {};
      if (data.type === 'pageloom:ready') options.onReady?.(data);
      else if (data.type === 'pageloom:saved') options.onSaved?.(data);
      else if (data.type === 'pageloom:error') options.onError?.(data);
    };
    window.addEventListener('message', onMessage);
    return {
      frame,
      setToken(token) {
        frame.contentWindow?.postMessage({ type: 'pageloom:token', token }, url.origin);
      },
      destroy() {
        window.removeEventListener('message', onMessage);
        frame.remove();
      },
    };
  }
  window.Pageloom = Object.assign(window.Pageloom || {}, { mount });
})();
