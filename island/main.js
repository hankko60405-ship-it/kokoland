import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

// 主要調整區：島體、湖、相機、角色比例與動態速度都集中在這裡。
const CONFIG = {
  island: {
    topY: 0,
    rimDepth: 0.3,
    coneDepth: 3.9,
    // 島體由上到下的剪紙層顏色（草綠 → 沙色 → 番茄粉 → 可可色）
    paperLayers: [0x8cc96f, 0xf0d6a4, 0xe9b98f, 0xe0a08a, 0xc98a76, 0xa9786a, 0x8c665d],
    floatAmount: 0.07,
    floatSpeed: 0.48,
  },
  lake: {
    centerX: 0.32,
    centerZ: -0.42,
    radiusX: 3.4,
    radiusZ: 2.12,
    surfaceY: -0.15,
    rippleSpeed: 0.42,
  },
  camera: {
    fov: 43,
    desktopDistance: 17.4,
    mobileDistance: 26,
    minPolar: 0.72,
    maxPolar: 1.47,
  },
  characters: {
    groundPixelsPerUnit: 155,
    waterPixelsPerUnit: 165,
    flyingPixelsPerUnit: 184,
    paperEdgeScale: 1.065,
    waterBob: 0.065,
    flyingDrift: 0.24,
  },
  motion: {
    autoRotateSpeed: 0.42,
    idleDelayMs: 2600,
    jumpHeight: 0.58,
    jumpDuration: 0.58,
  },
};

const stage = document.querySelector("#stage");
const loader = document.querySelector("#loader");
const loaderBar = document.querySelector("#loader-bar");
const loaderCopy = document.querySelector("#loader-copy");
const motionToggle = document.querySelector("#motion-toggle");
const hint = document.querySelector("#hint");
const hintCopy = document.querySelector("#hint-copy");
const toast = document.querySelector("#toast");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xf2aeb8, 0.012);

const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, 0.1, 100);
camera.position.set(0, 7.1, 13.4);

