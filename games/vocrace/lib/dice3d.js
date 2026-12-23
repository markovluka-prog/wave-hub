/* ═══════════════════════════════════════════════════════════════
   Dice3D — настоящий 3D-кубик на Three.js (WebGL).
   Скруглённые рёбра (RoundedBoxGeometry), физический материал и свет.
   API:  Dice3D.ensure(containerEl);  Dice3D.roll(value) -> Promise
   Требует глобальный THREE (lib/three.min.js).
   ═══════════════════════════════════════════════════════════════ */
(function (global) {
  const THREE = global.THREE;
  if (!THREE) { console.error('Dice3D: THREE не загружен'); return; }

  // ── Порт RoundedBoxGeometry (three/examples) под глобальный THREE ──
  const _tempNormal = new THREE.Vector3();
  function getUv(faceDirVector, normal, uvAxis, projectionAxis, radius, sideLength) {
    const totArcLength = 2 * Math.PI * radius / 4;
    const centerLength = Math.max(sideLength - 2 * radius, 0);
    const halfArc = Math.PI / 4;
    _tempNormal.copy(normal);
    _tempNormal[projectionAxis] = 0;
    _tempNormal.normalize();
    const arcUvRatio = 0.5 * totArcLength / (totArcLength + centerLength);
    const arcAngleRatio = 1.0 - (_tempNormal.angleTo(faceDirVector) / halfArc);
    if (Math.sign(_tempNormal[uvAxis]) === 1) return arcAngleRatio * arcUvRatio;
    const lenUv = centerLength / (totArcLength + centerLength);
    return lenUv + arcUvRatio + arcUvRatio * (1.0 - arcAngleRatio);
  }
  class RoundedBoxGeometry extends THREE.BoxGeometry {
    constructor(width = 1, height = 1, depth = 1, segments = 2, radius = 0.1) {
      segments = segments * 2 + 1;
      radius = Math.min(width / 2, height / 2, depth / 2, radius);
      super(1, 1, 1, segments, segments, segments);
      if (segments === 1) return;
      const geometry2 = this.toNonIndexed();
      this.index = null;
      this.attributes.position = geometry2.attributes.position;
      this.attributes.normal = geometry2.attributes.normal;
      this.attributes.uv = geometry2.attributes.uv;
      const position = new THREE.Vector3();
      const normal = new THREE.Vector3();
      const box = new THREE.Vector3(width, height, depth).divideScalar(2).subScalar(radius);
      const positions = this.attributes.position.array;
      const normals = this.attributes.normal.array;
      const uvs = this.attributes.uv.array;
      const faceTris = positions.length / 6;
      const faceDirVector = new THREE.Vector3();
      const halfSegmentSize = 0.5 / segments;
      for (let i = 0, j = 0; i < positions.length; i += 3, j += 2) {
        position.fromArray(positions, i);
        normal.copy(position);
        normal.x -= Math.sign(normal.x) * halfSegmentSize;
        normal.y -= Math.sign(normal.y) * halfSegmentSize;
        normal.z -= Math.sign(normal.z) * halfSegmentSize;
        normal.normalize();
        positions[i + 0] = box.x * Math.sign(position.x) + normal.x * radius;
        positions[i + 1] = box.y * Math.sign(position.y) + normal.y * radius;
        positions[i + 2] = box.z * Math.sign(position.z) + normal.z * radius;
        normals[i + 0] = normal.x; normals[i + 1] = normal.y; normals[i + 2] = normal.z;
        const side = Math.floor(i / faceTris);
        switch (side) {
          case 0: faceDirVector.set(1, 0, 0);
            uvs[j + 0] = getUv(faceDirVector, normal, 'z', 'y', radius, depth);
            uvs[j + 1] = 1.0 - getUv(faceDirVector, normal, 'y', 'z', radius, height); break;
          case 1: faceDirVector.set(-1, 0, 0);
            uvs[j + 0] = 1.0 - getUv(faceDirVector, normal, 'z', 'y', radius, depth);
            uvs[j + 1] = 1.0 - getUv(faceDirVector, normal, 'y', 'z', radius, height); break;
          case 2: faceDirVector.set(0, 1, 0);
            uvs[j + 0] = 1.0 - getUv(faceDirVector, normal, 'x', 'z', radius, width);
            uvs[j + 1] = getUv(faceDirVector, normal, 'z', 'x', radius, depth); break;
          case 3: faceDirVector.set(0, -1, 0);
            uvs[j + 0] = 1.0 - getUv(faceDirVector, normal, 'x', 'z', radius, width);
            uvs[j + 1] = 1.0 - getUv(faceDirVector, normal, 'z', 'x', radius, depth); break;
          case 4: faceDirVector.set(0, 0, 1);
            uvs[j + 0] = 1.0 - getUv(faceDirVector, normal, 'x', 'y', radius, width);
            uvs[j + 1] = 1.0 - getUv(faceDirVector, normal, 'y', 'x', radius, height); break;
          case 5: faceDirVector.set(0, 0, -1);
            uvs[j + 0] = getUv(faceDirVector, normal, 'x', 'y', radius, width);
            uvs[j + 1] = 1.0 - getUv(faceDirVector, normal, 'y', 'x', radius, height); break;
        }
      }
    }
  }

  // ── Текстура грани с пипсами ──
  // Сетка 3×3, координаты в долях стороны.
  const PIP_LAYOUT = {
    1: [[0.5, 0.5]],
    2: [[0.27, 0.27], [0.73, 0.73]],
    3: [[0.27, 0.27], [0.5, 0.5], [0.73, 0.73]],
    4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]],
    5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]],
    6: [[0.27, 0.25], [0.73, 0.25], [0.27, 0.5], [0.73, 0.5], [0.27, 0.75], [0.73, 0.75]],
  };
  function faceTexture(n) {
    const S = 256;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    // Кремовый фон с лёгким объёмным бликом.
    const g = ctx.createRadialGradient(S * 0.4, S * 0.34, S * 0.1, S * 0.5, S * 0.5, S * 0.75);
    g.addColorStop(0, '#fffdf3');
    g.addColorStop(0.65, '#f3e8c6');
    g.addColorStop(1, '#e6d3a0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    // Пипсы — вдавленные тёмные точки.
    const r = S * 0.082;
    PIP_LAYOUT[n].forEach(([px, py]) => {
      const x = px * S, y = py * S;
      const pg = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
      pg.addColorStop(0, '#3a3a55');
      pg.addColorStop(1, '#14141f');
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = pg;
      ctx.fill();
      // лёгкий нижний блик-ободок
      ctx.lineWidth = S * 0.006;
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.stroke();
    });
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // Материалы граней — порядок BoxGeometry: +x,-x,+y,-y,+z,-z.
  // Противоположные грани в сумме = 7.
  const FACE_VALUES = [1, 6, 2, 5, 3, 4]; // px,nx,py,ny,pz,nz

  // Поворот (Эйлер, градусы), который ставит грань `value` строго в мировую +Z,
  // вертикально, без крена → плоско и ровно к фронтальной камере.
  const FACE_EULER = {
    3: [0, 0, 0],     // +z
    4: [0, 180, 0],   // -z
    1: [0, -90, 0],   // +x
    6: [0, 90, 0],    // -x
    2: [90, 0, 0],    // +y
    5: [-90, 0, 0],   // -y
  };
  const D2R = Math.PI / 180;

  const S = { inited: false, renderer: null, scene: null, camera: null, die: null,
              container: null, animating: false };

  function ensure(container) {
    if (S.inited) {
      if (container && S.renderer && S.renderer.domElement.parentNode !== container) {
        container.appendChild(S.renderer.domElement);
      }
      resize();
      return;
    }
    S.container = container;
    const w = container.clientWidth || 170;
    const h = container.clientHeight || 170;

    S.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    S.renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    S.renderer.setSize(w, h);
    container.appendChild(S.renderer.domElement);

    S.scene = new THREE.Scene();

    // Фронтальная камера: выпавшая грань приземляется плоско и без крена.
    S.camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 100);
    S.camera.position.set(0, 0, 4.8);
    S.camera.lookAt(0, 0, 0);

    // Свет: мягкий ambient + ключевой directional сверху-спереди + холодный fill.
    S.scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const key = new THREE.DirectionalLight(0xfff4e0, 1.05);
    key.position.set(3, 5, 4);
    S.scene.add(key);
    const fill = new THREE.DirectionalLight(0x9fb8ff, 0.35);
    fill.position.set(-4, 1, -2);
    S.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 0.4);
    rim.position.set(0, -3, 2);
    S.scene.add(rim);

    const geo = new RoundedBoxGeometry(1.7, 1.7, 1.7, 6, 0.32);
    const mats = FACE_VALUES.map(v => new THREE.MeshStandardMaterial({
      map: faceTexture(v), roughness: 0.42, metalness: 0.0,
    }));
    S.die = new THREE.Mesh(geo, mats);
    S.die.quaternion.copy(faceQuat(5));   // стартовая поза
    S.scene.add(S.die);

    S.inited = true;
    global.addEventListener('resize', resize);
    render();
  }

  function resize() {
    if (!S.inited || !S.container) return;
    const w = S.container.clientWidth || 170;
    const h = S.container.clientHeight || 170;
    S.renderer.setSize(w, h);
    S.camera.aspect = w / h;
    S.camera.updateProjectionMatrix();
    render();
  }

  function render() { S.renderer.render(S.scene, S.camera); }

  // Плавное затухание (мягкая остановка, без рывка в конце).
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

  // Целевая поза: грань `value` строго фронтально и без крена.
  const _eu = new THREE.Euler();
  function faceQuat(value) {
    const e = FACE_EULER[value] || FACE_EULER[3];
    _eu.set(e[0] * D2R, e[1] * D2R, e[2] * D2R, 'XYZ');
    return new THREE.Quaternion().setFromEuler(_eu);
  }

  // Две фиксированные оси кувыркания (нормализованы).
  const AX_A = new THREE.Vector3(1.0, 0.25, 0.0).normalize();
  const AX_B = new THREE.Vector3(0.15, 1.0, 0.35).normalize();

  function roll(value) {
    return new Promise(resolve => {
      if (!S.inited) { resolve(value); return; }
      const qStart  = S.die.quaternion.clone();
      const qTarget = faceQuat(value);
      const TURN = Math.PI * 2;
      const angA = 2 * TURN, angB = 3 * TURN;   // обороты вокруг каждой оси
      const qA = new THREE.Quaternion();
      const qB = new THREE.Quaternion();
      const qSpin = new THREE.Quaternion();
      const qTmp  = new THREE.Quaternion();

      const dur = 1300;
      const t0 = performance.now();
      S.animating = true;
      function step(now) {
        const p = Math.min((now - t0) / dur, 1);
        const e = easeOutCubic(p);
        const k = 1 - e;
        // База: плавно из старта в целевую позу.
        qTmp.copy(qStart).slerp(qTarget, e);
        // Кувыркание по двум фиксированным осям, затухает к 0 (ось не петляет).
        qA.setFromAxisAngle(AX_A, angA * k);
        qB.setFromAxisAngle(AX_B, angB * k);
        qSpin.copy(qA).multiply(qB);
        S.die.quaternion.copy(qSpin).multiply(qTmp);
        render();
        if (p < 1) requestAnimationFrame(step);
        else { S.die.quaternion.copy(qTarget); S.animating = false; resolve(value); }
      }
      requestAnimationFrame(step);
    });
  }

  global.Dice3D = { ensure, roll, render };
})(window);
