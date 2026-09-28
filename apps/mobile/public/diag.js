/* global document, window */
// Siena diagnostics page: no database access, only what the browser supports,
// the files of the local storage (names and sizes) and the timeline Siena kept.
(function () {
  const $ = (id) => document.getElementById(id);
  let growable = false;
  try {
    growable = new SharedArrayBuffer(8, { maxByteLength: 16 }).growable === true;
  } catch {
    growable = false;
  }
  $('env').textContent = [
    `Hora: ${new Date().toLocaleString('es-MX')}`,
    `Navegador: ${navigator.userAgent}`,
    `Aislamiento (necesario para la base): ${window.crossOriginIsolated}`,
    `SharedArrayBuffer: ${typeof SharedArrayBuffer !== 'undefined'} · crece: ${growable}`,
    `Atomics.pause: ${typeof Atomics !== 'undefined' && typeof Atomics.pause === 'function'}`,
    `OPFS: ${!!(navigator.storage && navigator.storage.getDirectory)}`,
    `Instalada en inicio: ${window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true}`,
    `Service worker: ${!!(navigator.serviceWorker && navigator.serviceWorker.controller)}`,
  ].join('\n');

  (async () => {
    try {
      const lines = [];
      if (navigator.storage && navigator.storage.estimate) {
        const e = await navigator.storage.estimate();
        lines.push(`Espacio usado: ${Math.round((e.usage || 0) / 1024)} KB de ${Math.round((e.quota || 0) / 1048576)} MB`);
      }
      const root = await navigator.storage.getDirectory();
      let count = 0;
      for await (const [name, handle] of root.entries()) {
        if (handle.kind === 'directory') {
          const files = [];
          for await (const [n, h] of handle.entries()) {
            if (h.kind !== 'file') continue;
            count++;
            let size = '?';
            try {
              size = `${(await h.getFile()).size} B`;
            } catch (e) {
              size = `en uso (${e.name})`;
            }
            files.push(`  ${n}  ${size}`);
          }
          lines.push(`${name}/ (${files.length} archivos)`, ...files);
        } else {
          lines.push(name);
        }
      }
      lines.push(`Total: ${count} archivos`);
      $('opfs').textContent = lines.join('\n');
    } catch (e) {
      $('opfs').textContent = `No se pudo leer: ${e.name}: ${e.message}`;
    }
  })();

  const render = () => {
    let list = [];
    try {
      list = JSON.parse(localStorage.getItem('siena.diag') || '[]');
    } catch {
      list = [];
    }
    $('log').textContent = list.length
      ? list
          .slice()
          .reverse()
          .map((x) => `${new Date(x.t).toLocaleTimeString('es-MX')}  ${x.e}`)
          .join('\n')
      : 'Sin registros todavía.';
  };
  render();
  $('clear').addEventListener('click', () => {
    localStorage.removeItem('siena.diag');
    render();
  });
  $('open').addEventListener('click', () => window.location.assign('/'));
})();