const renderer = new THREE.WebGLRenderer({
  alpha: true,
  antialias: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.setClearColor(0x000000, 0);
renderer.domElement.id = "island-canvas";
renderer.domElement.tabIndex = 0;
renderer.domElement.setAttribute("role", "img");
renderer.domElement.setAttribute("aria-describedby", "canvas-help");
renderer.domElement.setAttribute(
  "aria-label",
  "可可國度 3D 漂浮島。島上有草地、凹下的湖、彩虹瀑布、番茄屋與許多海豹紙立牌。",
);
stage.insertBefore(renderer.domElement, loader);

const controls = new OrbitControls(camera, renderer.domElement);
// 嵌在首頁時（?embed）：關掉滾輪縮放，讓滑鼠滾輪照常捲動網頁
const EMBED = document.documentElement.classList.contains("embed");
controls.target.set(0, -0.35, 0.1);
if (EMBED) { controls.enableZoom = false; controls.target.y += 1.3; camera.position.y += 1.3; camera.lookAt(controls.target); }
controls.enableDamping = !reduceMotion;
controls.dampingFactor = 0.055;
controls.enablePan = false;
controls.rotateSpeed = 0.56;
controls.zoomSpeed = 0.72;
controls.minPolarAngle = CONFIG.camera.minPolar;
controls.maxPolarAngle = CONFIG.camera.maxPolar;
controls.autoRotate = !reduceMotion;
controls.autoRotateSpeed = CONFIG.motion.autoRotateSpeed;

const ambient = new THREE.HemisphereLight(0xfff2df, 0x8c694d, 2.4);
scene.add(ambient);

const softLight = new THREE.DirectionalLight(0xfff1c6, 2.15);
softLight.position.set(-4, 9, 7);
scene.add(softLight);

const fillLight = new THREE.DirectionalLight(0xf5b8c8, 0.72);
fillLight.position.set(7, 3, -6);
scene.add(fillLight);

const islandRoot = new THREE.Group();
islandRoot.name = "KokoLand";
scene.add(islandRoot);

const skyRoot = new THREE.Group();
scene.add(skyRoot);

const timer = new THREE.Timer();
timer.connect(document);
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const yAxis = new THREE.Vector3(0, 1, 0);
const worldPosition = new THREE.Vector3();
const lookTarget = new THREE.Vector3();
const billboards = [];
const standees = [];
const interactiveMeshes = [];
const rainbowDroplets = [];
const splashRings = [];
let waterMaterial;
let lastInteractionAt = performance.now();
let ambientPaused = reduceMotion;
let toastTimer;
let pointerDownAt = null;
let currentMobileLayout = null;

const manager = new THREE.LoadingManager();
manager.onProgress = (_url, loaded, total) => {
  const progress = total ? loaded / total : 0.04;
  loaderBar.style.transform = `scaleX(${Math.max(0.04, progress)})`;
  loaderCopy.textContent = `正在把水彩封面折成立體島嶼… ${Math.round(progress * 100)}%`;
};

const textureLoader = new THREE.TextureLoader(manager);
textureLoader.setCrossOrigin("anonymous");

function loadTexture(url, { alpha = true } = {}) {
  return new Promise((resolve, reject) => {
    textureLoader.load(
      url,
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        texture.wrapS = THREE.ClampToEdgeWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        if (alpha) texture.premultiplyAlpha = false;
        resolve(texture);
      },
      undefined,
      reject,
    );
  });
}

function seededNoise(seed) {
  return Math.sin(seed * 91.345 + 17.13) * 43758.5453 % 1;
}

function makeOuterBoundary() {
  const anchors = [
    new THREE.Vector3(-3.75, 0, -3.9),
    new THREE.Vector3(0, 0, -4.25),
    new THREE.Vector3(3.8, 0, -3.85),
    new THREE.Vector3(5.18, 0, -2.55),
    new THREE.Vector3(5.62, 0, -0.45),
    new THREE.Vector3(5.48, 0, 2.18),
    new THREE.Vector3(4.58, 0, 3.86),
    new THREE.Vector3(2.0, 0, 4.48),
    new THREE.Vector3(-1.65, 0, 4.5),
    new THREE.Vector3(-4.5, 0, 3.92),
    new THREE.Vector3(-5.55, 0, 2.02),
    new THREE.Vector3(-5.64, 0, -0.35),
    new THREE.Vector3(-5.05, 0, -2.56),
  ];
  const curve = new THREE.CatmullRomCurve3(anchors, true, "catmullrom", 0.42);
  const points = curve.getSpacedPoints(71);
  if (points[0].distanceTo(points.at(-1)) < 0.001) points.pop();
  return points;
}

function makeLakeBoundary() {
  const points = [];
  for (let i = 0; i < 56; i += 1) {
    const a = (i / 56) * Math.PI * 2;
    const wobble = 1 + Math.sin(a * 3 + 0.5) * 0.035 + Math.sin(a * 7) * 0.018;
    points.push(
      new THREE.Vector3(
        CONFIG.lake.centerX + Math.cos(a) * CONFIG.lake.radiusX * wobble,
        0,
        CONFIG.lake.centerZ + Math.sin(a) * CONFIG.lake.radiusZ * wobble,
      ),
    );
  }
  return points;
}

function pathFromWorld(points, reverse = false) {
  const ordered = reverse ? [...points].reverse() : points;
  const path = new THREE.Path();
  path.moveTo(ordered[0].x, -ordered[0].z);
  for (let i = 1; i < ordered.length; i += 1) path.lineTo(ordered[i].x, -ordered[i].z);
  path.closePath();
  return path;
}

function setPlanarUVs(geometry, minX, maxX, minY, maxY) {
  const positions = geometry.getAttribute("position");
  const uv = [];
  for (let i = 0; i < positions.count; i += 1) {
    uv.push(
      (positions.getX(i) - minX) / (maxX - minX),
      (positions.getY(i) - minY) / (maxY - minY),
    );
  }
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
}

function makeTerrainTop(groundTexture, outer, lake) {
  const shape = new THREE.Shape();
  const outerPath = pathFromWorld(outer);
  shape.curves = outerPath.curves;
  shape.currentPoint.copy(outerPath.currentPoint);
  shape.holes.push(pathFromWorld(lake, true));

  const geometry = new THREE.ShapeGeometry(shape, 12);
  setPlanarUVs(geometry, -5.85, 5.85, -4.75, 4.75);
  geometry.rotateX(-Math.PI / 2);

  const material = new THREE.MeshBasicMaterial({
    map: groundTexture,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "grass-top";
  mesh.position.y = CONFIG.island.topY;
  mesh.renderOrder = 1;
  islandRoot.add(mesh);
}

function makeWatercolorPaperTexture() {
  // 程式產生的水彩紙紋：深淺暈染＋細紙纖維，讓土層不像塑膠。
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 70; i += 1) {
    const x = Math.abs(seededNoise(i * 3.1)) * size;
    const y = Math.abs(seededNoise(i * 7.7)) * size;
    const r = 30 + Math.abs(seededNoise(i * 1.3)) * 120;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.05 + Math.abs(seededNoise(i * 5.9)) * 0.1;
    g.addColorStop(0, `rgba(120, 80, 60, ${a})`);
    g.addColorStop(0.7, `rgba(120, 80, 60, ${a * 0.5})`);
    g.addColorStop(1, "rgba(120, 80, 60, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const img = ctx.getImageData(0, 0, size, size);
  for (let p = 0; p < img.data.length; p += 4) {
    const n = (Math.random() - 0.5) * 16;
    img.data[p] += n;
    img.data[p + 1] += n;
    img.data[p + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeIslandBody(outer) {
  // 島底：一整塊平滑的倒錐土體，顏色由上往下漸層（沙色 → 番茄粉 → 可可色），疊水彩紙紋，頂緣一圈鉛筆線。
  const paperTexture = makeWatercolorPaperTexture();
  const palette = CONFIG.island.paperLayers.map((c) => new THREE.Color(c));
  const rings = 28;
  const depth = CONFIG.island.coneDepth;
  const n = outer.length;
  const positions = [];
  const colors = [];
  const uvs = [];
  const indices = [];
  for (let r = 0; r <= rings; r += 1) {
    const t = r / rings;
    // 上緣先垂直一小段，再圓滑收成尖底
    const scale = r === rings ? 0 : Math.min(1, Math.pow(1 - t, 0.9) * (1 + 0.35 * Math.sin(Math.PI * t * 0.9)));
    const y = -0.04 - t * depth;
    const soil = palette.slice(1);
    const f = t * (soil.length - 1);
    const i0 = Math.min(soil.length - 1, Math.floor(f));
    const i1 = Math.min(soil.length - 1, i0 + 1);
    const col = soil[i0].clone().lerp(soil[i1], f - i0);
    for (let i = 0; i <= n; i += 1) {
      const p = outer[i % n];
      const wobble = 1 + Math.sin(i * 0.9 + r * 0.6) * 0.012 * t;
      positions.push(p.x * scale * wobble, y, p.z * scale * wobble);
      colors.push(col.r, col.g, col.b);
      uvs.push((i / n) * 4, y * 0.9);
    }
  }
  for (let r = 0; r < rings; r += 1) {
    for (let i = 0; i < n; i += 1) {
      const a = r * (n + 1) + i;
      const b = a + n + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    map: paperTexture,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "smooth-paper-soil";
  islandRoot.add(mesh);

  // 草地厚邊
  const grassShape = new THREE.Shape(outer.map((p) => new THREE.Vector2(p.x, -p.z)));
  const grassGeometry = new THREE.ExtrudeGeometry(grassShape, { depth: 0.24, bevelEnabled: false, curveSegments: 1 });
  grassGeometry.rotateX(-Math.PI / 2);
  grassGeometry.translate(0, -0.28, 0);
  const grass = new THREE.Mesh(grassGeometry, new THREE.MeshBasicMaterial({ color: palette[0] }));
  grass.name = "grass-rim";
  islandRoot.add(grass);

  const lineMaterial = new THREE.LineBasicMaterial({ color: 0x5c5960, transparent: true, opacity: 0.4 });
  [-0.04, -0.28].forEach((y) => {
    const pts = outer.map((p) => new THREE.Vector3(p.x * 1.004, y, p.z * 1.004));
    islandRoot.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), lineMaterial));
  });
}

function makeLakeWall(lake) {
  const vertices = [];
  const colors = [];
  const topColor = new THREE.Color(0x85bd68);
  const bottomColor = new THREE.Color(0x6f9470);
  for (let i = 0; i < lake.length; i += 1) {
    const next = (i + 1) % lake.length;
    const a = lake[i];
    const b = lake[next];
    const quad = [
      [a, -0.015, topColor],
      [b, -0.015, topColor],
      [b, CONFIG.lake.surfaceY - 0.045, bottomColor],
      [a, -0.015, topColor],
      [b, CONFIG.lake.surfaceY - 0.045, bottomColor],
      [a, CONFIG.lake.surfaceY - 0.045, bottomColor],
    ];
    for (const [p, y, c] of quad) {
      vertices.push(p.x, y, p.z);
      colors.push(c.r, c.g, c.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 1,
      side: THREE.DoubleSide,
    }),
  );
  mesh.name = "recessed-lake-wall";
  islandRoot.add(mesh);
}

function makeWater(lake) {
  const shape = new THREE.Shape();
  const path = pathFromWorld(lake);
  shape.curves = path.curves;
  shape.currentPoint.copy(path.currentPoint);
  const geometry = new THREE.ShapeGeometry(shape, 10);
  setPlanarUVs(
    geometry,
    CONFIG.lake.centerX - CONFIG.lake.radiusX,
    CONFIG.lake.centerX + CONFIG.lake.radiusX,
    -CONFIG.lake.centerZ - CONFIG.lake.radiusZ,
    -CONFIG.lake.centerZ + CONFIG.lake.radiusZ,
  );
  geometry.rotateX(-Math.PI / 2);

  waterMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(0x70c7dd) },
      uLight: { value: new THREE.Color(0xc7f1ef) },
      uPaper: { value: new THREE.Color(0xeff8df) },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vWave;
      void main() {
        vUv = uv;
        vec3 p = position;
        float a = sin(position.x * 2.4 + uTime * 0.72);
        float b = sin(position.y * 3.1 - uTime * 0.55);
        vWave = (a + b) * 0.5;
        p.z += vWave * 0.018;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform vec3 uDeep;
      uniform vec3 uLight;
      uniform vec3 uPaper;
      varying vec2 vUv;
      varying float vWave;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        vec2 p = vUv - 0.5;
        float ringA = sin(length(p - vec2(-0.14, 0.08)) * 61.0 - uTime * 1.55);
        float ringB = sin(length(p - vec2(0.22, -0.18)) * 48.0 - uTime * 1.22);
        float rings = (ringA + ringB) * 0.5;
        float edge = smoothstep(0.64, 0.1, length(p * vec2(0.75, 1.18)));
        float grain = hash(floor(vUv * vec2(180.0, 110.0)) + floor(uTime * 0.2)) - 0.5;
        vec3 col = mix(uDeep, uLight, 0.36 + vWave * 0.11 + rings * 0.025);
        col = mix(col, uPaper, (1.0 - edge) * 0.08);
        col += grain * 0.025;
        gl_FragColor = vec4(col, 0.93);
      }
    `,
  });

  const water = new THREE.Mesh(geometry, waterMaterial);
  water.name = "animated-lake";
  water.position.y = CONFIG.lake.surfaceY;
  water.renderOrder = 2;
  islandRoot.add(water);

  const shoreCurvePoints = lake.map((p) => new THREE.Vector3(p.x, 0.018, p.z));
  shoreCurvePoints.push(shoreCurvePoints[0].clone());
  const shoreCurve = new THREE.CatmullRomCurve3(shoreCurvePoints, true, "catmullrom", 0.5);
  const shore = new THREE.Mesh(
    new THREE.TubeGeometry(shoreCurve, 96, 0.045, 4, true),
    new THREE.MeshBasicMaterial({ color: 0xd8e8a8, transparent: true, opacity: 0.82 }),
  );
  shore.name = "lake-paper-edge";
  islandRoot.add(shore);
}

function makeRoots(outer) {
  const rootMaterial = new THREE.MeshStandardMaterial({
    color: 0x76513e,
    roughness: 1,
    flatShading: true,
  });
  const rootIndices = [4, 12, 20, 32, 42, 51, 61, 68];
  rootIndices.forEach((index, rootIndex) => {
    const p = outer[index % outer.length];
    const lean = rootIndex % 2 ? -1 : 1;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(p.x * 0.97, -0.18, p.z * 0.97),
      new THREE.Vector3(p.x * 0.86 + lean * 0.08, -0.72, p.z * 0.86),
      new THREE.Vector3(p.x * 0.72 - lean * 0.13, -1.55 - (rootIndex % 3) * 0.18, p.z * 0.72),
      new THREE.Vector3(p.x * 0.6, -2.25 - (rootIndex % 2) * 0.38, p.z * 0.6),
    ]);
    const root = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 16, 0.032 + (rootIndex % 3) * 0.007, 3, false),
      rootMaterial,
    );
    root.name = "hanging-root";
    islandRoot.add(root);
  });
}

function makeSideWaterfalls() {
  const material = new THREE.MeshBasicMaterial({
    color: 0x9de5e8,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
  });
  const starts = [
    new THREE.Vector3(4.42, -0.18, 2.76),
    new THREE.Vector3(-4.62, -0.2, 2.48),
  ];
  starts.forEach((start, i) => {
    const curve = new THREE.CatmullRomCurve3([
      start,
      new THREE.Vector3(start.x * 0.94, -0.68, start.z * 0.94),
      new THREE.Vector3(start.x * 0.86 + (i ? 0.12 : -0.1), -1.35, start.z * 0.86),
      new THREE.Vector3(start.x * 0.78, -1.78, start.z * 0.78),
    ]);
    const fall = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.065, 4), material.clone());
    fall.name = "tiny-waterfall";
    fall.userData.phase = i * 1.7;
    islandRoot.add(fall);
  });
}

function makeShadowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(64, 32, 2, 64, 32, 58);
  gradient.addColorStop(0, "rgba(61, 70, 66, .42)");
  gradient.addColorStop(0.56, "rgba(61, 70, 66, .18)");
  gradient.addColorStop(1, "rgba(61, 70, 66, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const shadowTexture = makeShadowTexture();

function makePaperEdgeMaterial(texture) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uPaper: { value: new THREE.Color(0xfffbf0) },
    },
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uPaper;
      varying vec2 vUv;
      void main() {
        float a = texture2D(uMap, vUv).a;
        if (a < 0.045) discard;
        gl_FragColor = vec4(uPaper, a * 0.98);
      }
    `,
  });
}

function makePaperStandee(texture, width, height, options = {}) {
  const { shadow = true, interactive = false, edge = true } = options;
  const root = new THREE.Group();
  const card = new THREE.Group();
  root.add(card);

  const geometry = new THREE.PlaneGeometry(width, height, 1, 1);
  if (edge) {
    const edgeMaterial = makePaperEdgeMaterial(texture);
    for (let layer = 0; layer < 3; layer += 1) {
      const backing = new THREE.Mesh(geometry, edgeMaterial);
      backing.position.set(0, height / 2, -0.03 + layer * 0.012);
      backing.scale.setScalar(CONFIG.characters.paperEdgeScale - layer * 0.007);
      backing.renderOrder = 3;
      card.add(backing);
    }
  }

  const front = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.045,
      side: THREE.DoubleSide,
      depthWrite: true,
      toneMapped: false,
    }),
  );
  front.position.set(0, height / 2, 0.012);
  front.renderOrder = 4;
  card.add(front);

  if (shadow) {
    const shadowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.max(0.34, width * 0.78), Math.max(0.16, Math.min(0.56, width * 0.24))),
      new THREE.MeshBasicMaterial({
        map: shadowTexture,
        transparent: true,
        depthWrite: false,
        opacity: 0.4,
        toneMapped: false,
      }),
    );
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.022;
    shadowMesh.renderOrder = 2;
    root.add(shadowMesh);
    root.userData.shadow = shadowMesh;
  }

  root.userData.card = card;
  root.userData.height = height;
  billboards.push(card);
  if (interactive) {
    front.userData.standee = root;
    interactiveMeshes.push(front);
  }
  return root;
}

