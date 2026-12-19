// Óculos 3D do topo da Home da Loop Ótica (three.js, gerado em um único arquivo com esbuild).
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, Shape, Path, ExtrudeGeometry,
  ShapeGeometry, BoxGeometry, PlaneGeometry, MeshPhysicalMaterial, MeshBasicMaterial,
  DirectionalLight, PMREMGenerator, CanvasTexture, DoubleSide, Color, Float32BufferAttribute,
  ACESFilmicToneMapping, SRGBColorSpace
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

(function () {
  var stage = document.getElementById('stage3d');
  if (!stage) return;

  var renderer;
  try {
    var test = document.createElement('canvas');
    if (!test.getContext('webgl2')) return;
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch (e) { return; }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0xffffff, 0);
  var canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  stage.appendChild(canvas);

  var scene = new Scene();
  var pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  var key = new DirectionalLight(0xffffff, 1.6);
  key.position.set(3, 6, 8);
  scene.add(key);

  var camera = new PerspectiveCamera(20, 1, 0.1, 100);

  // ---------- modelo ----------
  var A = 1.0, B = 0.8, W = 0.14, CX = 1.2;

  function lensPoints(a, b, n, taper, N) {
    var pts = [];
    for (var i = 0; i < N; i++) {
      var t = (i / N) * Math.PI * 2;
      var c = Math.cos(t), s = Math.sin(t);
      var x = a * Math.sign(c) * Math.pow(Math.abs(c), 2 / n);
      var y = b * Math.sign(s) * Math.pow(Math.abs(s), 2 / n);
      x *= 1 + taper * (y / b);
      pts.push([x, y]);
    }
    return pts;
  }
  function toShape(pts, ShapeClass) {
    var s = new ShapeClass();
    s.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
    s.closePath();
    return s;
  }

  var acetate = new MeshPhysicalMaterial({
    color: 0x0b0b0b, roughness: 0.26, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06
  });
  var lensMat = new MeshPhysicalMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.04, metalness: 0, clearcoat: 1,
    transparent: true, opacity: 0.86, side: DoubleSide, envMapIntensity: 1.6
  });

  var extrude = { depth: 0.16, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.045, bevelSegments: 5, curveSegments: 6 };

  var rimShape = toShape(lensPoints(A + W, B + W, 3.0, 0.1, 120), Shape);
  rimShape.holes.push(toShape(lensPoints(A, B, 3.0, 0.1, 120).reverse(), Path));
  var rimGeo = new ExtrudeGeometry(rimShape, extrude);
  rimGeo.translate(0, 0, -0.1);

  var lensGeo = new ShapeGeometry(toShape(lensPoints(A + 0.03, B + 0.03, 3.0, 0.1, 120), Shape));
  // degradê: mais escuro em cima, mais claro embaixo
  var pos = lensGeo.attributes.position, cols = [];
  var top = new Color(0x0a0a0a), bottom = new Color(0x6a6a6a), tmp = new Color();
  for (var i = 0; i < pos.count; i++) {
    var k = (pos.getY(i) + B) / (2 * B);
    tmp.copy(bottom).lerp(top, Math.min(1, Math.max(0, k)));
    cols.push(tmp.r, tmp.g, tmp.b);
  }
  lensGeo.setAttribute('color', new Float32BufferAttribute(cols, 3));

  var glasses = new Group();
  var front = new Group();
  glasses.add(front);

  [-1, 1].forEach(function (side) {
    var rim = new Mesh(rimGeo, acetate);
    rim.position.x = side * CX;
    rim.rotation.y = side * 0.07;
    front.add(rim);
    var lens = new Mesh(lensGeo, lensMat);
    lens.position.set(side * CX, 0, 0.0);
    lens.rotation.y = side * 0.07;
    lens.renderOrder = 2;
    front.add(lens);
  });

  var bridge = new Shape();
  bridge.moveTo(-0.36, 0.54);
  bridge.lineTo(0.36, 0.54);
  bridge.lineTo(0.36, 0.1);
  bridge.quadraticCurveTo(0, 0.44, -0.36, 0.1);
  bridge.closePath();
  var bridgeGeo = new ExtrudeGeometry(bridge, extrude);
  bridgeGeo.translate(0, 0, -0.1);
  front.add(new Mesh(bridgeGeo, acetate));

  // hastes: perfil lateral extrudado na espessura
  var center = [[0, 0], [1.6, -0.01], [3.2, -0.04], [3.65, -0.14], [4.05, -0.38], [4.3, -0.62]];
  function halfH(u) { return 0.13 - 0.06 * Math.min(1, u / 4.3); }
  var upper = [], lower = [];
  for (var j = 0; j < center.length; j++) {
    var p = center[j], q = center[Math.min(j + 1, center.length - 1)], r = center[Math.max(j - 1, 0)];
    var dx = q[0] - r[0], dy = q[1] - r[1], len = Math.hypot(dx, dy) || 1;
    var nx = -dy / len, ny = dx / len, h = halfH(p[0]);
    upper.push([p[0] + nx * h, p[1] + ny * h]);
    lower.push([p[0] - nx * h, p[1] - ny * h]);
  }
  var tShape = new Shape();
  tShape.moveTo(upper[0][0], upper[0][1]);
  for (var u = 1; u < upper.length; u++) tShape.lineTo(upper[u][0], upper[u][1]);
  var tip = center[center.length - 1];
  tShape.quadraticCurveTo(tip[0] + 0.12, tip[1] - 0.06, lower[lower.length - 1][0], lower[lower.length - 1][1]);
  for (var l = lower.length - 2; l >= 0; l--) tShape.lineTo(lower[l][0], lower[l][1]);
  tShape.closePath();
  var templeGeo = new ExtrudeGeometry(tShape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 3, curveSegments: 8 });
  templeGeo.rotateY(Math.PI / 2);

  [-1, 1].forEach(function (side) {
    var temple = new Mesh(templeGeo, acetate);
    temple.position.set(side * 2.44 - 0.035, 0.42, -0.16);
    temple.rotation.y = side * 0.04;
    glasses.add(temple);
    var hinge = new Mesh(new BoxGeometry(0.2, 0.3, 0.3), acetate);
    hinge.position.set(side * 2.38, 0.42, -0.12);
    glasses.add(hinge);
  });

  // centro de giro no meio do óculos (frente + hastes)
  glasses.position.z = 1.9;
  var pivot = new Group();
  pivot.add(glasses);
  scene.add(pivot);

  // sombra suave no chão
  var sc = document.createElement('canvas');
  sc.width = sc.height = 128;
  var g = sc.getContext('2d');
  var grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.30)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  var shadow = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: new CanvasTexture(sc), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -1.75;
  scene.add(shadow);

  // ---------- tamanho ----------
  var tanHalf = Math.tan((20 / 2) * Math.PI / 180);
  function resize() {
    var w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    var dist = Math.max(1.8 / tanHalf, 3.7 / (tanHalf * camera.aspect));
    camera.position.set(0, dist * 0.17, dist);
    camera.lookAt(0, -0.5, 0);
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener('resize', resize);

  // ---------- movimento ----------
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var AUTO = reduce ? 0 : 0.45;
  var yaw = -0.55, vel = AUTO, dragging = false, lastX = 0, lastT = 0, tilt = 0, tiltTarget = 0;

  canvas.style.touchAction = 'pan-y';
  canvas.addEventListener('pointerdown', function (e) {
    dragging = true; lastX = e.clientX; lastT = performance.now(); vel = 0;
    stage.classList.add('is-grabbing');
    if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', function (e) {
    if (dragging) {
      var now = performance.now(), dx = e.clientX - lastX, dt = Math.max(1, now - lastT) / 1000;
      yaw += dx * 0.011;
      vel = (dx * 0.011) / dt;
      lastX = e.clientX; lastT = now;
    }
  });
  function endDrag() { dragging = false; stage.classList.remove('is-grabbing'); }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  window.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'mouse') tiltTarget = ((e.clientY / window.innerHeight) - 0.5) * 0.35;
  });

  var visible = true;
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) { visible = entries[0].isIntersecting; }).observe(stage);
  }

  var prev = performance.now(), t = 0, shown = false;
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - prev) / 1000);
    prev = now;
    if (!visible || document.hidden) return;
    t += dt;
    if (!dragging) {
      vel += (AUTO - vel) * Math.min(1, dt * 1.6);
      yaw += vel * dt;
    }
    tilt += (tiltTarget - tilt) * Math.min(1, dt * 3);
    pivot.rotation.y = yaw;
    pivot.rotation.x = 0.1 + tilt + (reduce ? 0 : Math.sin(t * 0.8) * 0.04);
    pivot.position.y = reduce ? 0 : Math.sin(t * 1.1) * 0.08;
    var c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    shadow.scale.set(5.6 * c + 4.8 * s, 1.6 * c + 2.6 * s + 0.4, 1);
    renderer.render(scene, camera);
    if (!shown) { shown = true; stage.classList.add('is-3d'); }
  }
  requestAnimationFrame(frame);
})();
