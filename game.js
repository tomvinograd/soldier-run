// בורחים מהמצ - a 3D endless runner: a soldier runs away from the military police.
// Three lanes; swipe left/right = change lane, up = jump, down = slide (in the air: drop fast).
// Hitting the side of something = a stumble: the military police catch up. A second stumble while they are
// close, or running straight into something = caught. Everything is built from simple shapes in code
// (placeholders until real 3D models come).
import * as THREE from './lib/three.module.min.js';

const $ = (id) => document.getElementById(id);
const rnd = Math.random;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (k, dt) => 1 - Math.exp(-k * dt);

const LW = 2.3, LX = [-LW, 0, LW];          // lane centres (x)
const GRAV = 40, JUMP_V = 13;               // jump peak = v*v/2g = 2.1 m, 0.65 s in the air
const PH = 1.8, SLIDE_H = 0.75, PW = 0.32, PD = 0.3, SLIDE_T = 0.62;
const STEP = 1 / 120;
const speedAt = (t) => 13 + 17 * (1 - Math.exp(-t / 120));   // 13 m/s, 20 after a minute, 24 after two, max 30

const LS = {
  get(k, d) { try { const v = localStorage.getItem('soldierrun.' + k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('soldierrun.' + k, String(v)); } catch (e) { /* private window */ } },
};
const SHAL = (() => { try { return window.parent !== window && typeof window.parent.chatOpen === 'function' ? window.parent : null; } catch (e) { return null; } })();

// ---------- renderer, scene, camera, light ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fd0ee);
scene.fog = new THREE.Fog(0xcfe3ee, 70, 210);
const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 320);
const hemi = new THREE.HemisphereLight(0xffffff, 0x9a8455, 1.9);
const sun = new THREE.DirectionalLight(0xfff3dd, 2.4);
sun.position.set(-6, 14, 5);
scene.add(hemi, sun);

function fit() {
  const w = innerWidth, h = innerHeight, aspect = w / h;
  renderer.setSize(w, h, false);
  camera.aspect = aspect;
  // portrait phones: widen the view so all three lanes stay on screen
  camera.fov = clamp((2 * Math.atan(4.4 / (aspect * 9)) * 180) / Math.PI, 55, 82);
  camera.updateProjectionMatrix();
}
addEventListener('resize', fit);
fit();

// ---------- materials, shapes, textures ----------
const MATS = new Map();
const mat = (c, o) => {
  const k = c + (o ? JSON.stringify(o) : '');
  if (!MATS.has(k)) MATS.set(k, new THREE.MeshLambertMaterial(Object.assign({ color: c, flatShading: true }, o || {})));
  return MATS.get(k);
};
const GEOS = new Map();
const boxG = (w, h, d) => {
  const k = w + ',' + h + ',' + d;
  if (!GEOS.has(k)) GEOS.set(k, new THREE.BoxGeometry(w, h, d));
  return GEOS.get(k);
};
function add(parent, geo, material, x, y, z) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x || 0, y || 0, z || 0);
  parent.add(m);
  return m;
}
// a roof-like prism along z: ridge up, base width 1.73r at y = -0.5r*k
function prism(r, len, k) { const g = new THREE.CylinderGeometry(r, r, len, 3, 1); g.rotateX(-Math.PI / 2); g.scale(1, k, 1); return g; }
const box = (p, w, h, d, c, x, y, z) => add(p, boxG(w, h, d), typeof c === 'number' ? mat(c) : c, x, y, z);
function canvasTex(w, h, draw, rep) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  return t;
}
const speckle = (g, w, h, n, base, spread) => {
  for (let i = 0; i < n; i++) {
    const v = base + Math.floor(rnd() * spread);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
  }
};
const heText = (g, txt, x, y, font, color) => { g.font = font; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = 'rtl'; g.fillText(txt, x, y); };

const TX = {
  road: canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#5a5b5e'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 2600, 70, 45);
    g.fillStyle = '#ece6cc';
    for (const x of [91, 164]) g.fillRect(x - 3, 0, 6, 120);
    g.fillStyle = '#e8bd3c'; g.fillRect(5, 0, 6, h); g.fillRect(w - 11, 0, 6, h);
  }, [1, 40]),
  sand: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); speckle(g, w, h, 900, 200, 50); }, [24, 32]),
  stripe: canvasTex(128, 16, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#f4f4f4' : '#d8262b'; g.fillRect(i * 16, 0, 16, h); } }),
  camo: canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#5b6a35'; g.fillRect(0, 0, w, h);
    for (const c of ['#3f4a24', '#7d7a45', '#2f3a1c', '#8a8a55']) for (let i = 0; i < 26; i++) {
      g.fillStyle = c; g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 8 + rnd() * 26, 6 + rnd() * 16, rnd() * 3, 0, 7); g.fill();
    }
    g.strokeStyle = 'rgba(20,25,10,.55)'; g.lineWidth = 2;
    for (let i = 0; i < w; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
  }),
  mp: canvasTex(128, 96, (g, w, h) => { g.fillStyle = '#1f2f55'; g.fillRect(0, 0, w, h); heText(g, 'מצ', w / 2, h / 2 + 4, '900 64px Arial', '#ffffff'); }),
  flag: canvasTex(128, 92, (g, w, h) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#0038b8'; g.fillRect(0, 10, w, 12); g.fillRect(0, h - 22, w, 12);
    g.strokeStyle = '#0038b8'; g.lineWidth = 4;
    const cx = w / 2, cy = h / 2, r = 18;
    for (const a of [0, Math.PI]) { g.beginPath(); for (let i = 0; i < 3; i++) { const t = a - Math.PI / 2 + (i * 2 * Math.PI) / 3; g[i ? 'lineTo' : 'moveTo'](cx + r * Math.cos(t), cy + r * Math.sin(t)); } g.closePath(); g.stroke(); }
  }),
  plate: canvasTex(128, 32, (g, w, h) => { g.fillStyle = '#111'; g.fillRect(0, 0, w, h); heText(g, 'צ 8' + Math.floor(10000 + rnd() * 89999), w / 2, h / 2 + 1, 'bold 22px Arial', '#fff'); }),
  shadow: canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 2, 32, 32, 31); r.addColorStop(0, 'rgba(0,0,0,.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }),
};
const SIGNS = ['שטח צבאי סגור', 'סע לאט - בסיס', 'ש.ג 200 מ׳', 'אסור לברוח!', 'חדר אוכל ←', 'עצור! בדיקה', 'שק"ם פתוח'];
const signTex = SIGNS.map((s) => canvasTex(256, 112, (g, w, h) => {
  g.fillStyle = '#f2ead0'; g.fillRect(0, 0, w, h); g.strokeStyle = '#b3261e'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
  heText(g, s, w / 2, h / 2 + 3, '900 34px Arial', '#2a2a2a');
}));
const iconTex = {
  magnet: canvasTex(128, 128, (g) => {
    g.fillStyle = '#2b2b2b'; g.fillRect(0, 0, 128, 128);
    g.lineWidth = 26; g.strokeStyle = '#e0312b'; g.beginPath(); g.arc(64, 58, 32, Math.PI, 0, true); g.stroke();
    g.fillStyle = '#e0312b'; g.fillRect(19, 56, 26, 30); g.fillRect(83, 56, 26, 30);
    g.fillStyle = '#e8e8e8'; g.fillRect(19, 86, 26, 18); g.fillRect(83, 86, 26, 18);
  }),
  shield: canvasTex(128, 128, (g) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#d8262b'; g.fillRect(52, 14, 24, 64); g.fillRect(32, 34, 64, 24);
    heText(g, 'גימלים', 64, 104, '900 26px Arial', '#1d1d1d');
  }),
  x2: canvasTex(128, 128, (g) => { g.fillStyle = '#1f6f3a'; g.fillRect(0, 0, 128, 128); heText(g, 'x2', 64, 68, '900 70px Arial', '#ffe14a'); }),
};
const POWER = {
  magnet: { n: '🧲 מגנט', t: 10 },
  shield: { n: '🩹 גימלים', t: 25 },
  x2: { n: '✖2 נקודות', t: 12 },
};