function makeLowPolyMountains() {
  const mountainData = [
    { x: -4.15, z: -3.8, width: 3.55, height: 2.38, color: 0xa8d875, lean: -0.18 },
    { x: -2.05, z: -4.04, width: 3.9, height: 2.72, color: 0xb9db76, lean: 0.16 },
    { x: 0.05, z: -4.2, width: 4.5, height: 3.02, color: 0x8fd26e, lean: -0.1 },
    { x: 2.55, z: -4.03, width: 4.0, height: 2.62, color: 0xb2d47d, lean: 0.2 },
    { x: 4.45, z: -3.78, width: 3.25, height: 2.25, color: 0x9fd374, lean: -0.15 },
  ];
  mountainData.forEach((item, index) => {
    const half = item.width / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-half, 0);
    shape.bezierCurveTo(-half * 0.72, item.height * 0.35, item.lean - half * 0.34, item.height * 0.88, item.lean, item.height);
    shape.bezierCurveTo(item.lean + half * 0.28, item.height * 0.9, half * 0.72, item.height * 0.34, half, 0);
    shape.lineTo(-half, 0);
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: 0.3,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.055,
      bevelThickness: 0.055,
      curveSegments: 6,
    });
    const material = new THREE.MeshStandardMaterial({
      color: item.color,
      roughness: 1,
      metalness: 0,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    const mountain = new THREE.Mesh(geometry, material);
    mountain.name = "watercolor-low-poly-mountain";
    mountain.position.set(item.x, 0.02, item.z - index * 0.025);
    islandRoot.add(mountain);

    const highlightShape = new THREE.Shape();
    highlightShape.moveTo(-half * 0.48, item.height * 0.15);
    highlightShape.quadraticCurveTo(item.lean - half * 0.15, item.height * 0.72, item.lean, item.height * 0.9);
    highlightShape.quadraticCurveTo(item.lean - half * 0.06, item.height * 0.46, half * 0.18, item.height * 0.12);
    highlightShape.lineTo(-half * 0.48, item.height * 0.15);
    const highlight = new THREE.Mesh(
      new THREE.ShapeGeometry(highlightShape, 4),
      new THREE.MeshBasicMaterial({ color: 0xd3ec8e, transparent: true, opacity: 0.26, side: THREE.DoubleSide }),
    );
    highlight.position.set(item.x, 0.02, item.z + 0.365 - index * 0.025);
    islandRoot.add(highlight);
  });
}

