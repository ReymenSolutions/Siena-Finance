/* global window, document, location */
/*
 * Before Siena's code runs: if it cannot load (no connection, or a Wi‑Fi that
 * dropped halfway through an update), say so instead of a blank screen, with a
 * way to try again. A slow connection is not a failure: it shows a spinner
 * while the code keeps downloading, and offers «Reintentar» only much later.
 * Its own file because the security policy forbids inline scripts. It
 * disappears as soon as the app shows.
 */
(function () {
  var RETRY_KEY = 'siena.boot.retry';
  var box = null;
  var state = null; // 'loading' | 'slow' | 'failed'
  var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  var fg = dark ? '#F2F2F0' : '#1D2022';
  var accent = dark ? '#AFFF2F' : '#A7DF00';
  var accentInk = dark ? '#AFFF2F' : '#587300';

  function mounted() {
    var root = document.getElementById('root');
    return !!(root && root.children.length);
  }
  function hide() {
    if (box && box.parentNode) box.parentNode.removeChild(box);
    box = null;
    state = null;
  }
  function spinner(size, color) {
    var s = document.createElement('div');
    s.setAttribute('aria-hidden', 'true');
    s.style.cssText =
      'width:' + size + 'px;height:' + size + 'px;border-radius:50%;border:3px solid ' + color + ';border-right-color:transparent;animation:siena-spin .8s linear infinite;flex:none';
    return s;
  }
  function retry(button) {
    // The button turns into a spinning wheel while Siena tries again.
    button.disabled = true;
    button.textContent = '';
    button.style.cursor = 'default';
    button.style.display = 'flex';
    button.style.alignItems = 'center';
    button.style.gap = '10px';
    button.appendChild(spinner(18, '#1D2022'));
    button.appendChild(document.createTextNode('Reintentando…'));
    try {
      sessionStorage.setItem(RETRY_KEY, '1');
    } catch {
      // Private mode: the next load just starts without the spinner.
    }
    // A moment so the wheel is seen, then load again.
    setTimeout(function () {
      location.reload();
    }, 400);
  }
  function render(next) {
    if (mounted() || !document.body) return;
    if (state === 'failed' && next !== 'failed') return;
    state = next;
    if (!document.getElementById('siena-boot-style')) {
      var style = document.createElement('style');
      style.id = 'siena-boot-style';
      style.textContent = '@keyframes siena-spin{to{transform:rotate(360deg)}}';
      document.head.appendChild(style);
    }
    if (!box) {
      box = document.createElement('div');
      box.setAttribute('role', 'alert');
      box.style.cssText =
        'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:32px;text-align:center;z-index:9999;' +
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:' + (dark ? '#0B0D0E' : '#F7F5F0') + ';color:' + fg;
      document.body.appendChild(box);
    }
    box.textContent = '';
    var offline = navigator.onLine === false;
    var title = document.createElement('div');
    title.style.cssText = 'font-size:22px;font-weight:700';
    var text = document.createElement('div');
    text.style.cssText = 'font-size:15px;line-height:1.4;max-width:320px;opacity:.7';
    if (next === 'failed') {
      title.textContent = offline ? 'Sin conexión' : 'No se pudo abrir Siena';
      text.textContent = offline
        ? 'Revisa tu Wi‑Fi o tus datos móviles. Tus datos siguen guardados en este dispositivo; Siena se abrirá al volver la conexión.'
        : 'Se cortó la conexión mientras cargaba. Tus datos siguen guardados en este dispositivo.';
    } else {
      box.appendChild(spinner(28, accentInk));
      title.textContent = next === 'loading' ? 'Reintentando…' : 'Siena está tardando en abrir';
      text.textContent =
        next === 'loading' ? 'Cargando Siena. Tus datos siguen guardados en este dispositivo.' : 'Tu conexión está lenta; sigue cargando. Tus datos siguen guardados en este dispositivo.';
    }
    box.appendChild(title);
    box.appendChild(text);
    if (next !== 'loading') {
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Reintentar';
      button.style.cssText =
        'margin-top:8px;border:0;border-radius:14px;padding:14px 28px;font-size:16px;font-weight:600;cursor:pointer;background:' + accent + ';color:#1D2022';
      button.onclick = function () {
        retry(button);
      };
      box.appendChild(button);
    }
  }

  // Coming back from «Reintentar»: the wheel keeps turning until Siena opens.
  var retrying = false;
  try {
    retrying = sessionStorage.getItem(RETRY_KEY) === '1';
    sessionStorage.removeItem(RETRY_KEY);
  } catch {
    retrying = false;
  }
  if (retrying) {
    if (document.body) render('loading');
    else document.addEventListener('DOMContentLoaded', function () { render('loading'); });
  }

  // A script of the app that could not be downloaded: that is a real failure.
  window.addEventListener(
    'error',
    function (e) {
      var t = e.target;
      if (t && t.tagName === 'SCRIPT') setTimeout(function () { render('failed'); }, 300);
    },
    true,
  );
  // Offline from the start: say so quickly.
  setTimeout(function () {
    if (navigator.onLine === false) render('failed');
  }, 1500);
  // Still loading after a while: a spinner (it keeps loading), and only later the option to retry.
  setTimeout(function () {
    if (!state || state === 'loading') render(state === 'loading' ? 'loading' : 'slow');
  }, 10000);
  setTimeout(function () {
    if (state === 'loading') render('slow');
  }, 25000);
  // The connection comes back after a failure: try again by itself.
  window.addEventListener('online', function () {
    if (state === 'failed') location.reload();
  });
  // The app showed after all.
  var watch = setInterval(function () {
    if (mounted()) {
      hide();
      clearInterval(watch);
    }
  }, 300);
})();