// ---------- ground, road, far hills ----------
const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 320), new THREE.MeshLambertMaterial({ color: 0xd9c08a, map: TX.sand }));
ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.02, -130);
const road = new THREE.Mesh(new THREE.PlaneGeometry(8.1, 400), new THREE.MeshLambertMaterial({ map: TX.road }));
road.rotation.x = -Math.PI / 2; road.position.set(0, 0, -150);
scene.add(ground, road);
for (const s of [-1, 1]) {
  const curb = box(scene, 0.35, 0.18, 400, 0xb9b2a0, s * 4.2, 0.09, -150);
  curb.material = mat(0xb9b2a0);
}
const hills = new THREE.Group();
for (let i = 0; i < 14; i++) {
  const r = 18 + rnd() * 26;
  const h = add(hills, new THREE.SphereGeometry(r, 9, 5), mat(0xc9a56a), (rnd() - 0.5) * 380, -r * 0.62, -200 - rnd() * 60);
  h.scale.y = 0.45;
}
scene.add(hills);

// ---------- people ----------
function makeMan(o) {
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const legs = [], arms = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(0.14 * s, 0.92, 0); body.add(hip);
    box(hip, 0.21, 0.82, 0.23, o.pants, 0, -0.41, 0);
    box(hip, 0.23, 0.15, 0.34, o.boot, 0, -0.85, -0.05);
    legs.push(hip);
    const sh = new THREE.Group(); sh.position.set(0.38 * s, 1.5, 0); body.add(sh);
    box(sh, 0.16, 0.6, 0.18, o.shirt, 0, -0.27, 0);
    box(sh, 0.14, 0.14, 0.14, o.skin, 0, -0.63, 0);
    arms.push(sh);
  }
  box(body, 0.6, 0.66, 0.34, o.shirt, 0, 1.25, 0);
  box(body, 0.63, 0.09, 0.37, o.belt, 0, 0.95, 0);
  box(body, 0.32, 0.34, 0.31, o.skin, 0, 1.76, 0);
  box(body, 0.05, 0.05, 0.02, 0x1a1a1a, -0.08, 1.8, -0.16);
  box(body, 0.05, 0.05, 0.02, 0x1a1a1a, 0.08, 1.8, -0.16);
  const helmet = add(body, new THREE.SphereGeometry(0.235, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(o.helmet), 0, 1.88, 0);
  helmet.scale.set(1, 0.9, 1.08);
  box(body, 0.5, 0.03, 0.52, o.helmet, 0, 1.885, 0);
  if (o.pack) {
    box(body, 0.46, 0.56, 0.24, o.pack, 0, 1.3, 0.28);
    box(body, 0.4, 0.14, 0.2, o.packTop, 0, 1.63, 0.27);
    const rifle = box(body, 0.07, 0.95, 0.1, 0x1e1e1e, 0.1, 1.28, 0.43);
    rifle.rotation.z = 0.6;
  }
  if (o.vest) {
    const v = add(body, new THREE.PlaneGeometry(0.5, 0.42), new THREE.MeshBasicMaterial({ map: TX.mp }), 0, 1.3, 0.175);
    v.material.color.setScalar(0.85);
  }
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: TX.shadow, transparent: true, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.03;
  return { root, body, legs, arms, shadow: sh, ph: rnd() * 6 };
}
function pose(m, st, dt, rate) {
  m.ph += dt * rate;
  const s = Math.sin(m.ph);
  const L = m.legs, A = m.arms;
  m.body.position.y = 0; m.body.rotation.x = 0;
  if (st === 'run') {
    L[0].rotation.x = s * 0.95; L[1].rotation.x = -s * 0.95;
    A[0].rotation.x = -s * 0.85; A[1].rotation.x = s * 0.85;
    A[0].rotation.z = A[1].rotation.z = 0;
    m.body.position.y = Math.abs(Math.cos(m.ph)) * 0.07;
    m.body.rotation.x = -0.12;
  } else if (st === 'jump') {
    L[0].rotation.x = -0.9; L[1].rotation.x = 0.5;
    A[0].rotation.x = -2.4; A[1].rotation.x = -2.1;
  } else if (st === 'slide') {
    L[0].rotation.x = -1.3; L[1].rotation.x = -1.0;
    A[0].rotation.x = -2.6; A[1].rotation.x = -2.6;
    m.body.rotation.x = 1.2; m.body.position.y = 0.12;
  } else if (st === 'hands') {
    L[0].rotation.x = L[1].rotation.x = 0;
    A[0].rotation.x = A[1].rotation.x = -Math.PI + 0.15;
    A[0].rotation.z = -0.2; A[1].rotation.z = 0.2;
  } else if (st === 'grab') {
    L[0].rotation.x = s * 0.3; L[1].rotation.x = -s * 0.3;
    A[0].rotation.x = A[1].rotation.x = -1.45;
  } else {   // idle
    L[0].rotation.x = L[1].rotation.x = 0;
    A[0].rotation.x = A[1].rotation.x = 0;
    m.body.position.y = Math.sin(m.ph) * 0.015;
  }
}
const hero = makeMan({ shirt: 0x5f6b3c, pants: 0x55613a, boot: 0x2b2117, belt: 0x3a3424, skin: 0xd9a77c, helmet: 0x4e5a30, pack: 0x4a5530, packTop: 0x3d4628 });
scene.add(hero.root, hero.shadow);
const mps = [0, 1].map((i) => {
  const m = makeMan({ shirt: 0x6b7048, pants: 0x5c6040, boot: 0x1c1c1c, belt: 0x1c1c1c, skin: i ? 0xc68f65 : 0xe0b48e, helmet: 0xf3f3f3, vest: true });
  scene.add(m.root, m.shadow);
  return m;
});

// ---------- pools: obstacles, props, power-ups ----------
const POOL = {};
function take(kind, build) {
  const a = POOL[kind] || (POOL[kind] = []);
  const g = a.pop() || build();
  g.visible = true; g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.scale.set(1, 1, 1);
  if (!g.parent) scene.add(g);
  return g;
}
function give(kind, g) { g.visible = false; (POOL[kind] || (POOL[kind] = [])).push(g); }