function makeSunCard(sunTexture) {
  const root = new THREE.Group();
  const card = new THREE.Group();
  const size = 4.2;
  const material = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: sunTexture } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      varying vec2 vUv;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        float alpha = tex.a;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(tex.rgb, alpha);
      }
    `,
  });
  // sun.png 是 550×460：海豹太陽＋「KOKO LAND」手寫字
  const sun = new THREE.Mesh(new THREE.PlaneGeometry(size * (550 / 460), size), material);
  // 先畫太陽（最遠的背景），避免前面立牌的透明邊把字切掉
  sun.renderOrder = -10;
  card.add(sun);
  root.add(card);
  root.name = "seal-sun";
  // 放高一點、遠一點：椰子樹和飛鳥的白色紙邊才不會擋到「KOKO LAND」字
  root.position.set(-0.35, 4.2, -8.2);
  billboards.push(card);
  skyRoot.add(root);
}

function makeBackdropCards(sunTexture) {
  makeLowPolyMountains();
  makeSunCard(sunTexture);
}

function makeRainbow() {
  const stripeData = [
    { offset: -0.31, color: 0xe25f84 },
    { offset: 0, color: 0xf2cf64 },
    { offset: 0.31, color: 0x9b70b5 },
  ];
  stripeData.forEach((stripe, stripeIndex) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.18 + stripe.offset, 2.25, -2.72),
      new THREE.Vector3(0.12 + stripe.offset, 3.2, -2.12),
      new THREE.Vector3(0.62 + stripe.offset, 3.28, -1.18),
      new THREE.Vector3(1.12 + stripe.offset, 2.48, -0.48),
      new THREE.Vector3(1.44 + stripe.offset, 1.28, 0.12),
      new THREE.Vector3(1.62 + stripe.offset, 0.08, 0.58),
    ]);
    const material = new THREE.MeshStandardMaterial({
      color: stripe.color,
      roughness: 1,
      metalness: 0,
      flatShading: true,
    });
    const stripeMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 52, 0.235, 5, false), material);
    stripeMesh.name = "rainbow-waterfall";
    islandRoot.add(stripeMesh);

    for (let i = 0; i < 5; i += 1) {
      const droplet = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.055 + (i % 2) * 0.015, 0),
        new THREE.MeshBasicMaterial({ color: stripe.color, transparent: true, opacity: 0.72 }),
      );
      droplet.userData.curve = curve;
      droplet.userData.phase = (i / 5 + stripeIndex * 0.07) % 1;
      droplet.userData.speed = 0.052 + i * 0.003;
      rainbowDroplets.push(droplet);
      islandRoot.add(droplet);
    }
  });

  [0.42, 0.72].forEach((radius, index) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.025, 4, 44),
      new THREE.MeshBasicMaterial({
        color: index ? 0xd8f6ef : 0xffffff,
        transparent: true,
        opacity: 0.45,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(1.62, CONFIG.lake.surfaceY + 0.025, 0.61);
    ring.userData.phase = index * Math.PI;
    splashRings.push(ring);
    islandRoot.add(ring);
  });
}

function groundPosition(box, footY) {
  const centerX = (box[0] + box[2]) / 2;
  return new THREE.Vector3((centerX - 600) / 110, 0.035, (footY - 1050) / 145);
}

function waterPosition(box, footY) {
  const centerX = (box[0] + box[2]) / 2;
  return new THREE.Vector3((centerX - 650) / 150, CONFIG.lake.surfaceY + 0.035, (footY - 1000) / 190);
}

function flyingPosition(box, footY, index) {
  const centerX = (box[0] + box[2]) / 2;
  return new THREE.Vector3(
    (centerX - 600) / 120,
    THREE.MathUtils.clamp(3.15 + (500 - footY) / 155, 2.45, 5.78),
    THREE.MathUtils.clamp(-1.75 + (footY - 350) / 280 + Math.sin(index * 2.1) * 0.28, -2.9, 0.6),
  );
}

async function makeCharacters(items) {
  const drawable = items.filter((item) => item.id !== "rainbow");
  const texturePairs = await Promise.all(
    drawable.map(async (item) => [item.id, await loadTexture(`./${item.file}`)]),
  );
  const textures = new Map(texturePairs);

  drawable.forEach((item, index) => {
    const [x0, y0, x1, y1] = item.box_in_cover;
    const pixelsPerUnit =
      item.kind === "flying"
        ? CONFIG.characters.flyingPixelsPerUnit
        : item.kind === "water"
          ? CONFIG.characters.waterPixelsPerUnit
          : CONFIG.characters.groundPixelsPerUnit;
    const width = (x1 - x0) / pixelsPerUnit;
    const height = (y1 - y0) / pixelsPerUnit;
    const standee = makePaperStandee(textures.get(item.id), width, height, {
      interactive: true,
      shadow: item.kind !== "flying",
      edge: true,
    });
    const position =
      item.kind === "flying"
        ? flyingPosition(item.box_in_cover, item.foot_y, index)
        : item.kind === "water"
          ? waterPosition(item.box_in_cover, item.foot_y)
          : groundPosition(item.box_in_cover, item.foot_y);

    if (item.id === "crown") {
      position.set(-1.05, 1.42, -3.12);
    }

    standee.name = item.id;
    standee.position.copy(position);
    standee.userData.id = item.id;
    standee.userData.label = item.name;
    standee.userData.kind = item.kind;
    standee.userData.basePosition = position.clone();
    standee.userData.phase = index * 0.91 + 0.4;
    standee.userData.jumpStarted = -1;
    standee.userData.cardBaseY = 0;
    standees.push(standee);
    islandRoot.add(standee);
  });
}

function updateBillboards() {
  for (const card of billboards) {
    card.getWorldPosition(worldPosition);
    lookTarget.set(camera.position.x, worldPosition.y, camera.position.z);
    card.lookAt(lookTarget);
  }
}

function updateStandees(elapsed) {
  for (const standee of standees) {
    const data = standee.userData;
    const card = data.card;
    let bob = 0;

    if (data.jumpStarted >= 0) {
      const jumpProgress = (elapsed - data.jumpStarted) / CONFIG.motion.jumpDuration;
      if (jumpProgress < 1) {
        bob = Math.sin(jumpProgress * Math.PI) * CONFIG.motion.jumpHeight;
        const squash = Math.sin(jumpProgress * Math.PI * 2) * 0.025;
        card.scale.set(1 - squash, 1 + squash, 1);
      } else {
        data.jumpStarted = -1;
        card.scale.set(1, 1, 1);
      }
    } else if (!ambientPaused && data.kind === "water") {
      bob = Math.sin(elapsed * 1.32 + data.phase) * CONFIG.characters.waterBob;
    } else if (!ambientPaused && data.kind === "flying") {
      bob = Math.sin(elapsed * 0.96 + data.phase) * 0.1;
    }
    card.position.y = data.cardBaseY + bob;

    if (!ambientPaused && data.kind === "flying") {
      const base = data.basePosition;
      standee.position.x = base.x + Math.sin(elapsed * 0.23 + data.phase) * CONFIG.characters.flyingDrift;
      standee.position.z = base.z + Math.cos(elapsed * 0.18 + data.phase) * 0.18;
      standee.position.y = base.y + Math.sin(elapsed * 0.36 + data.phase) * 0.07;
    }

    if (data.shadow) {
      const lift = Math.max(0, bob);
      data.shadow.material.opacity = 0.4 - Math.min(0.25, lift * 0.28);
      const shadowScale = 1 + Math.min(0.3, lift * 0.3);
      data.shadow.scale.set(shadowScale, shadowScale, 1);
    }
  }
}

function updateRainbow(elapsed) {
  rainbowDroplets.forEach((droplet) => {
    const t = (droplet.userData.phase + elapsed * droplet.userData.speed) % 1;
    droplet.position.copy(droplet.userData.curve.getPointAt(t));
    const fade = Math.sin(t * Math.PI);
    droplet.material.opacity = 0.18 + fade * 0.58;
    droplet.scale.setScalar(0.75 + fade * 0.45);
  });
  splashRings.forEach((ring, index) => {
    const pulse = (elapsed * 0.33 + index * 0.46) % 1;
    ring.scale.setScalar(0.78 + pulse * 0.72);
    ring.material.opacity = (1 - pulse) * 0.42;
  });
}

function setAmbientPaused(nextPaused) {
  ambientPaused = nextPaused;
  controls.autoRotate = !ambientPaused && performance.now() - lastInteractionAt > CONFIG.motion.idleDelayMs;
  motionToggle.setAttribute("aria-pressed", String(ambientPaused));
  motionToggle.textContent = ambientPaused ? "繼續漂浮" : "暫停漂浮";
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("is-visible");
  toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 1800);
}

function pickStandee(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(interactiveMeshes, false);
  return hits[0]?.object.userData.standee ?? null;
}

function handlePointerDown(event) {
  pointerDownAt = { x: event.clientX, y: event.clientY };
  lastInteractionAt = performance.now();
  controls.autoRotate = false;
}

function handlePointerUp(event) {
  if (!pointerDownAt) return;
  const distance = Math.hypot(event.clientX - pointerDownAt.x, event.clientY - pointerDownAt.y);
  pointerDownAt = null;
  lastInteractionAt = performance.now();
  if (distance > 7) return;
  const standee = pickStandee(event.clientX, event.clientY);
  if (!standee) return;
  standee.userData.jumpStarted = timer.getElapsed();
  showToast(standee.userData.label);
}

function rotateCamera(amount) {
  const offset = camera.position.clone().sub(controls.target);
  offset.applyAxisAngle(yAxis, amount);
  camera.position.copy(controls.target).add(offset);
  camera.lookAt(controls.target);
  lastInteractionAt = performance.now();
  controls.autoRotate = false;
}

function handleCanvasKeydown(event) {
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    rotateCamera(event.key === "ArrowLeft" ? -0.12 : 0.12);
  } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    event.preventDefault();
    const direction = event.key === "ArrowUp" ? -1 : 1;
    const offset = camera.position.clone().sub(controls.target);
    const nextLength = THREE.MathUtils.clamp(
      offset.length() + direction * 0.75,
      controls.minDistance,
      controls.maxDistance,
    );
    camera.position.copy(controls.target).add(offset.setLength(nextLength));
    camera.lookAt(controls.target);
    lastInteractionAt = performance.now();
  } else if (event.key === " ") {
    event.preventDefault();
    setAmbientPaused(!ambientPaused);
  }
}

function resize() {
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const aspect = width / height;
  const mobileLayout = aspect < 0.72;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  controls.minDistance = mobileLayout ? 20 : 10.5;
  controls.maxDistance = mobileLayout ? 31 : 20;
  if (currentMobileLayout !== mobileLayout) {
    currentMobileLayout = mobileLayout;
    const theta = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
    const distance = mobileLayout ? CONFIG.camera.mobileDistance : CONFIG.camera.desktopDistance;
    const y = mobileLayout ? 9.4 : 5.15;
    const horizontalDistance = Math.sqrt(Math.max(1, distance * distance - y * y));
    camera.position.set(
      controls.target.x + Math.sin(theta) * horizontalDistance,
      controls.target.y + y,
      controls.target.z + Math.cos(theta) * horizontalDistance,
    );
    camera.lookAt(controls.target);
  }
}

function finishLoading() {
  loaderBar.style.transform = "scaleX(1)";
  loaderCopy.textContent = "歡迎來到可可國度！";
  window.setTimeout(() => {
    loader.classList.add("is-done");
    window.setTimeout(() => loader.setAttribute("hidden", ""), 700);
  }, reduceMotion ? 40 : 260);
  if (hint) window.setTimeout(() => hint.classList.add("is-quiet"), 5200);
}

function showFatalError(error) {
  console.error(error);
  loader?.setAttribute("hidden", "");
  const message = document.createElement("div");
  message.className = "fatal-error";
  message.textContent = "島嶼載入失敗。請確認是透過本機靜態伺服器開啟，並且網路可以讀取 Three.js。";
  document.body.appendChild(message);
}

async function init() {
  const layoutResponse = await fetch("./layout.json");
  if (!layoutResponse.ok) throw new Error(`layout.json 載入失敗：${layoutResponse.status}`);
  const layout = await layoutResponse.json();

  const [groundTexture, sunTexture] = await Promise.all([
    loadTexture("./layers/ground.jpg", { alpha: false }),
    loadTexture("./layers/sun.webp"),
  ]);

  const outer = makeOuterBoundary();
  const lake = makeLakeBoundary();
  makeIslandBody(outer);
  makeTerrainTop(groundTexture, outer, lake);
  makeLakeWall(lake);
  makeWater(lake);
  makeSideWaterfalls();
  makeBackdropCards(sunTexture);
  makeRainbow();
  await makeCharacters(layout.items);

  renderer.domElement.addEventListener("pointerdown", handlePointerDown);
  renderer.domElement.addEventListener("pointerup", handlePointerUp);
  renderer.domElement.addEventListener("pointercancel", () => {
    pointerDownAt = null;
  });
  renderer.domElement.addEventListener("keydown", handleCanvasKeydown);
  controls.addEventListener("start", () => {
    lastInteractionAt = performance.now();
    controls.autoRotate = false;
  });
  controls.addEventListener("end", () => {
    lastInteractionAt = performance.now();
  });
  motionToggle.addEventListener("click", () => setAmbientPaused(!ambientPaused));
  window.addEventListener("resize", resize, { passive: true });

  if (window.matchMedia("(pointer: coarse)").matches) {
    if (hintCopy) hintCopy.textContent = "拖曳看島 · 雙指縮放 · 點點島民";
  }

  resize();
  updateBillboards();
  finishLoading();

  renderer.setAnimationLoop(() => {
    timer.update();
    const delta = Math.min(timer.getDelta(), 0.05);
    const elapsed = timer.getElapsed();
    if (!ambientPaused && performance.now() - lastInteractionAt > CONFIG.motion.idleDelayMs) {
      controls.autoRotate = true;
    } else if (ambientPaused) {
      controls.autoRotate = false;
    }
    controls.update(delta);

    if (!ambientPaused) {
      islandRoot.position.y = Math.sin(elapsed * CONFIG.island.floatSpeed) * CONFIG.island.floatAmount;
      skyRoot.position.y = Math.sin(elapsed * CONFIG.island.floatSpeed * 0.7 + 0.8) * 0.035;
      if (waterMaterial) waterMaterial.uniforms.uTime.value = elapsed * CONFIG.lake.rippleSpeed;
      updateRainbow(elapsed);
    }
    // 海豹太陽永遠待在島的正後方：跟著鏡頭轉，旋轉時「KOKO LAND」字才不會跑出畫面被切掉
    skyRoot.rotation.y = controls.getAzimuthalAngle();
    updateStandees(elapsed);
    updateBillboards();
    renderer.render(scene, camera);
  });
}

init().catch(showFatalError);
