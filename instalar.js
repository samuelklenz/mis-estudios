/* Ayuda para instalar la app en el móvil u ordenador.
   - Registra un service worker sencillo (necesario para que el navegador ofrezca "Instalar").
   - Si la página se abre con ?instalar=1 (desde la página de apps), muestra un aviso
     con un botón "Instalar" o, en iPhone, los pasos para añadirla a la pantalla de inicio. */
(function () {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }

  var aviso = null;
  var promptGuardado = null;

  var yaInstalada = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  var pideInstalar = /[?&]instalar=1/.test(location.search);

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    promptGuardado = e;
    var b = document.getElementById('inst-btn');
    if (b) { b.disabled = false; b.textContent = 'Instalar'; }
  });

  window.addEventListener('appinstalled', function () {
    if (aviso) {
      aviso.querySelector('.inst-txt').textContent = '¡Instalada! Ya la tienes en tu pantalla de inicio.';
      var b = document.getElementById('inst-btn'); if (b) b.style.display = 'none';
    }
  });

  if (yaInstalada || !pideInstalar) return;

  var ua = navigator.userAgent;
  var esIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var nombre = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  nombre = nombre ? nombre.content : document.title;
  var icono = document.querySelector('link[rel="apple-touch-icon"]');
  icono = icono ? icono.getAttribute('href') : '';

  function mostrar() {
    var css = document.createElement('style');
    css.textContent =
      '#inst-fondo{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99999;display:flex;align-items:flex-end;justify-content:center;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}' +
      '#inst-caja{background:#fff;color:#222;width:100%;max-width:420px;border-radius:22px 22px 0 0;padding:22px 22px 28px;text-align:center;box-shadow:0 -8px 30px rgba(0,0,0,.3)}' +
      '#inst-caja img{width:76px;height:76px;border-radius:18px;box-shadow:0 4px 14px rgba(0,0,0,.25)}' +
      '#inst-caja h2{margin:12px 0 6px;font-size:20px}' +
      '#inst-caja .inst-txt{margin:0 0 16px;font-size:15px;line-height:1.45;color:#444}' +
      '#inst-btn{width:100%;padding:14px;border:0;border-radius:14px;background:#1a73e8;color:#fff;font-size:17px;font-weight:700}' +
      '#inst-btn:disabled{background:#9bb7e0}' +
      '#inst-no{margin-top:10px;background:none;border:0;color:#666;font-size:15px;padding:8px}';
    document.head.appendChild(css);

    aviso = document.createElement('div');
    aviso.id = 'inst-fondo';
    var texto, boton = '';
    if (esIOS) {
      texto = 'En iPhone: toca el botón <b>Compartir</b> <span style="font-size:18px">⬆️</span> de abajo y elige <b>“Añadir a pantalla de inicio”</b>.';
    } else {
      texto = 'Toca el botón para añadirla a tu pantalla de inicio como una app más.';
      boton = '<button id="inst-btn" disabled>Preparando…</button>';
    }
    aviso.innerHTML =
      '<div id="inst-caja">' + (icono ? '<img src="' + icono + '" alt="">' : '') +
      '<h2>Instalar ' + nombre + '</h2><p class="inst-txt">' + texto + '</p>' + boton +
      '<button id="inst-no">Ahora no</button></div>';
    document.body.appendChild(aviso);

    var b = document.getElementById('inst-btn');
    if (b) {
      if (promptGuardado) { b.disabled = false; b.textContent = 'Instalar'; }
      b.onclick = function () {
        if (!promptGuardado) return;
        promptGuardado.prompt();
        promptGuardado.userChoice.then(function (r) {
          promptGuardado = null;
          if (r.outcome !== 'accepted') cerrar();
        });
      };
      // Si en unos segundos el navegador no lo ofrece, damos los pasos manuales.
      setTimeout(function () {
        if (!promptGuardado && b.disabled) {
          b.style.display = 'none';
          aviso.querySelector('.inst-txt').innerHTML =
            'Abre el menú del navegador (<b>⋮</b>) y elige <b>“Instalar app”</b> o <b>“Añadir a pantalla de inicio”</b>.';
        }
      }, 4000);
    }
    document.getElementById('inst-no').onclick = cerrar;
  }

  function cerrar() {
    if (aviso) aviso.remove();
    aviso = null;
    history.replaceState(null, '', location.pathname + location.hash);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mostrar);
  else mostrar();
})();