// obstacles: origin = middle of the face toward the player, the body goes back (-z) by len
const OB = {
  bags: { hw: 1.0, len: 0.8, y0: 0, y1: 0.85, build() {
    const g = new THREE.Group();
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - (r === 2 ? 1 : 0); i++) {
      const b = box(g, 0.5, 0.28, 0.72, [0xb59b6a, 0xa88d5c, 0xc2a878][(i + r) % 3], -0.76 + i * 0.5 + (r % 2) * 0.25 + (r === 2 ? 0.0 : 0), 0.15 + r * 0.28, -0.4);
      b.rotation.y = (rnd() - 0.5) * 0.12;
    }
    return g;
  } },
  wire: { hw: 1.0, len: 0.7, y0: 0, y1: 0.72, build() {
    const g = new THREE.Group();
    for (const s of [-1, 1]) for (const r of [-0.7, 0.7]) { const p = box(g, 0.08, 0.95, 0.08, 0x6b4a2b, s * 0.95, 0.38, -0.35); p.rotation.x = r; }
    const tg = new THREE.TorusGeometry(0.33, 0.025, 4, 14);
    for (let i = 0; i < 10; i++) { const t = add(g, tg, mat(0x9a9a9a), -0.92 + i * 0.205, 0.36, -0.35); t.rotation.y = Math.PI / 2 + 0.25; }
    return g;
  } },
  boom: { hw: 1.15, len: 0.3, y0: 0.85, y1: 1.22, build() {
    const g = new THREE.Group();
    for (const s of [-1, 1]) { box(g, 0.16, 1.25, 0.16, 0xf0f0f0, s * 1.08, 0.62, -0.15); box(g, 0.2, 0.25, 0.2, 0xd8262b, s * 1.08, 1.3, -0.15); }
    add(g, boxG(2.3, 0.22, 0.12), new THREE.MeshLambertMaterial({ map: TX.stripe }), 0, 1.03, -0.15);
    add(g, new THREE.CylinderGeometry(0.2, 0.2, 0.04, 16), mat(0xd8262b), 0, 1.03, -0.08).rotation.x = Math.PI / 2;
    return g;
  } },
  net: { hw: 1.15, len: 0.4, y0: 1.05, y1: 3.4, build() {
    const g = new THREE.Group();
    for (const s of [-1, 1]) box(g, 0.14, 3.4, 0.14, 0x6b4a2b, s * 1.12, 1.7, -0.2);
    box(g, 2.4, 0.16, 0.16, 0x6b4a2b, 0, 3.4, -0.2);
    const n = add(g, new THREE.PlaneGeometry(2.2, 2.35, 6, 4), new THREE.MeshLambertMaterial({ map: TX.camo, side: THREE.DoubleSide }), 0, 2.2, -0.2);
    const p = n.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, (rnd() - 0.5) * 0.12);
    n.geometry.computeVertexNormals();
    return g;
  } },
  truck: { hw: 1.12, len: 9, y0: 0, y1: 3.2, build() {
    const g = new THREE.Group();
    const O = 0x5b6b3a, T = 0x6f7a4a;
    box(g, 2.0, 0.45, 8.8, 0x2a2a22, 0, 0.75, -4.4);
    box(g, 2.2, 0.5, 6.2, O, 0, 1.2, -3.2);
    box(g, 2.2, 1.7, 6.1, T, 0, 2.3, -3.2);
    box(g, 1.9, 0.25, 6.0, 0x7d8856, 0, 3.2, -3.2);
    box(g, 2.2, 1.9, 2.3, O, 0, 1.95, -7.6);
    box(g, 1.8, 0.7, 0.05, 0x263040, 0, 2.4, -6.43);
    box(g, 2.2, 0.55, 0.1, 0x48552c, 0, 1.2, -0.02);
    for (const s of [-1, 1]) box(g, 0.25, 0.14, 0.06, 0xd82020, s * 0.85, 1.05, 0.04);
    add(g, new THREE.PlaneGeometry(0.62, 0.16), new THREE.MeshBasicMaterial({ map: TX.plate }), 0, 0.72, 0.03);
    const wg = new THREE.CylinderGeometry(0.52, 0.52, 0.36, 14);
    for (const z of [-1.0, -2.2, -7.5]) for (const s of [-1, 1]) add(g, wg, mat(0x1b1b1b), s * 1.0, 0.52, z).rotation.z = Math.PI / 2;
    return g;
  } },
};
const ACT = ['bags', 'wire', 'boom', 'net'];

const PROP = {
  fence() {
    const g = new THREE.Group();
    for (const z of [0, -6]) box(g, 0.12, 2.3, 0.12, 0x6d6d6d, 0, 1.15, z);
    for (const y of [0.7, 1.3, 1.9]) box(g, 0.03, 0.03, 12, 0xa8a8a8, 0, y, -6);
    const tg = new THREE.TorusGeometry(0.22, 0.02, 3, 10);
    for (let i = 0; i < 24; i++) add(g, tg, mat(0x9a9a9a), 0, 2.45, -i * 0.5).rotation.y = Math.PI / 2;
    return g;
  },
  tower() {
    const g = new THREE.Group();
    for (const x of [-1, 1]) for (const z of [-1, 1]) box(g, 0.2, 5, 0.2, 0x6b4a2b, x * 1.1, 2.5, -1.2 + z * 1.1);
    box(g, 2.8, 1.5, 2.8, 0x6e7550, 0, 5.6, -1.2);
    box(g, 2.6, 0.5, 0.05, 0x1d2420, 0, 5.8, 0.21);
    add(g, new THREE.ConeGeometry(2.4, 1.1, 4), mat(0x4b5233), 0, 6.9, -1.2).rotation.y = Math.PI / 4;
    return g;
  },
  barracks() {
    const g = new THREE.Group();
    box(g, 5, 2.8, 9, 0xd8cfb2, 0, 1.4, -4.5);
    add(g, prism(3.0, 9.4, 0.45), mat(0x7c3b2a), 0, 2.8 + 1.5 * 0.45, -4.5);
    for (const z of [-1.8, -4.5, -7.2]) for (const s of [-1, 1]) box(g, 0.05, 0.8, 1.2, 0x34404a, s * 2.52, 1.7, z);
    box(g, 1.1, 2, 0.06, 0x5a4030, 0, 1, 0.02);
    return g;
  },
  tent() {
    const g = new THREE.Group();
    add(g, prism(1.9, 4.6, 0.7), mat(0x6f7a4a), 0, 0.95 * 0.7, -2.3);
    box(g, 0.8, 1.1, 0.05, 0x3a4024, 0, 0.55, 0.02);
    return g;
  },
  tank() {
    const g = new THREE.Group();
    for (const x of [-1, 1]) for (const z of [-0.6, -2.4]) box(g, 0.2, 2.2, 0.2, 0x6b6b6b, x * 1.0, 1.1, z);
    add(g, new THREE.CylinderGeometry(1.4, 1.4, 2.2, 14), mat(0xcfd4cf), 0, 3.2, -1.5);
    return g;
  },
  flag() {
    const g = new THREE.Group();
    add(g, new THREE.CylinderGeometry(0.06, 0.08, 7, 6), mat(0xdedede), 0, 3.5, 0);
    const f = add(g, new THREE.PlaneGeometry(1.8, 1.3, 4, 1), new THREE.MeshLambertMaterial({ map: TX.flag, side: THREE.DoubleSide }), 0.95, 6.2, 0);
    f.rotation.y = 0.25;
    return g;
  },
  sign() {
    const g = new THREE.Group();
    for (const s of [-1, 1]) box(g, 0.1, 2.0, 0.1, 0x777777, s * 1.2, 1.0, -0.05);
    g.userData.face = add(g, new THREE.PlaneGeometry(2.8, 1.22), new THREE.MeshLambertMaterial({ map: signTex[0] }), 0, 2.1, 0);
    return g;
  },
  container() {
    const g = new THREE.Group();
    const c = pick([0x3e5a7a, 0x7a3e2e, 0x5b6b3a, 0x8a7a40]);
    box(g, 2.4, 2.6, 6, c, 0, 1.3, -3);
    for (let i = 0; i < 10; i++) box(g, 2.46, 2.4, 0.08, c, 0, 1.3, -0.3 - i * 0.6).material = mat(new THREE.Color(c).multiplyScalar(0.8).getHex());
    return g;
  },
  jeep() {
    const g = new THREE.Group();
    box(g, 1.8, 0.9, 3.8, 0x5b6b3a, 0, 1.0, -1.9);
    box(g, 1.7, 0.8, 1.8, 0x6f7a4a, 0, 1.85, -2.4);
    const wg = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12);
    for (const z of [-0.7, -3.1]) for (const s of [-1, 1]) add(g, wg, mat(0x1b1b1b), s * 0.88, 0.42, z).rotation.z = Math.PI / 2;
    box(g, 0.3, 0.2, 0.06, 0xffe9a0, -0.6, 1.1, 0.02); box(g, 0.3, 0.2, 0.06, 0xffe9a0, 0.6, 1.1, 0.02);
    return g;
  },
  palm() {
    const g = new THREE.Group();
    let y = 0;
    for (let i = 0; i < 6; i++) { const s = add(g, new THREE.CylinderGeometry(0.2 - i * 0.015, 0.24 - i * 0.015, 1, 6), mat(0x8a6a42), i * 0.07, y + 0.5, 0); s.rotation.z = -0.07; y += 0.97; }
    for (let i = 0; i < 7; i++) {
      const l = add(g, new THREE.ConeGeometry(0.35, 2.6, 4), mat(0x4f8a35), 0.42, y, 0);
      l.rotation.z = Math.PI / 2 + 0.5; l.rotation.y = (i / 7) * Math.PI * 2;
      l.position.x = 0.42 + Math.cos(l.rotation.y) * 0.9; l.position.z = -Math.sin(l.rotation.y) * 0.9;
      l.rotation.order = 'YZX';
    }
    return g;
  },
  rock() {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) { const r = add(g, new THREE.DodecahedronGeometry(0.5 + rnd() * 0.9, 0), mat(0x9c8466), (rnd() - 0.5) * 2, 0.2, -rnd() * 2); r.scale.y = 0.6; r.rotation.set(rnd(), rnd(), rnd()); }
    return g;
  },
  tankV() {
    const g = new THREE.Group();
    box(g, 2.8, 1.0, 6, 0x6a6a45, 0, 0.9, -3);
    for (const s of [-1, 1]) box(g, 0.6, 0.8, 6.2, 0x2e2e26, s * 1.55, 0.55, -3);
    box(g, 1.8, 0.8, 2.4, 0x77774e, 0, 1.8, -3.4);
    add(g, new THREE.CylinderGeometry(0.1, 0.12, 3.2, 8), mat(0x55553a), 0, 1.9, -0.6).rotation.x = Math.PI / 2;
    return g;
  },
  lamp() {
    const g = new THREE.Group();
    box(g, 0.12, 5, 0.12, 0x4a4a4a, 0, 2.5, 0);
    box(g, 1.3, 0.1, 0.12, 0x4a4a4a, 0, 5, 0).userData.arm = 1;
    const b = add(g, new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff0b0 }), 0, 4.85, 0);
    b.userData.bulb = 1;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.shadow, color: 0xffe9a0, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 }));
    glow.scale.set(3, 3, 1); glow.position.set(0, 4.85, 0); g.add(glow);
    g.userData.glow = glow;
    return g;
  },
};
// what grows beside the road in each part of the run
const THEMES = [
  { name: '📍 הבסיס', sky: 0x9fd0ee, fog: 0xcfe3ee, ground: 0xd9c08a, hill: 0xc9a56a, hs: 0xffffff, hg: 0x9a8455, hi: 1.9, sc: 0xfff3dd, si: 2.4, fence: true,
    props: [['barracks', 3, 9, 13], ['tower', 2, 7.5, 9], ['tent', 3, 8, 12], ['tank', 1, 8, 12], ['flag', 1, 7, 9], ['sign', 2, 6.2, 6.6], ['container', 2, 8, 13], ['jeep', 2, 7, 10]] },
  { name: '📍 כביש המדבר', sky: 0xf3b781, fog: 0xf0c9a0, ground: 0xe2ab6c, hill: 0xd99a5a, hs: 0xffe2c4, hg: 0xa0703f, hi: 1.7, sc: 0xffc896, si: 2.5, fence: false,
    props: [['palm', 4, 6.5, 14], ['rock', 4, 6.5, 16], ['sign', 1, 6.2, 6.6], ['tankV', 1, 9, 14], ['jeep', 1, 7, 10]] },
  { name: '📍 סיור לילה', sky: 0x0d1830, fog: 0x15233f, ground: 0x6a6550, hill: 0x2a3040, hs: 0x8ea6e0, hg: 0x2a2a30, hi: 1.0, sc: 0x9fb4ff, si: 0.9, fence: true, lamps: true,
    props: [['barracks', 3, 9, 13], ['tower', 2, 7.5, 9], ['container', 3, 8, 13], ['tent', 2, 8, 12], ['jeep', 1, 7, 10]] },
];
const ZONE_LEN = 900;
const zoneOf = (d) => Math.floor(Math.max(0, d) / ZONE_LEN) % THEMES.length;

