/* global window, document, location */
/*
 * Before Siena's code runs: if it cannot load (no connection, or a Wi‑Fi that
 * dropped halfway through an update), say so instead of a blank screen, with a
 * way to try again. Its own file because the security policy forbids inline
 * scripts. It disappears as soon as the app shows.
 */
(function () {
  var box = null;
  function mounted() {
    var root = document.getElementById('root');
    return !!(root && root.children.length);
  }
  function hide() {
    if (box && box.parentNode) box.parentNode.removeChild(box);
    box = null;
  }
  function show() {
    if (box || mounted() || !document.body) return;
    var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    var offline = navigator.onLine === false;
    box = document.createElement('div');
    box.setAttribute('role', 'alert');
    box.style.cssText =
      'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:32px;text-align:center;z-index:9999;' +
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:' + (dark ? '#0B0D0E' : '#F7F5F0') + ';color:' + (dark ? '#F2F2F0' : '#1D2022');
    var title = document.createElement('div');
    title.style.cssText = 'font-size:22px;font-weight:700';
    title.textContent = offline ? 'Sin conexión' : 'Siena está tardando en abrir';
    var text = document.createElement('div');
    text.style.cssText = 'font-size:15px;line-height:1.4;max-width:320px;opacity:.7';
    text.textContent = offline
      ? 'Revisa tu Wi‑Fi o tus datos móviles. Tus datos siguen guardados en este dispositivo; Siena se abrirá al volver la conexión.'
      : 'Puede ser la conexión. Tus datos siguen guardados en este dispositivo.';
    var button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Reintentar';
    button.style.cssText =
      'margin-top:8px;border:0;border-radius:14px;padding:14px 28px;font-size:16px;font-weight:600;cursor:pointer;background:' + (dark ? '#AFFF2F' : '#A7DF00') + ';color:#1D2022';
    button.onclick = function () {
      location.reload();
    };
    box.appendChild(title);
    box.appendChild(text);
    box.appendChild(button);
    document.body.appendChild(box);
  }
  // A script of the app that could not be downloaded.
  window.addEventListener(
    'error',
    function (e) {
      var t = e.target;
      if (t && t.tagName === 'SCRIPT') setTimeout(show, 300);
    },
    true,
  );
  // Nothing on screen after a while.
  setTimeout(show, navigator.onLine === false ? 1500 : 8000);
  // The connection comes back while waiting: try again by itself.
  window.addEventListener('online', function () {
    if (box) location.reload();
  });
  // The app showed after all.
  var watch = setInterval(function () {
    if (mounted()) {
      hide();
      clearInterval(watch);
    }
  }, 500);
})();
