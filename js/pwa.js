/* ConvoLab · PWA: registro del service worker, aviso de actualización e instalación */
(function () {
  'use strict';

  /* ---- Botón "Instalar" ---- */
  var deferred = null;
  var btn = document.getElementById('installBtn');
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    if (btn) btn.classList.remove('d-none');
  });
  if (btn) {
    btn.addEventListener('click', function () {
      if (!deferred) return;
      deferred.prompt();
      deferred.userChoice.finally(function () { deferred = null; btn.classList.add('d-none'); });
    });
  }
  window.addEventListener('appinstalled', function () { if (btn) btn.classList.add('d-none'); });

  /* ---- Service worker ---- */
  if (!('serviceWorker' in navigator)) return;

  function showUpdate(worker) {
    if (document.getElementById('swToast')) return;
    var t = document.createElement('div');
    t.id = 'swToast';
    t.className = 'sw-toast';
    t.setAttribute('role', 'status');
    t.innerHTML = '<span>Hay una nueva versión de ConvoLab.</span><button type="button" class="btn btn-sm btn-primary">Actualizar</button>';
    t.querySelector('button').addEventListener('click', function () { worker.postMessage('SKIP_WAITING'); });
    document.body.appendChild(t);
  }

  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
      reg.addEventListener('updatefound', function () {
        var nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', function () {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate(nw);
        });
      });
    }).catch(function (err) { console.warn('SW no registrado:', err); });

    var reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (reloading || !document.getElementById('swToast')) return;
      reloading = true;
      location.reload();
    });
  });
})();