// ---------- coins (one instanced mesh) ----------
const MAXC = 220;
const coinGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.08, 18);
coinGeo.rotateX(Math.PI / 2);
const coinMesh = new THREE.InstancedMesh(coinGeo, new THREE.MeshLambertMaterial({ color: 0xffc83d, emissive: 0x6a4200 }), MAXC);
coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
coinMesh.frustumCulled = false;
scene.add(coinMesh);
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(1, 1, 1), ZERO = new THREE.Vector3(0, 0, 0);

// ---------- game state ----------
const S = {
  state: 'menu', paused: false, t: 0, dist: 0, spd: 0, score: 0, coins: 0,
  lane: 1, prevLane: 1, x: 0, y: 0, vy: 0, air: false, drop: false, slide: 0, inv: 0,
  chaseUntil: -1, chaseC: 1, caughtT: 0, pw: { magnet: 0, shield: 0, x2: 0 },
  genD: 0, lastEnd: 0, nextPow: 0, propD: [0, 0], fenceD: 0, lampD: 0, zone: 0, shake: 0,
  tut: LS.get('tut', '') !== 'done', hinted: {},
};
let OBS = [], PROPS = [], COINS = [], POWS = [];

function clearTrack() {
  for (const o of OBS) give(o.kind, o.g);
  for (const p of POWS) give('pow', p.g);
  OBS = []; POWS = []; COINS = [];
}

function spawnObs(kind, lane, d) {
  const def = OB[kind];
  const g = take(kind, def.build);
  const o = { kind, g, lane, x: LX[lane], d, len: def.len, hw: def.hw, y0: def.y0, y1: def.y1, pd: false, px: false, dead: false };
  OBS.push(o);
  return o;
}
function coinAt(d, lane, y) { if (COINS.length < MAXC) COINS.push({ d, x: LX[lane], y, got: false }); }
function coinLine(lane, d0, d1, y) { for (let d = d0; d <= d1; d += 2.4) coinAt(d, lane, y === undefined ? 0.9 : y); }
function spawnPow(lane, d) {
  const type = pick(Object.keys(POWER));
  const g = take('pow', () => {
    const gg = new THREE.Group();
    const b = add(gg, boxG(0.7, 0.7, 0.7), new THREE.MeshBasicMaterial({ map: iconTex.magnet }), 0, 0, 0);
    const ring = add(gg, new THREE.TorusGeometry(0.62, 0.05, 6, 24), new THREE.MeshBasicMaterial({ color: 0xffe14a }), 0, 0, 0);
    gg.userData = { b, ring };
    return gg;
  });
  g.userData.b.material.map = iconTex[type]; g.userData.b.material.needsUpdate = true;
  POWS.push({ g, type, d, x: LX[lane], got: false });
}

// one row of obstacles, then a gap that grows with the speed
function genRow() {
  const d = S.genD;
  const spd = speedAt(S.t + Math.max(0, d - S.dist) / Math.max(S.spd, 8));
  const gap = Math.max(17, spd * 1.3) + rnd() * 9;
  if (d < 70) { coinLine(1, d, d + gap - 3); S.lastEnd = d; S.genD = d + gap; return; }
  const lvl = clamp((d - 70) / 2600, 0, 1);
  const lanes = [null, null, null];
  const r = rnd(), anyT = () => (rnd() < 0.3 ? 'truck' : pick(ACT));
  if (r < 0.4 - lvl * 0.2) lanes[Math.floor(rnd() * 3)] = anyT();
  else if (r < 0.8 || d < 300) {
    const free = Math.floor(rnd() * 3);
    for (let i = 0; i < 3; i++) if (i !== free) lanes[i] = rnd() < 0.45 ? 'truck' : pick(ACT);
    if (rnd() < lvl * 0.45) lanes[free] = pick(ACT);
  } else for (let i = 0; i < 3; i++) lanes[i] = anyT();
  if (lanes.every((t) => t === 'truck')) lanes[Math.floor(rnd() * 3)] = pick(ACT);
  let maxLen = 1;
  lanes.forEach((t, i) => { if (t) maxLen = Math.max(maxLen, spawnObs(t, i, d).len); });
  // a power-up in an open lane now and then, or coins
  const open = [0, 1, 2].filter((i) => !lanes[i]);
  let powLane = -1;
  if (d > S.nextPow && open.length && d - 6 > S.lastEnd + 2) {
    powLane = pick(open); spawnPow(powLane, d - 6);
    S.nextPow = d + 380 + rnd() * 320;
  }
  if (rnd() < 0.8) {
    const cands = [0, 1, 2].filter((i) => i !== powLane && lanes[i] !== 'truck');
    if (cands.length) {
      const cl = pick(cands), t = lanes[cl];
      if (!t) coinLine(cl, Math.max(S.lastEnd + 2, d - gap * 0.7), d + maxLen - 1);
      else if (t === 'bags' || t === 'wire') for (let k = -3; k <= 3; k++) coinAt(d + 0.4 + k * 1.5, cl, 0.9 + 2.0 * (1 - (k / 3.6) ** 2));
      else coinLine(cl, d - 4, d + 3, 0.45);
    }
  }
  S.lastEnd = d + maxLen;
  S.genD = d + maxLen + gap;
}

