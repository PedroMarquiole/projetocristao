// Giro do óculos no topo da Home: passa pelas fotos (lado, frente, outro lado) e pode ser arrastado.
(function () {
  var st = document.getElementById('giro');
  if (!st) return;
  var views = st.querySelectorAll('.view');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var pos = 1, dir = 1, timer = null, pausedUntil = 0;

  function show(k) {
    pos = Math.max(0, Math.min(views.length - 1, k));
    for (var i = 0; i < views.length; i++) views[i].classList.toggle('is-on', i === pos);
  }
  function step() {
    if (Date.now() < pausedUntil || document.hidden) return;
    if (pos + dir < 0 || pos + dir > views.length - 1) dir = -dir;
    show(pos + dir);
  }
  if (!reduce) timer = setInterval(step, 2400);

  var startX = null;
  st.addEventListener('pointerdown', function (e) {
    startX = e.clientX;
    st.classList.add('is-grabbing');
    if (st.setPointerCapture) st.setPointerCapture(e.pointerId);
  });
  st.addEventListener('pointermove', function (e) {
    if (startX === null) return;
    var dx = e.clientX - startX;
    if (Math.abs(dx) > 48) {
      show(pos + (dx < 0 ? 1 : -1));
      startX = e.clientX;
      pausedUntil = Date.now() + 5000;
    }
  });
  function end() { startX = null; st.classList.remove('is-grabbing'); }
  st.addEventListener('pointerup', end);
  st.addEventListener('pointercancel', end);
})();