function spawnProps() {
  const ahead = S.dist + 200;
  for (const side of [0, 1]) {
    while (S.propD[side] < ahead) {
      const d = S.propD[side], th = THEMES[zoneOf(d)];
      const list = [];
      for (const [k, w, x0, x1] of th.props) for (let i = 0; i < w; i++) list.push([k, x0, x1]);
      const [kind, x0, x1] = pick(list);
      const g = take(kind, PROP[kind]);
      const sx = side ? 1 : -1;
      const x = sx * (x0 + rnd() * (x1 - x0));
      if (kind === 'sign') { g.userData.face.material.map = pick(signTex); g.userData.face.material.needsUpdate = true; }
      if (kind === 'flag' || kind === 'palm') g.rotation.y = rnd() * 6;
      else if (kind !== 'sign') g.rotation.y = sx * (kind === 'barracks' || kind === 'container' ? 0 : (rnd() - 0.5) * 0.5);
      PROPS.push({ kind, g, x, d });
      const len = { barracks: 10, container: 7, tankV: 7, tent: 5, tank: 4, tower: 4, jeep: 5 }[kind] || 3;
      S.propD[side] = d + len + 4 + rnd() * 12;
    }
  }
  while (S.fenceD < ahead) {
    if (THEMES[zoneOf(S.fenceD)].fence) for (const s of [-1, 1]) PROPS.push({ kind: 'fence', g: take('fence', PROP.fence), x: s * 5.6, d: S.fenceD });
    S.fenceD += 12;
  }
  while (S.lampD < ahead) {
    if (THEMES[zoneOf(S.lampD)].lamps) for (const s of [-1, 1]) {
      const g = take('lamp', PROP.lamp);
      g.rotation.y = s > 0 ? Math.PI : 0;
      PROPS.push({ kind: 'lamp', g, x: s * 4.9, d: S.lampD });
    }
    S.lampD += 24;
  }
}

// ---------- theme colours (blend in when a new part starts) ----------
const COL = { sky: new THREE.Color(), fog: new THREE.Color(), ground: new THREE.Color(), hill: new THREE.Color(), hs: new THREE.Color(), hg: new THREE.Color(), sc: new THREE.Color() };
const cA = new THREE.Color(), cB = new THREE.Color();
function applyTheme(dt) {
  const th = THEMES[S.zone], k = dt < 0 ? 1 : damp(1.2, dt);
  const mix = (c, hex) => c.lerp(cB.set(hex), k);
  mix(scene.background, th.sky); mix(scene.fog.color, th.fog); mix(ground.material.color, th.ground);
  mix(hills.children[0].material.color, th.hill);
  mix(hemi.color, th.hs); mix(hemi.groundColor, th.hg); mix(sun.color, th.sc);
  hemi.intensity += (th.hi - hemi.intensity) * k; sun.intensity += (th.si - sun.intensity) * k;
  road.material.color.lerp(cA.setScalar(th.lamps ? 0.55 : 1), k);
}

// ---------- sound (made in the browser, no files) ----------
let AC = null, muted = LS.get('mute', '0') === '1';
function audio() {
  if (AC) return AC;
  const C = window.AudioContext || window.webkitAudioContext;
  if (C) AC = new C();
  return AC;
}
function tone(f, dur, type, vol, slide, delay) {
  if (muted || !AC) return;
  const t = AC.currentTime + (delay || 0), o = AC.createOscillator(), g = AC.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(f * slide, t + dur);
  g.gain.setValueAtTime(vol || 0.12, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.03);
}
let noiseBuf = null;
function noise(dur, vol, freq, delay) {
  if (muted || !AC) return;
  if (!noiseBuf) { noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate); const a = noiseBuf.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = rnd() * 2 - 1; }
  const t = AC.currentTime + (delay || 0), s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = freq || 800;
  g.gain.setValueAtTime(vol || 0.2, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  s.connect(f).connect(g).connect(AC.destination); s.start(t); s.stop(t + dur + 0.03);
}
function whistle(delay) {
  if (muted || !AC) return;
  for (const [st, du] of [[0, 0.22], [0.3, 0.5]]) {
    const t = AC.currentTime + (delay || 0) + st, o = AC.createOscillator(), l = AC.createOscillator(), lg = AC.createGain(), g = AC.createGain();
    o.type = 'square'; o.frequency.value = 2650; l.frequency.value = 38; lg.gain.value = 140;
    l.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(0.0005, t); g.gain.linearRampToValueAtTime(0.05, t + 0.02); g.gain.setValueAtTime(0.05, t + du - 0.04); g.gain.linearRampToValueAtTime(0.0005, t + du);
    o.connect(g).connect(AC.destination); o.start(t); l.start(t); o.stop(t + du + 0.02); l.stop(t + du + 0.02);
  }
}
const SFX = {
  coin: () => { tone(1320, 0.07, 'square', 0.035); tone(1980, 0.12, 'square', 0.03, 0, 0.06); },
  jump: () => tone(260, 0.2, 'triangle', 0.14, 2.4),
  slide: () => noise(0.28, 0.16, 1200),
  land: () => noise(0.08, 0.1, 400),
  lane: () => noise(0.06, 0.05, 2500),
  bump: () => { noise(0.25, 0.35, 260); tone(140, 0.25, 'sine', 0.25, 0.5); },
  crash: () => { noise(0.5, 0.5, 300); tone(110, 0.5, 'sawtooth', 0.12, 0.4); },
  power: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.14, 'square', 0.04, 0, i * 0.07)),
};
function setMute(m) { muted = m; LS.set('mute', m ? '1' : '0'); $('muteBtn').textContent = m ? '🔇' : '🔊'; }
setMute(muted);
$('muteBtn').onclick = (e) => { e.stopPropagation(); setMute(!muted); };

// ---------- HUD ----------
let toastT = 0;
function toast(msg, sec) { const el = $('toast'); el.textContent = msg; el.classList.remove('off'); toastT = sec || 1.6; }
let hintT = 0;
function hint(msg) { $('hint').textContent = msg; $('hint').hidden = false; hintT = 1.4; }
const HUD = { score: -1, coins: -1, pows: '' };
function drawHud() {
  const sc = Math.floor(S.score);
  if (sc !== HUD.score) { HUD.score = sc; $('score').textContent = sc; }
  if (S.coins !== HUD.coins) { HUD.coins = S.coins; $('coinN').textContent = S.coins; }
  const act = Object.keys(POWER).filter((k) => S.pw[k] > 0);
  const sig = act.join(',');
  if (sig !== HUD.pows) { HUD.pows = sig; $('pows').innerHTML = act.map((k) => `<div class="pow" data-k="${k}">${POWER[k].n}<i></i></div>`).join(''); }
  for (const el of $('pows').children) el.querySelector('i').style.width = clamp((100 * S.pw[el.dataset.k]) / POWER[el.dataset.k].t, 0, 100) + '%';
}

// ---------- screens ----------
const SCREENS = ['menu', 'pause', 'over', 'ranks'];
function show(id) { for (const s of SCREENS) $(s).hidden = s !== id; $('hud').hidden = !(id === '' || id === 'pause'); $('pows').hidden = $('hud').hidden; }
function bestLine() { const b = +LS.get('best', 0); $('bestLine').textContent = b ? '🏆 השיא שלך: ' + b : ''; }
$('name').value = LS.get('name', '');
$('name').addEventListener('input', () => LS.set('name', $('name').value.trim()));
const myName = () => ($('name').value.trim() || 'חייל').slice(0, 12);

function resetWorld() {   // a fresh road from metre 0 (props too, so every run starts in the base)
  clearTrack();
  for (const p of PROPS) give(p.kind, p.g);
  PROPS = [];
  Object.assign(S, { dist: 0, propD: [-30, -30], fenceD: -36, lampD: -48, zone: 0 });
}
function resetRun() {
  resetWorld();
  Object.assign(S, { t: 0, score: 0, coins: 0, lane: 1, prevLane: 1, x: 0, y: 0, vy: 0, air: false, drop: false, slide: 0, inv: 0,
    chaseUntil: 3, chaseC: 1, caughtT: 0, pw: { magnet: 0, shield: 0, x2: 0 }, genD: 30, lastEnd: 0, nextPow: 250, shake: 0, hinted: {} });
  hero.root.rotation.set(0, 0, 0);
}
function start() {
  const a = audio();
  if (a && a.state === 'suspended') a.resume();
  LS.set('name', $('name').value.trim());
  resetRun();
  S.state = 'play'; S.paused = false;
  show('');
  whistle(0.1);
  toast('🏃 רוצו! המצ מאחוריכם', 1.8);
}
function pause() { if (S.state !== 'play' || S.paused) return; S.paused = true; show('pause'); }
window.SR_PAUSE = pause;   // Shalishoot calls it when the player leaves the game's frame
function resume() { S.paused = false; show(''); last = performance.now(); }
function toMenu() { S.state = 'menu'; S.paused = false; resetWorld(); show('menu'); bestLine(); hero.root.rotation.set(0, 0, 0); }
$('playBtn').onclick = start;
$('againBtn').onclick = start;
$('pauseBtn').onclick = (e) => { e.stopPropagation(); pause(); };
$('resumeBtn').onclick = resume;
$('quitBtn').onclick = toMenu;
$('overMenuBtn').onclick = toMenu;
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

const CAUGHT_LINES = ['המצ תפס אותך - 7 ימי מחבוש 😬', 'נתפסת! חוזרים לבסיס...', 'נשפטת על בריחה. בפעם הבאה מהר יותר!', 'סוף הריצה - המצ לא סולח', 'נתפסת. איפה הגימלים כשצריך אותם?'];
function caught() {
  if (S.state !== 'play') return;
  S.state = 'caught'; S.caughtT = 0; S.shake = 0.5;
  SFX.crash(); whistle(0.35);
  $('hint').hidden = true;
}
function finish() {
  S.state = 'over';
  const score = Math.floor(S.score), best = +LS.get('best', 0), rec = score > best;
  if (rec) LS.set('best', score);
  if (S.tut) { S.tut = false; LS.set('tut', 'done'); }
  $('overTitle').textContent = '🚨 נתפסת!';
  $('overLine').textContent = pick(CAUGHT_LINES);
  $('overScore').textContent = score;
  $('overCoins').innerHTML = '<span class="coin"></span> ' + S.coins;
  $('overMeters').textContent = '🏃 ' + Math.floor(S.dist) + ' מ׳';
  $('overRec').hidden = !(rec && score > 0);
  $('overBest').textContent = rec ? '' : 'השיא שלך: ' + best;
  show('over');
  const su = SHAL && typeof SHAL.shalU === 'function' ? SHAL.shalU() : '';
  const row = { s: score, c: S.coins, m: Math.floor(S.dist), n: myName() };
  if (su) row.su = su;
  if (score > 0 && !LOCAL) fbPost(TOPIC, row).then(() => { BD.cache = null; if (rec && su) recCheck(score, best, row.n); });
}

// ---------- input: swipes and keys ----------
function act(dir) {
  if (S.state !== 'play' || S.paused) return;
  if (dir === 'L' || dir === 'R') {
    const nl = clamp(S.lane + (dir === 'R' ? 1 : -1), 0, 2);
    if (nl !== S.lane) { S.prevLane = S.lane; S.lane = nl; SFX.lane(); }
  } else if (dir === 'U') {
    if (!S.air) { S.air = true; S.vy = JUMP_V; S.slide = 0; SFX.jump(); }
  } else if (dir === 'D') {
    if (S.air) { S.drop = true; S.vy = Math.min(S.vy, -8); } else { S.slide = SLIDE_T; SFX.slide(); }
  }
}
let sw = null;
canvas.addEventListener('pointerdown', (e) => { sw = { x: e.clientX, y: e.clientY, done: false }; });
addEventListener('pointermove', (e) => {
  if (!sw || sw.done) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  if (Math.hypot(dx, dy) < 26) return;
  sw.done = true;
  act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : dy < 0 ? 'U' : 'D');
});
addEventListener('pointerup', () => { sw = null; });
addEventListener('pointercancel', () => { sw = null; });
addEventListener('keydown', (e) => {
  const k = { ArrowLeft: 'L', a: 'L', ArrowRight: 'R', d: 'R', ArrowUp: 'U', w: 'U', ' ': 'U', ArrowDown: 'D', s: 'D' }[e.key];
  if (k && S.state === 'play') { e.preventDefault(); act(k); }
  if (e.key === 'Escape' || e.key === 'p') { if (S.paused) resume(); else pause(); }
});

// ---------- the simulation (fixed steps) ----------
function stumble() {
  if (S.t < S.chaseUntil) return caught();
  S.chaseUntil = S.t + 7; S.shake = 0.35; S.inv = 0.4;
  S.lane = S.prevLane;
  SFX.bump(); whistle(0.15);
  toast('⚠️ המצ מתקרב!');
}
function hit(o, side) {
  if (window.SR_GOD) return;   // tests only
  if (side) return stumble();
  if (S.pw.shield > 0) {
    S.pw.shield = 0; S.inv = 1; o.dead = true; o.g.visible = false; S.shake = 0.3;
    SFX.bump(); toast('🩹 הגימלים הצילו אותך!');
    return;
  }
  caught();
}
function step(dt) {
  if (S.state === 'play') {
    S.t += dt;
    S.spd = speedAt(S.t);
    const mult = S.pw.x2 > 0 ? 2 : 1;
    S.dist += S.spd * dt;
    S.score += S.spd * dt * 0.5 * mult;
  } else if (S.state === 'caught') {
    S.caughtT += dt;
    S.spd *= Math.exp(-dt * 7);
    S.dist += S.spd * dt;
    if (S.caughtT > 1.9) finish();
  } else {
    S.spd = S.state === 'menu' ? 7 : 0;
    S.dist += S.spd * dt;
  }
  // body
  S.x += (LX[S.lane] - S.x) * damp(16, dt);
  if (S.air) {
    S.vy -= GRAV * (S.drop ? 2.4 : 1) * dt; S.y += S.vy * dt;
    if (S.y <= 0) { S.y = 0; S.air = false; S.vy = 0; SFX.land(); if (S.drop) { S.drop = false; S.slide = SLIDE_T; SFX.slide(); } }
  }
  if (S.slide > 0) S.slide -= dt;
  if (S.inv > 0) S.inv -= dt;
  if (S.state !== 'play') return;
  for (const k in S.pw) if (S.pw[k] > 0) S.pw[k] -= dt;
  // obstacles
  const h = S.slide > 0 ? SLIDE_H : PH;
  for (const o of OBS) {
    if (o.dead || o.d > S.dist + 3 || o.d + o.len < S.dist - 3) { o.pd = o.px = false; continue; }
    const dOv = S.dist + PD > o.d && S.dist - PD < o.d + o.len;
    const xOv = Math.abs(S.x - o.x) < o.hw + PW;
    const yOv = S.y < o.y1 && S.y + h > o.y0;
    if (dOv && xOv && yOv && S.inv <= 0) { hit(o, o.pd && !o.px); if (S.state !== 'play') return; }
    o.pd = dOv; o.px = xOv;
    // first runs: say what to do with what is coming in my lane
    if (S.tut && !S.hinted[o.kind] && o.lane === S.lane && o.d - S.dist < S.spd * 1.1 && o.d > S.dist) {
      S.hinted[o.kind] = 1;
      hint({ bags: '⬆ החליקו למעלה - קפיצה', wire: '⬆ קופצים מעל הגדר', boom: '⬆ קפיצה או ⬇ התכופפות', net: '⬇ החליקו למטה - מתכופפים', truck: '⬅ ➡ עוברים נתיב' }[o.kind]);
    }
  }
  // coins
  const mag = S.pw.magnet > 0;
  for (const c of COINS) {
    if (c.got) continue;
    const ahead = c.d - S.dist;
    if (mag && ahead < 16 && ahead > -1) { const k = damp(9, dt); c.x += (S.x - c.x) * k; c.y += (S.y + 1 - c.y) * k; c.d -= ahead * k; }
    if (Math.abs(c.d - S.dist) < 0.8 && Math.abs(c.x - S.x) < 0.85 && c.y > S.y - 0.3 && c.y < S.y + h + 0.4) {
      c.got = true; S.coins++; S.score += 5 * (S.pw.x2 > 0 ? 2 : 1); SFX.coin();
    }
  }
  for (const p of POWS) {
    if (p.got) continue;
    if (Math.abs(p.d - S.dist) < 0.9 && Math.abs(p.x - S.x) < 0.9 && S.y < 1.6) {
      p.got = true; p.g.visible = false; S.pw[p.type] = POWER[p.type].t; SFX.power(); toast(POWER[p.type].n + '!');
    }
  }
  if (S.tut && S.t < 0.1) hint('⬅ ➡ החליקו הצידה להחלפת נתיב');
}

function recycle() {
  const back = S.dist - 14;
  OBS = OBS.filter((o) => { if (o.d + o.len < back) { give(o.kind, o.g); return false; } return true; });
  POWS = POWS.filter((p) => { if (p.d < back) { give('pow', p.g); return false; } return true; });
  COINS = COINS.filter((c) => !c.got && c.d > back);
  PROPS = PROPS.filter((p) => { if (p.d < S.dist - 30) { give(p.kind, p.g); return false; } return true; });
}

// ---------- drawing ----------
const camPos = new THREE.Vector3(5, 2.6, -6), camLook = new THREE.Vector3(0, 1.2, 0), wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3();
function placeMan(m, x, y, z, rotY) {
  m.root.position.set(x, y, z); m.root.rotation.y = rotY || 0;
  m.shadow.position.set(x, 0.03, z);
  const s = clamp(1 - y * 0.25, 0.4, 1); m.shadow.scale.set(s, s, s);
}
function draw(dt) {
  const D = S.dist;
  for (const o of OBS) o.g.position.set(o.x, 0, -(o.d - D));
  for (const p of PROPS) p.g.position.set(p.x, 0, -(p.d - D));
  const tt = performance.now() / 1000;
  for (const p of POWS) { p.g.position.set(p.x, 1.0 + Math.sin(tt * 3) * 0.15, -(p.d - D)); p.g.userData.b.rotation.y = tt * 2; p.g.userData.ring.rotation.y = -tt * 1.5; }
  let n = 0;
  tmpQ.setFromEuler(tmpE.set(0, tt * 3, 0));
  for (const c of COINS) {
    if (c.got || n >= MAXC) continue;
    tmpV.set(c.x, c.y, -(c.d - D));
    if (tmpV.z < -200) continue;
    tmpM.compose(tmpV, tmpQ, tmpS); coinMesh.setMatrixAt(n++, tmpM);
  }
  tmpM.compose(ZERO, tmpQ, tmpV.set(0, 0, 0));
  for (let i = n; i < coinMesh.count; i++) coinMesh.setMatrixAt(i, tmpM);
  coinMesh.instanceMatrix.needsUpdate = true;
  TX.road.offset.y = D / 10; TX.sand.offset.y = D / 10;
  // hero
  const rate = 7 + S.spd * 0.42;
  if (S.state === 'menu' || S.state === 'icon') pose(hero, 'run', dt, 6.5);
  else if (S.state === 'caught' || S.state === 'over') {
    pose(hero, S.caughtT > 0.35 || S.state === 'over' ? 'hands' : 'run', dt, rate);
    hero.root.rotation.y += (Math.PI - hero.root.rotation.y) * damp(5, dt);
  } else pose(hero, S.air ? 'jump' : S.slide > 0 ? 'slide' : 'run', dt, rate);
  placeMan(hero, S.x, S.y, 0, hero.root.rotation.y);
  if (S.inv > 0 && S.state === 'play') hero.root.visible = Math.floor(tt * 14) % 2 === 0; else hero.root.visible = true;
  // the military police: right behind when chasing, far back otherwise
  const chasing = S.state === 'menu' || S.state === 'icon' || S.state === 'caught' || S.state === 'over' || S.t < S.chaseUntil;
  S.chaseC += ((chasing ? 1 : 0) - S.chaseC) * damp(chasing ? 3 : 0.7, dt);
  const near = S.state === 'caught' || S.state === 'over';
  mps.forEach((m, i) => {
    const side = i ? 1 : -1;
    const z = near ? 1.15 + i * 0.25 : S.state === 'menu' || S.state === 'icon' ? 3.2 + i * 0.6 : 1.9 + i * 0.5 + (1 - S.chaseC) * 9;
    const tx = S.x + side * (near ? 0.75 : 0.85);
    m.root.position.x += (tx - m.root.position.x) * damp(near ? 6 : 4, dt);
    placeMan(m, m.root.position.x, 0, z, 0);
    pose(m, near && S.caughtT > 0.6 ? 'grab' : 'run', dt, S.state === 'menu' ? 6.5 : rate * 0.95);
    m.root.visible = m.shadow.visible = z < 11;
  });
  // camera
  if (S.state === 'icon') {
    wantPos.set(1.5, 2.1, -3.1); wantLook.set(0.1, 1.45, 1.0);
  } else if (S.state === 'menu') {
    const a = Math.sin(tt * 0.25) * 0.5;
    wantPos.set(3.8 * Math.cos(a) + 0.5, 2.3, -5.6 - Math.sin(a) * 1.5); wantLook.set(0, 1.35, 1.2);
  } else if (S.state === 'caught' || S.state === 'over') {
    wantPos.set(S.x + 1.6, 3.0, 5.2); wantLook.set(S.x, 1.1, 0.4);
  } else {
    wantPos.set(S.x * 0.6, 5.2 + S.y * 0.3, 6.6); wantLook.set(S.x * 0.7, 0.1 + S.y * 0.35, -9);
  }
  const k = damp(S.state === 'play' ? 7 : 2.5, dt);
  camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
  camera.position.copy(camPos);
  if (S.shake > 0) { S.shake -= dt; camera.position.x += (rnd() - 0.5) * S.shake * 0.8; camera.position.y += (rnd() - 0.5) * S.shake * 0.8; }
  camera.lookAt(camLook);
  renderer.render(scene, camera);
}

// ---------- main loop ----------
let last = performance.now(), acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.5 && S.state === 'play' && !S.paused) { pause(); dt = 0; }   // the tab or frame was away
  dt = Math.min(dt, 0.1);
  if (!S.paused) {
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 14) { step(STEP); acc -= STEP; n++; }
    if (n >= 14) acc = 0;
    if (S.state === 'play') { while (S.genD < S.dist + 190) genRow(); }
    spawnProps(); recycle();
    const z = zoneOf(S.dist);
    if (z !== S.zone) { S.zone = z; if (S.state === 'play') toast(THEMES[z].name, 2); }
    applyTheme(dt);
    if (toastT > 0 && (toastT -= dt) <= 0) $('toast').classList.add('off');
    if (hintT > 0 && (hintT -= dt) <= 0) $('hint').hidden = true;
  }
  if (S.state === 'play' || S.state === 'caught') drawHud();
  draw(S.paused ? 0 : dt);
}
resetWorld();
if (/[?&]icon(=|&|$)/.test(location.search)) {   // ?icon: a still picture for the app icon (made once by a script)
  document.body.classList.add('iconmode'); S.state = 'icon';
}
S.zone = zoneOf(0); applyTheme(-1);
show('menu'); bestLine();
requestAnimationFrame(frame);

// ---------- score board (the same Firebase database as Shalishoot) ----------
const FB = { key: 'AIzaSyCPNEfi4e5nUel_k9FMiUMkdGZL1-I5Rc4', db: 'https://glimmerisle-93c86-default-rtdb.europe-west1.firebasedatabase.app' };
const net = (u, o) => (window.SHAL_FETCH || fetch)(u, o);
const FBK = 'soldierrun.fb';
const TOPIC = 'srun1';   // scores {s, c: coins, m: metres, n: name, su: Shalishoot id}
const LOCAL = /^(localhost|127\.)/.test(location.hostname);   // test copies never post scores
let FBS = {}; try { FBS = JSON.parse(localStorage.getItem(FBK)) || {}; } catch (e) { FBS = {}; }
let fbId = '', fbExp = 0, fbP = null;
const SRV = { off: 0 };
function fbTok(force) {
  if (!force && fbId && Date.now() < fbExp) return Promise.resolve(fbId);
  if (fbP) return fbP;
  fbP = (async () => {
    let j = null;
    if (FBS.r) {
      const r = await net('https://securetoken.googleapis.com/v1/token?key=' + FB.key, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(FBS.r) });
      if (r.ok) { const d = await r.json(); j = { id: d.id_token, r: d.refresh_token, u: d.user_id, e: d.expires_in }; }
      else if (r.status >= 400 && r.status < 500) FBS.r = '';
      else throw new Error('auth ' + r.status);
    }
    if (!j) {
      const r = await net('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + FB.key, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }) });
      if (!r.ok) throw new Error('signup ' + r.status);
      const d = await r.json(); j = { id: d.idToken, r: d.refreshToken, u: d.localId, e: d.expiresIn };
    }
    if (!j.id || !j.u) throw new Error('auth');
    FBS.r = j.r; FBS.u = j.u;
    try { localStorage.setItem(FBK, JSON.stringify(FBS)); } catch (e) { /* private window */ }
    fbId = j.id; fbExp = Date.now() + Math.max(60, (+j.e || 3600) - 300) * 1000;
    try { const iat = JSON.parse(atob(j.id.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).iat; if (iat > 1.6e9) SRV.off = iat * 1000 - Date.now(); } catch (e) { /* keep */ }
    return fbId;
  })().finally(() => { fbP = null; });
  return fbP;
}
async function fbCall(path, o) {
  for (let k = 0; ; k++) {
    const tok = await fbTok(k > 0);
    const r = await net(FB.db + path + (path.includes('?') ? '&' : '?') + 'auth=' + encodeURIComponent(tok), o || { cache: 'no-store' });
    if (r.status === 401 && k === 0) continue;
    return r;
  }
}
async function fbPost(topic, obj) {
  for (let k = 0; k < 3; k++) {
    try {
      await fbTok();
      const r = await fbCall('/t/' + topic + '.json', { method: 'POST', body: JSON.stringify({ u: FBS.u, t: { '.sv': 'timestamp' }, m: JSON.stringify(obj) }) });
      if (r.ok) return true;
    } catch (e) { /* try again */ }
    await new Promise((res) => setTimeout(res, 700));
  }
  return false;
}
const BD = { tab: 'day', cache: null, at: 0 };
const ilDay = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const escH = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function boardLoad() {   // the newest 1500 scores, kept a minute
  if (BD.cache && Date.now() - BD.at < 60000) return BD.cache;
  try {
    await fbTok();
    const r = await fbCall('/t/' + TOPIC + '.json?orderBy=%22%24key%22&limitToLast=1500');
    if (!r.ok) return null;
    const j = (await r.json()) || {}, L = [];
    for (const k of Object.keys(j)) { try { const o = JSON.parse(j[k].m); if (o && +o.s >= 0 && +o.s < 1e8) L.push({ u: j[k].u, t: +j[k].t || 0, s: +o.s, n: String(o.n || 'חייל').slice(0, 12), su: typeof o.su === 'string' ? o.su.slice(0, 40) : '' }); } catch (e) { /* skip */ } }
    BD.cache = L; BD.at = Date.now();
    return L;
  } catch (e) { return null; }
}
async function recCheck(score, prev, name) {   // passing another Shalishoot player's #1 = a message to them (Shalishoot's inbox)
  const L = await boardLoad(); BD.cache = null;
  if (!L || !SHAL || typeof SHAL.recSend !== 'function') return;
  let top = null; for (const x of L) if (x.u !== FBS.u && (!top || x.s > top.s)) top = x;
  if (top && top.su && top.su !== SHAL.shalU() && top.s > prev && score > top.s) SHAL.recSend(top.su, '🏃 בורחים מהמצ', score, top.s, name);
}
async function boardRender() {
  $('bTabDay').classList.toggle('on', BD.tab === 'day'); $('bTabAll').classList.toggle('on', BD.tab === 'all');
  $('bList').innerHTML = '<li>טוענים...</li>'; $('bNote').textContent = '';
  const tab = BD.tab, L = await boardLoad();
  if (tab !== BD.tab) return;
  if (!L) { $('bList').innerHTML = '<li>אין חיבור לאינטרנט</li>'; return; }
  const today = ilDay(Date.now() + SRV.off), best = new Map();
  for (const x of L) { if (tab === 'day' && ilDay(x.t) !== today) continue; const b = best.get(x.u); if (!b || x.s > b.s) best.set(x.u, x); }
  const rows = [...best.values()].sort((a, b) => b.s - a.s), meI = rows.findIndex((x) => x.u === FBS.u), MED = ['🥇', '🥈', '🥉'];
  const li = (x, i) => `<li class="${x.u === FBS.u ? 'me' : ''}"><b>${MED[i] || i + 1}</b><span>${escH(x.n)}${x.u === FBS.u ? ' (את/ה)' : ''}</span><em>${x.s}</em></li>`;
  $('bList').innerHTML = rows.slice(0, 50).map(li).join('') + (meI >= 50 ? '<li>...</li>' + li(rows[meI], meI) : '') || '<li>עוד אין תוצאות - היו הראשונים!</li>';
  $('bNote').textContent = (tab === 'day' ? 'השיא של כל שחקן היום' : 'השיא של כל שחקן מכל הזמנים') + (meI >= 0 ? ` · המקום שלך: ${meI + 1} מתוך ${rows.length}` : '');
}
let boardFrom = 'menu';
function boardOpen(from) { boardFrom = from; show('ranks'); boardRender(); }
$('boardBtn').onclick = () => boardOpen('menu');
$('overBoardBtn').onclick = () => boardOpen('over');
$('bTabDay').onclick = () => { BD.tab = 'day'; boardRender(); };
$('bTabAll').onclick = () => { BD.tab = 'all'; boardRender(); };
$('bBack').onclick = () => { if (boardFrom === 'over') show('over'); else toMenu(); };

// for tests
window.SR = { S, act, start, OBS: () => OBS, COINS: () => COINS, step };
