// בורחים מהמצ - a 3D endless runner: a soldier runs away from the military police.
// Three lanes; swipe left/right = change lane, up = jump, down = slide (in the air: drop fast).
// The road turns: at a corner, swipe toward the turn (a wall waits straight ahead).
// Hitting the side of something = a stumble: the military police catch up. A second stumble while they are
// close, running straight into something, or missing a corner = caught. Everything is built from simple
// shapes in code (placeholders until real 3D models come).
//
// The road is a chain of straight segments (SEGS). Everything is placed once in world coordinates inside
// `world`; each frame `world` is turned and shifted so the road point under the player is at the origin and
// the road runs toward -z - so the camera code works as on a straight road, and after a corner the view
// swings round to the new direction.
import * as THREE from './lib/three.module.min.js';

const $ = (id) => document.getElementById(id);
const rnd = Math.random;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (k, dt) => 1 - Math.exp(-k * dt);

const LW = 2.3, LX = [-LW, 0, LW];          // lane centres (x)
const GRAV = 40, JUMP_V = 13, LAUNCH_V = 26.5;   // launch pad: up to 8.8 m
const _G = GRAV;               // jump peak = v*v/2g = 2.1 m, 0.65 s in the air
const PH = 1.8, SLIDE_H = 0.75, PW = 0.32, PD = 0.3, SLIDE_T = 0.62;
const UP_RUN = 0.5, UP_AIR = 0.9;          // how far below a roof's edge I may be and still get onto it (running / in the air)
const STEP = 1 / 120;
const GAME_V = 26;   // shown on the menu; also in index.html (game.js?v=) and sw.js (CACHE)
const HALF_ROAD = 4.05;                     // the corner square is 8.1 x 8.1
const speedAt = (t) => 13 + 29 * (1 - Math.exp(-t / 140));   // 13 m/s, 23 after a minute, 29.5 after two, 34 after three, max 42 (Tom: harder)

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
const world = new THREE.Group();
scene.add(world);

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

// ---------- the path: straight segments joined by 90-degree corners ----------
// segment {i, start, end (path metres), ox, oz (world point of `start`), h (heading: 0 = -z, +PI/2 = +x), turn (+1 right / -1 left at its end), next}
let SEGS = [];
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
function pt(seg, d, x, out) {
  const t = d - seg.start, s = Math.sin(seg.h), c = Math.cos(seg.h);
  return out.set(seg.ox + s * t + c * x, 0, seg.oz - c * t + s * x);
}
function segAt(d) {
  for (let i = SEGS.length - 1; i >= 0; i--) if (d >= SEGS[i].start) return SEGS[i];
  return SEGS[0];
}
// a junction (fork) has roads both ways: the next segment is made only once the player picks a side
function addSeg() {
  const p = SEGS[SEGS.length - 1];
  if (!p) { SEGS.push({ i: 0, start: -100, end: 300 + rnd() * 120, ox: 0, oz: 100, h: 0, turn: pick([-1, 1]) }); return true; }
  if (p.fork && !p.chosen) return false;
  pt(p, p.end, 0, v1);
  const pp = SEGS[SEGS.length - 2];
  const turn = pp && pp.turn === p.turn ? -p.turn : pick([-1, 1]);   // left and right both, never three the same way
  const len = p.end > 600 && rnd() < 0.22 ? 75 + rnd() * 40 : 230 + rnd() * 220;   // now and then two corners close together
  const s = { i: p.i + 1, start: p.end, end: p.end + len, ox: v1.x, oz: v1.z, h: p.h + (p.turn * Math.PI) / 2, turn, fork: p.end > 450 && rnd() < 0.3 };
  p.next = s;
  SEGS.push(s);
  if (!p.fork) addCorner(p);
  if (s.fork) addTee(s);
  return true;
}
function chooseFork(seg, dir) {
  seg.turn = dir; seg.chosen = true;
  const st = seg.stubs && seg.stubs[dir];
  if (st) st.d = -1e9;   // the real road takes this stub's place
  addSeg();
}
function place(g, seg, d, x, rot) { pt(seg, d, x, g.position); g.rotation.y = -seg.h + (rot || 0); }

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
const asphalt = (g, w, h) => { g.fillStyle = '#5a5b5e'; g.fillRect(0, 0, w, h); speckle(g, w, h, 2600, 70, 45); };

const TX = {
  tread: canvasTex(64, 64, (g, w, h) => {   // steel ramp: bars across the slope
    g.fillStyle = '#6a6f57'; g.fillRect(0, 0, w, h); speckle(g, w, h, 160, 80, 40);
    g.fillStyle = '#8b917a'; for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 5, h);
  }, [1, 1]),
  road: canvasTex(256, 256, (g, w, h) => {
    asphalt(g, w, h);
    g.fillStyle = '#ece6cc';
    for (const x of [91, 164]) g.fillRect(x - 3, 0, 6, 120);
    g.fillStyle = '#e8bd3c'; g.fillRect(5, 0, 6, h); g.fillRect(w - 11, 0, 6, h);
  }),
  asph: canvasTex(256, 256, asphalt),
  sand: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); speckle(g, w, h, 900, 200, 50); }, [40, 40]),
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
const roadMat = new THREE.MeshLambertMaterial({ map: TX.road });
const asphMat = new THREE.MeshLambertMaterial({ map: TX.asph });
// the corner sign: chevrons pointing the way (dir +1 = right)
const arrowTex = [-1, 1].map((dir) => canvasTex(256, 112, (g, w, h) => {
  g.fillStyle = '#ffd23a'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#1d1d1d'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
  g.fillStyle = '#1d1d1d';
  for (let i = 0; i < 3; i++) {
    const cx = 64 + i * 64, s = dir;
    g.beginPath(); g.moveTo(cx - 18 * s, 18); g.lineTo(cx + 14 * s, 56); g.lineTo(cx - 18 * s, 94); g.lineTo(cx - 2 * s, 94); g.lineTo(cx + 30 * s, 56); g.lineTo(cx - 2 * s, 18); g.closePath(); g.fill();
  }
}));
const teeTex = canvasTex(320, 112, (g, w, h) => {   // a junction: chevrons both ways
  g.fillStyle = '#ffd23a'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#1d1d1d'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
  g.fillStyle = '#1d1d1d';
  for (const [cx, s] of [[52, -1], [104, -1], [216, 1], [268, 1]]) {
    g.beginPath(); g.moveTo(cx - 18 * s, 18); g.lineTo(cx + 14 * s, 56); g.lineTo(cx - 18 * s, 94); g.lineTo(cx - 2 * s, 94); g.lineTo(cx + 30 * s, 56); g.lineTo(cx - 2 * s, 18); g.closePath(); g.fill();
  }
});
const winTexes = [['#5d7a92', '#9cc0da', '#cfe2f0'], ['#4a5158', '#7d8a94', '#b8c4cc'], ['#bcae92', '#5b6670', '#8b98a2']].map(([bg, a, b]) => canvasTex(64, 128, (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  for (let y = 4; y < h; y += 12) for (let x = 3; x < w; x += 16) { g.fillStyle = rnd() < 0.25 ? b : a; g.fillRect(x, y, 12, 8); }
}, [3, 12]));
const textTex = (txt, w, h, bg, fg, font, border) => canvasTex(w, h, (g) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  if (border) { g.strokeStyle = border; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6); }
  heText(g, txt, w / 2, h / 2 + 3, font, fg);
});
TX.sg = textTex('ש.ג', 128, 40, '#b3261e', '#ffffff', '900 30px Arial');
TX.shekem = textTex('שק"ם', 160, 40, '#1f5f2a', '#ffffff', '900 30px Arial');
TX.pit = canvasTex(256, 112, (g, w, h) => {
  const r = g.createLinearGradient(0, 0, 0, h); r.addColorStop(0, '#3a2a18'); r.addColorStop(0.18, '#0b0806'); r.addColorStop(0.82, '#050403'); r.addColorStop(1, '#2a1e12');
  g.fillStyle = r; g.fillRect(0, 0, w, h);
});
TX.water = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#2f6f9a'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 3;
  for (let i = 0; i < 26; i++) { const x = rnd() * w, y = rnd() * h; g.beginPath(); g.arc(x, y, 10 + rnd() * 14, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
}, [3, 1]);
TX.asb = canvasTex(256, 128, (g, w, h) => {   // corrugated asbestos-cement sheets, stained
  g.fillStyle = '#b9b6ad'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 8) { g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(x, 0, 3, h); g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(x + 4, 0, 2, h); }
  for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(${70 + rnd() * 40},${70 + rnd() * 30},50,${0.1 + rnd() * 0.15})`; g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 8 + rnd() * 26, 5 + rnd() * 14, 0, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, h / 2 - 1, w, 2);
}, [3, 1]);
TX.asbSign = textTex('⚠ אסבסט - אין כניסה', 512, 128, '#f4d03f', '#1b1b1b', '900 52px Arial', '#1b1b1b');
TX.pad = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#2a2a2a'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffcc00';
  for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(20, 104 - i * 36); g.lineTo(64, 74 - i * 36); g.lineTo(108, 104 - i * 36); g.lineTo(108, 90 - i * 36); g.lineTo(64, 60 - i * 36); g.lineTo(20, 90 - i * 36); g.fill(); }
});
TX.iaf = canvasTex(128, 128, (g, w, h) => {   // the air force roundel: a blue star of David in a white circle
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill();
  g.strokeStyle = '#1f4fbf'; g.lineWidth = 9;
  for (const a of [0, Math.PI]) { g.beginPath(); for (let k = 0; k < 4; k++) { const t = a + k * 2 * Math.PI / 3 - Math.PI / 2; g[k ? 'lineTo' : 'moveTo'](64 + 40 * Math.cos(t), 64 + 40 * Math.sin(t)); } g.stroke(); }
});
const SIGNS = ['שטח צבאי סגור', 'סע לאט - בסיס', 'ש.ג 200 מ׳', 'אסור לברוח!', 'חדר אוכל ←', 'עצור! בדיקה', 'שק"ם פתוח'];
const signTex = SIGNS.map((s) => canvasTex(256, 112, (g, w, h) => {
  g.fillStyle = '#f2ead0'; g.fillRect(0, 0, w, h); g.strokeStyle = '#b3261e'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
  heText(g, s, w / 2, h / 2 + 3, '900 34px Arial', '#2a2a2a');
}));
const iconTex = {
  chute: canvasTex(128, 128, (g) => {
    g.fillStyle = '#9fd3f5'; g.fillRect(0, 0, 128, 128);
    const cols = ['#ff7a1a', '#ffffff', '#ff7a1a', '#ffffff', '#ff7a1a'];
    for (let i = 0; i < 5; i++) { g.fillStyle = cols[i]; g.beginPath(); g.moveTo(64, 60); g.arc(64, 60, 50, Math.PI + i * Math.PI / 5, Math.PI + (i + 1) * Math.PI / 5); g.fill(); }
    g.strokeStyle = '#333'; g.lineWidth = 3;
    for (const x of [16, 40, 88, 112]) { g.beginPath(); g.moveTo(x, 60); g.lineTo(64, 104); g.stroke(); }
    g.fillStyle = '#4b5320'; g.fillRect(56, 100, 16, 22);
  }),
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
// Tom's icon sheet (8 Dec, tests/cut_run_icons.py -> ui/*.webp): bubbles for the power-ups in the world
const BUBBLE = {};
for (const k of ['magnet', 'shield', 'x2', 'chute']) new THREE.TextureLoader().load(`ui/p-${k}.webp?v=${GAME_V}`, (t) => { t.colorSpace = THREE.SRGBColorSpace; BUBBLE[k] = t; });
const ICON = (n, c = 'ic') => `<img class="${c}" src="ui/${n}.webp?v=${GAME_V}" alt="">`;
for (const n of ['siren', 'medal', 'snd-off', 'p-magnet', 'p-shield', 'p-x2', 'p-chute']) new Image().src = `ui/${n}.webp?v=${GAME_V}`;   // ready before they show
const POWER = {
  magnet: { n: 'מגנט', t: 10 },
  shield: { n: 'גימלים', t: 25 },
  x2: { n: 'נקודות x2', t: 12 },
  chute: { n: 'מצנח', t: 1 },   // kept until I fall from a plane (air force base only)
};

// ---------- ground (follows the view, its pattern stays put) and far hills ----------
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: 0xd9c08a, map: TX.sand }));
ground.rotation.x = -Math.PI / 2;
world.add(ground);
const hills = new THREE.Group();
for (let i = 0; i < 26; i++) {
  const r = 18 + rnd() * 26, a = (i / 26) * Math.PI * 2 + rnd() * 0.2, R = 200 + rnd() * 40;
  const h = add(hills, new THREE.SphereGeometry(r, 9, 5), mat(0xc9a56a), Math.cos(a) * R, -r * 0.62, Math.sin(a) * R);
  h.scale.y = 0.45;
}
world.add(hills);

// ---------- people ----------
// ---------- 3D models made from Tom's pictures (tests/make_model.py packs them: rigged, small) ----------
const MODELS = {};
async function loadModel(name) {
  const [buf, img] = await Promise.all([
    fetch(`models/${name}.bin?v=${GAME_V}`).then((r) => { if (!r.ok) throw new Error('model ' + r.status); return r.arrayBuffer(); }),
    new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = `models/${name}.jpg?v=${GAME_V}`; }),
  ]);
  const hl = new DataView(buf).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  const n = h.n;
  let o = 4 + hl;
  const P = new Int16Array(buf, o, n * 4); o += n * 8;
  const N = new Int8Array(buf, o, n * 4); o += n * 4;
  const U = new Uint16Array(buf, o, n * 2); o += n * 4;
  const J = h.static ? null : new Uint8Array(buf, o, n * 4); if (J) o += n * 4;
  const W = h.static ? null : new Uint8Array(buf, o, n * 4); if (W) o += n * 4;
  const I = new Uint16Array(buf, o, h.i);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) { pos[i * 3 + c] = (P[i * 4 + c] / 32767) * h.q; nor[i * 3 + c] = N[i * 4 + c] / 127; }
    uv[i * 2] = U[i * 2] / 65535; uv[i * 2 + 1] = U[i * 2 + 1] / 65535;
    if (W) for (let c = 0; c < 4; c++) w[i * 4 + c] = W[i * 4 + c] / 255;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (J) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(J), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4)); }
  g.setIndex(new THREE.BufferAttribute(Uint16Array.from(I), 1));
  const tex = new THREE.Texture(img);
  tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true;
  let back = 0;   // how far back the chest reaches (for a sign on the back)
  for (let i = 0; i < n; i++) { const y = pos[i * 3 + 1]; if (y > 1.05 && y < 1.35 && Math.abs(pos[i * 3]) < 0.2) back = Math.max(back, pos[i * 3 + 2]); }
  MODELS[name] = { g, mat: new THREE.MeshLambertMaterial({ map: tex }), joints: h.joints, back };
}
function manShadow() {
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: TX.shadow, transparent: true, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.03;
  return sh;
}
function makeModelMan(M) {   // bones: 0 body, 1-2 hips, 3-4 shoulders - the same parts pose() moves on the code-drawn man
  const root = new THREE.Group();
  const bones = M.joints.map((j) => { const b = new THREE.Bone(); b.position.set(j[0], j[1], j[2]); return b; });
  for (let i = 1; i < bones.length; i++) bones[0].add(bones[i]);
  const mesh = new THREE.SkinnedMesh(M.g, M.mat);
  mesh.add(bones[0]); mesh.frustumCulled = false;
  root.add(mesh); root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  if (M.sign) {   // the מצ letters on the back of the vest
    const v = add(bones[0], new THREE.PlaneGeometry(0.42, 0.3), new THREE.MeshBasicMaterial({ map: M.sign, transparent: true }), 0, 1.2, M.back + 0.015);
    v.material.color.setScalar(0.85);
  }
  return { root, body: bones[0], legs: [bones[1], bones[2]], arms: [bones[3], bones[4]], shadow: manShadow(), ph: rnd() * 6, x: 0, model: true };
}
function makeMan(o) {
  if (o.model && MODELS[o.model]) return makeModelMan(MODELS[o.model]);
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
  const hat = o.hat || 'helmet';
  if (o.hair) {   // a ponytail out of the back of the head
    box(body, 0.33, 0.22, 0.06, o.hair, 0, 1.82, 0.16);
    box(body, 0.12, 0.34, 0.1, o.hair, 0, 1.62, 0.21).rotation.x = -0.25;
  }
  if (hat === 'helmet') {
    const helmet = add(body, new THREE.SphereGeometry(0.235, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(o.helmet), 0, 1.88, 0);
    helmet.scale.set(1, 0.9, 1.08);
    box(body, 0.5, 0.03, 0.52, o.helmet, 0, 1.885, 0);
  } else if (hat === 'beret') {
    box(body, 0.33, 0.06, 0.32, o.hairTop || 0x2a1d14, 0, 1.94, 0);
    const b = add(body, new THREE.SphereGeometry(0.24, 12, 6), mat(o.beret), -0.03, 1.97, 0.01);
    b.scale.set(1.1, 0.3, 1.1); b.rotation.z = 0.2;
    box(body, 0.07, 0.08, 0.02, 0xe0c050, 0.1, 1.96, -0.18);
  } else if (hat === 'chef') {
    add(body, new THREE.CylinderGeometry(0.19, 0.17, 0.3, 12), mat(0xf6f6f6), 0, 2.06, 0);
    add(body, new THREE.SphereGeometry(0.25, 12, 6), mat(0xffffff), 0, 2.24, 0).scale.set(1, 0.6, 1);
  } else if (hat === 'cap') {
    add(body, new THREE.CylinderGeometry(0.2, 0.18, 0.1, 12), mat(o.capC), 0, 1.97, 0);
    add(body, new THREE.CylinderGeometry(0.26, 0.21, 0.07, 14), mat(o.capC), 0, 2.05, 0);
    add(body, new THREE.CylinderGeometry(0.205, 0.205, 0.035, 12), mat(0xe0b840), 0, 1.955, 0);
    box(body, 0.28, 0.03, 0.15, 0x1a1a1a, 0, 1.94, -0.2);
  } else if (hat === 'beanie') {
    add(body, new THREE.SphereGeometry(0.21, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(o.beanie), 0, 1.9, 0).scale.set(1, 1, 1.05);
  } else if (hat === 'hair') {
    box(body, 0.34, 0.1, 0.33, o.hairTop, 0, 1.96, 0);
    box(body, 0.34, 0.16, 0.06, o.hairTop, 0, 1.86, 0.15);
  }
  if (o.glasses) box(body, 0.3, 0.07, 0.02, o.glasses, 0, 1.8, -0.166);
  if (o.apron) box(body, 0.48, 0.72, 0.02, 0xf4f4f4, 0, 1.12, -0.18);
  if (o.stars) for (const s of [-1, 1]) box(body, 0.13, 0.03, 0.13, 0xe8c040, s * 0.26, 1.595, -0.02);
  if (o.hold === 'mug') {
    add(arms[1], new THREE.CylinderGeometry(0.075, 0.065, 0.14, 10), mat(0xf4f4f4), 0, -0.74, -0.06);
    box(arms[1], 0.02, 0.07, 0.05, 0xf4f4f4, 0.08, -0.74, -0.06);
  } else if (o.hold === 'ladle') {
    box(arms[1], 0.04, 0.55, 0.04, 0xc8c8c8, 0, -0.62, -0.14).rotation.x = -0.5;
    add(arms[1], new THREE.SphereGeometry(0.09, 8, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mat(0xc8c8c8), 0, -0.84, -0.3);
  }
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
  return { root, body, legs, arms, shadow: sh, ph: rnd() * 6, x: 0 };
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
// characters: bought with the coins of all runs (the wallet), chosen in the shop
const BASE = { shirt: 0x5f6b3c, pants: 0x55613a, boot: 0x2b2117, belt: 0x3a3424, skin: 0xd9a77c, helmet: 0x4e5a30, pack: 0x4a5530, packTop: 0x3d4628 };
const CHARS = [
  { id: 'tiron', n: 'הטירון', d: 'קסדה, תרמיל ורובה. יוצא לדרך', p: 0, o: { model: 'hero' } },
  { id: 'jobnik', n: "הג'ובניק", d: 'קפה ביד ומשקפיים. לא רגיל לרוץ', p: 300, o: { hat: 'hair', hairTop: 0x2a1d14, glasses: 0x202020, hold: 'mug', pack: 0, shirt: 0x6c7846 } },
  { id: 'golani', n: "הגולנצ'יק", d: 'כומתה חומה, לב של אריה', p: 700, o: { hat: 'beret', beret: 0x6b4526 } },
  { id: 'tzanhan', n: 'הצנחן', d: 'כומתה אדומה ונעליים אדומות', p: 1200, o: { hat: 'beret', beret: 0x8e1d2c, boot: 0x8a3e22, glasses: 0x111111 } },
  { id: 'givati', n: 'הגבעתית', d: 'כומתה סגולה וקוקו שמתנפנף', p: 1800, o: { hat: 'beret', beret: 0x6a2a80, hair: 0x3a2416, hairTop: 0x3a2416, skin: 0xe2b48c } },
  { id: 'tabah', n: 'הטבח', d: 'בורח עם המצקת. השקשוקה תחכה', p: 2500, o: { hat: 'chef', shirt: 0xf0f0f0, apron: true, hold: 'ladle', pack: 0, belt: 0xcfcfcf } },
  { id: 'shiryon', n: 'השריונר', d: 'כומתה שחורה וסרבל של טנקיסט', p: 3500, o: { hat: 'beret', beret: 0x161616, shirt: 0x484d34, pants: 0x484d34, belt: 0x2a2a20, pack: 0 } },
  { id: 'komando', n: 'הקומנדו', d: 'כולו שחור. המצ לא רואה אותו בלילה', p: 5000, o: { hat: 'beanie', beanie: 0x141414, shirt: 0x202427, pants: 0x202427, belt: 0x101010, boot: 0x0e0e0e, glasses: 0x0a0a0a, pack: 0x1a1a1a, packTop: 0x111111 } },
  { id: 'ramatkal', n: 'הרמטכ"ל', d: 'כובע מצחייה ודרגות זהב. גם הוא בורח', p: 9000, o: { hat: 'cap', capC: 0x55613a, stars: true, shirt: 0x7c8659, pants: 0x5d6840, belt: 0x2b2b2b, pack: 0 } },
];
const charOf = (id) => CHARS.find((c) => c.id === id) || CHARS[0];
const OWN = new Set(LS.get('own', 'tiron').split(','));
let wallet = +LS.get('wallet', 0) || 0, myChar = OWN.has(LS.get('char', 'tiron')) ? LS.get('char', 'tiron') : 'tiron';
let hero = makeMan(Object.assign({}, BASE, charOf(myChar).o)), heroId = myChar;
world.add(hero.root, hero.shadow);
function setHero(id) {
  if (id === heroId) return;
  const ph = hero.ph;
  world.remove(hero.root, hero.shadow);
  hero = makeMan(Object.assign({}, BASE, charOf(id).o)); hero.ph = ph; heroId = id;
  world.add(hero.root, hero.shadow);
}
loadModel('hero').then(() => {   // the 3D recruit replaces the drawn one as soon as it has loaded
  if (charOf(heroId).o.model === 'hero') { const id = heroId; heroId = null; setHero(id); }
}).catch((e) => console.warn('hero model', e));
const mps = [0, 1].map((i) => {
  const m = makeMan({ shirt: 0x6b7048, pants: 0x5c6040, boot: 0x1c1c1c, belt: 0x1c1c1c, skin: i ? 0xc68f65 : 0xe0b48e, helmet: 0xf3f3f3, vest: true });
  world.add(m.root, m.shadow);
  return m;
});
// obstacles made from Tom's 3D models (tests/make_static.py fits each one into its obstacle's box): the drawn ones swap over when it loads
function modelObs(kind, name, surf, deco) {
  loadModel(name).then(() => {
    const M = MODELS[name];
    const fill = (g) => { g.clear(); g.add(new THREE.Mesh(M.g, M.mat)); if (deco) deco(g); return g; };
    OB[kind].build = () => fill(new THREE.Group());
    if (surf) OB[kind].surf = surf;
    for (const g of POOL[kind] || []) fill(g);
    for (const o of OBS) if (o.kind === kind) fill(o.g);
  }).catch((e) => console.warn(name + ' model', e));
}
modelObs('truck', 'truck', (o, dd) => (dd < 5.4 ? 3.32 : dd < 7.2 ? 3.08 : 2.88));   // canvas, its front, the cab
modelObs('cont', 'cont');
modelObs('mpcar', 'mpcar', null, (g) => {   // the flashing lights on its light bar
  add(g, boxG(0.6, 0.14, 0.3), sirenR, -0.32, 1.57, -2.23); add(g, boxG(0.6, 0.14, 0.3), sirenB, 0.32, 1.57, -2.23);
});
loadModel('mp').then(() => {   // the 3D MP officers replace the drawn ones
  MODELS.mp.sign = TX.mp;
  mps.forEach((m, i) => {
    const n = makeModelMan(MODELS.mp); n.ph = m.ph; n.x = m.x;
    world.remove(m.root, m.shadow); world.add(n.root, n.shadow); mps[i] = n;
  });
}).catch((e) => console.warn('mp model', e));

// ---------- pools: obstacles, props, power-ups ----------
const POOL = {};
function take(kind, build) {
  const a = POOL[kind] || (POOL[kind] = []);
  const g = a.pop() || build();
  g.visible = true; g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.scale.set(1, 1, 1);
  if (!g.parent) world.add(g);
  return g;
}
function give(kind, g) { g.visible = false; (POOL[kind] || (POOL[kind] = [])).push(g); }

// obstacles: origin = middle of the face toward the player, the body goes back (-z) by len
const OB = {
  bags: { hw: 1.0, len: 0.8, y0: 0, y1: 0.85, build() {
    const g = new THREE.Group();
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - (r === 2 ? 1 : 0); i++) {
      const b = box(g, 0.5, 0.28, 0.72, [0xb59b6a, 0xa88d5c, 0xc2a878][(i + r) % 3], -0.76 + i * 0.5 + (r % 2) * 0.25, 0.15 + r * 0.28, -0.4);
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
  truck: { hw: 1.12, len: 9, y0: 0, y1: 3.2, surf: (o, dd) => (dd < 6.35 ? 3.32 : 2.9), build() {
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
  // a ramp up to a truck or caravan roof: one wedge, stretched up to the roof (o.top)
  ramp: { hw: 1.1, len: 8, y0: 0, y1: 3.3, surf: (o, dd) => o.top * dd / 8, build() {
    const g = new THREE.Group();
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(8, 0); sh.lineTo(8, 1); sh.lineTo(0, 0);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 2.1, bevelEnabled: false });
    geo.rotateY(Math.PI / 2); geo.translate(-1.05, 0, 0);
    add(g, geo, [mat(0x55593f), new THREE.MeshLambertMaterial({ map: TX.tread, flatShading: true })]);
    for (const s of [-1, 1]) box(g, 0.1, 0.012, 8, 0xf2c230, s * 1.0, 0.004, -4);
    box(g, 2.1, 0.012, 0.25, 0xf2c230, 0, 0.004, -0.13);
    return g;
  } },
  // a low concrete bunker: jump onto its roof and run along it
  bunker: { hw: 1.12, len: 8, y0: 0, y1: 1.55, surf: () => 1.55, build() {
    const g = new THREE.Group();
    box(g, 2.2, 1.43, 8, 0xa8a390, 0, 0.715, -4);
    box(g, 2.3, 0.14, 8.1, 0x8e8a7a, 0, 1.48, -4.02);
    box(g, 2.22, 0.22, 7.96, 0x7d7967, 0, 0.11, -4);
    box(g, 1.3, 0.17, 0.06, 0x1d1d1d, 0, 1.0, 0.01);
    for (const s of [-1, 1]) for (const z of [-2.2, -5.6]) box(g, 0.05, 0.17, 1.1, 0x1d1d1d, s * 1.1, 1.0, z);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) box(g, 0.5, 0.26, 0.4, [0xb59b6a, 0xa88d5c][i % 2], s * 0.78, 0.13 + i * 0.26, 0.35);
    box(g, 0.05, 1.5, 0.05, 0x333333, 1.0, 2.3, -7.6);
    return g;
  } },
  // an army caravan: go round it, or up a ramp onto its roof
  caravan: { hw: 1.12, len: 7, y0: 0, y1: 2.75, surf: () => 2.75, build() {
    const g = new THREE.Group();
    box(g, 2.2, 2.4, 7, 0xd9cdab, 0, 1.45, -3.5);
    box(g, 2.3, 0.15, 7.1, 0x9b9278, 0, 2.675, -3.5);
    box(g, 2.21, 0.1, 6.98, 0x8a8068, 0, 0.32, -3.5);
    for (const z of [-0.5, -3.5, -6.5]) for (const s of [-1, 1]) box(g, 0.22, 0.26, 0.22, 0x55554f, s * 0.9, 0.13, z);
    box(g, 0.8, 1.75, 0.05, 0x7a5a3a, -0.48, 1.3, 0.02);
    box(g, 0.08, 0.08, 0.06, 0xd8c060, -0.2, 1.2, 0.05);
    box(g, 0.62, 0.5, 0.05, 0x2b3a4d, 0.55, 1.75, 0.02);
    for (const s of [-1, 1]) for (const z of [-1.8, -5.2]) box(g, 0.05, 0.6, 1.1, 0x2b3a4d, s * 1.105, 1.75, z);
    box(g, 0.5, 0.35, 0.5, 0xcfcfcf, 0.55, 2.4, -0.3);
    return g;
  } },
};
const sirenR = new THREE.MeshBasicMaterial({ color: 0xff2222 }), sirenB = new THREE.MeshBasicMaterial({ color: 0x2a5cff });
Object.assign(OB, {
  // an old asbestos hut (Shalishoot): 10 m pieces in a row block one lane for a while; too tall to get onto
  asb: { hw: 1.15, len: 10, y0: 0, y1: 4.3, build() {
    const g = new THREE.Group();
    const wall = new THREE.MeshLambertMaterial({ map: TX.asb });
    box(g, 2.3, 3.9, 10, wall, 0, 1.95, -5);
    const roof = add(g, prism(1.5, 10.2, 0.55), mat(0x8f8c84), 0, 4.25, -5);
    roof.scale.x = 1.05;
    for (const s of [-1, 1]) for (const z of [-2.5, -7.5]) box(g, 0.06, 0.9, 1.4, 0x2b3236, s * 1.16, 2.3, z);
    box(g, 2.32, 0.25, 10, 0x7a776f, 0, 0.12, -5);
    const sign = add(g, new THREE.PlaneGeometry(2.1, 0.55), new THREE.MeshBasicMaterial({ map: TX.asbSign }), 0, 2.4, 0.02);
    g.userData.sign = sign;
    return g;
  } },
  // the sea between ships (navy base): falling in = caught
  sea: { hw: 4.2, len: 6, y0: -9, y1: -8, build() {
    const g = new THREE.Group();
    add(g, new THREE.PlaneGeometry(10.4, 6), new THREE.MeshLambertMaterial({ map: TX.water }), 0, 0.03, -3).rotation.x = -Math.PI / 2;
    return g;
  } },
  // a ship across the whole road: a deck to run along (stretched to its length)
  ship: { hw: 4.2, len: 24, y0: 0, y1: 1.6, surf: () => 1.6, build() {
    const g = new THREE.Group();
    box(g, 10.6, 2.4, 24, 0x7d8791, 0, 0.4, -12);
    box(g, 10.7, 0.35, 24, 0x9e2b25, 0, -0.55, -12);
    box(g, 10, 0.06, 23.6, 0x5b636b, 0, 1.62, -12);
    for (const s of [-1, 1]) { box(g, 0.1, 0.1, 24, 0xd8d8d8, s * 5.1, 2.5, -12); for (let z = -0.5; z > -24; z -= 3) box(g, 0.08, 0.9, 0.08, 0xd8d8d8, s * 5.1, 2.05, z); }
    box(g, 1.6, 3.6, 6, 0x9aa3ab, 4.4, 3.4, -13); box(g, 1.62, 0.7, 5, 0x2b3a4d, 4.4, 4.4, -13);
    box(g, 0.25, 4, 0.25, 0x555b60, 4.4, 7, -13);
    add(g, new THREE.CircleGeometry(1.3, 20), mat(0xf2f2f2), 0, 1.66, -4).rotation.x = -Math.PI / 2;
    add(g, new THREE.CircleGeometry(1.05, 20), mat(0x5b636b), 0, 1.67, -4).rotation.x = -Math.PI / 2;
    for (const x of [-0.45, 0.45]) box(g, 0.18, 0.02, 1.2, 0xf2f2f2, x, 1.69, -4);
    box(g, 0.9, 0.02, 0.18, 0xf2f2f2, 0, 1.69, -4);
    return g;
  } },
  // a launch pad in one lane (air force base): run over it and fly up to the planes
  pad: { hw: 1.15, len: 3, y0: -9, y1: -8, build() {
    const g = new THREE.Group();
    add(g, new THREE.PlaneGeometry(2.2, 3), new THREE.MeshBasicMaterial({ map: TX.pad }), 0, 0.04, -1.5).rotation.x = -Math.PI / 2;
    for (const s of [-1, 1]) box(g, 0.15, 0.25, 3, 0xffcc00, s * 1.12, 0.12, -1.5);
    return g;
  } },
  // a cargo plane flying along the road (air force base): run along its back, jump to the next one; falling = back on the road
  plane: { hw: 1.2, len: 20, y0: 7.2, y1: 7.5, surf: () => 7.5, build() {
    const g = new THREE.Group();
    const c = 0x8a9388;
    box(g, 2.4, 2.4, 20, c, 0, 6.3, -10);
    box(g, 2.0, 0.06, 19, 0x737b72, 0, 7.52, -10);
    box(g, 2.0, 1.6, 2.2, c, 0, 6.0, -21.1); box(g, 1.7, 0.5, 0.06, 0x26313c, 0, 6.7, -22.2);
    box(g, 16, 0.3, 3.4, c, 0, 6.95, -9);
    for (const x of [-5.6, -3.2, 3.2, 5.6]) { add(g, new THREE.CylinderGeometry(0.42, 0.42, 2, 10), mat(0x6f776d), x, 6.5, -9.4).rotation.x = Math.PI / 2; box(g, 2.2, 0.12, 0.08, 0x222222, x, 6.5, -10.45); }
    box(g, 7, 0.2, 1.8, c, 0, 7.0, -1.2);
    for (const x of [-4.5, 4.5]) add(g, new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: TX.iaf, transparent: true }), x, 7.12, -9).rotation.x = -Math.PI / 2;
    return g;
  } },
  // a parked car (Kirya traffic): change lane, or jump onto its roof
  civ: { hw: 0.95, len: 4.3, y0: 0, y1: 1.7, surf: () => 1.65, build: () => PROP.car() },
  // a hole in one lane (Shalishoot): jump it or change lane
  hole: { hw: 1.15, len: 2.6, y0: -9, y1: -8, build() {
    const g = new THREE.Group();
    add(g, new THREE.PlaneGeometry(2.2, 2.6), new THREE.MeshBasicMaterial({ map: TX.pit }), 0, 0.015, -1.3).rotation.x = -Math.PI / 2;
    for (let i = 0; i < 4; i++) for (const z of [0.05, -2.65]) box(g, 0.55, 0.08, 0.22, i % 2 ? 0x222222 : 0xe8c030, -0.83 + i * 0.55, 0.04, z);
    for (const s of [-1, 1]) box(g, 0.2, 0.08, 2.6, 0x4d4e50, s * 1.15, 0.04, -1.3);
    return g;
  } },
  // a pit across the whole road: jump it (falling in = caught)
  pit: { hw: 4.2, len: 3.4, y0: -9, y1: -8, build() {
    const g = new THREE.Group();
    add(g, new THREE.PlaneGeometry(8.1, 3.4), new THREE.MeshBasicMaterial({ map: TX.pit }), 0, 0.015, -1.7).rotation.x = -Math.PI / 2;
    for (const z of [0.05, -3.45]) for (let i = 0; i < 9; i++) box(g, 0.7 + rnd() * 0.4, 0.07, 0.25, 0x4d4e50, -3.6 + i * 0.9, 0.035, z + (rnd() - 0.5) * 0.1);
    for (const s of [-1, 1]) add(g, new THREE.ConeGeometry(0.22, 0.6, 8), mat(0xff7a1a), s * 3.85, 0.3, 0.7);
    return g;
  } },
  // sandbags across the whole road: jump
  barricade: { hw: 4.1, len: 0.9, y0: 0, y1: 0.85, build() {
    const g = new THREE.Group();
    for (let r = 0; r < 3; r++) for (let i = 0; i < 15 - (r === 2 ? 1 : 0); i++) {
      const b = box(g, 0.5, 0.28, 0.72, [0xb59b6a, 0xa88d5c, 0xc2a878][(i + r) % 3], -3.64 + i * 0.52 + (r % 2) * 0.26, 0.15 + r * 0.28, -0.45);
      b.rotation.y = (rnd() - 0.5) * 0.12;
    }
    return g;
  } },
  // a camouflage net across the whole road: slide under
  canopy: { hw: 4.1, len: 0.4, y0: 1.05, y1: 3.6, build() {
    const g = new THREE.Group();
    for (const s of [-1, 1]) box(g, 0.16, 3.7, 0.16, 0x6b4a2b, s * 4.1, 1.85, -0.2);
    box(g, 8.4, 0.16, 0.16, 0x6b4a2b, 0, 3.65, -0.2);
    const n = add(g, new THREE.PlaneGeometry(8.0, 2.5, 12, 4), new THREE.MeshLambertMaterial({ map: TX.camo, side: THREE.DoubleSide }), 0, 2.33, -0.2);
    const p = n.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, (rnd() - 0.5) * 0.14);
    n.geometry.computeVertexNormals();
    return g;
  } },
  // a military police car driving at me, siren on: change lane
  mpcar: { hw: 1.0, len: 4.4, y0: 0, y1: 1.3, build() {   // low enough to jump over
    const g = new THREE.Group();
    box(g, 2.0, 1.0, 4.4, 0xf2f2f2, 0, 0.85, -2.2);
    box(g, 1.85, 0.85, 2.4, 0xeaeaea, 0, 1.75, -2.6);
    box(g, 1.7, 0.6, 0.05, 0x26313c, 0, 1.8, -1.38);
    for (const s of [-1, 1]) box(g, 0.05, 0.5, 1.9, 0x26313c, s * 0.93, 1.8, -2.6);
    for (const s of [-1, 1]) box(g, 0.04, 0.22, 4.2, 0x2240a0, s * 1.01, 0.95, -2.2);
    add(g, new THREE.PlaneGeometry(1.1, 0.8), new THREE.MeshBasicMaterial({ map: TX.mp }), 0, 1.36, -0.65).rotation.x = -Math.PI / 2;
    for (const s of [-1, 1]) add(g, new THREE.PlaneGeometry(1.0, 0.6), new THREE.MeshBasicMaterial({ map: TX.mp }), s * 1.03, 0.95, -2.8).rotation.y = s * Math.PI / 2;
    box(g, 1.2, 0.14, 0.4, 0x111111, 0, 2.24, -2.4);
    add(g, boxG(0.5, 0.2, 0.35), sirenR, -0.32, 2.38, -2.4); add(g, boxG(0.5, 0.2, 0.35), sirenB, 0.32, 2.38, -2.4);
    for (const s of [-1, 1]) add(g, boxG(0.34, 0.2, 0.06), new THREE.MeshBasicMaterial({ color: 0xfff2b0 }), s * 0.65, 0.95, 0.02);
    box(g, 1.9, 0.25, 0.12, 0x333333, 0, 0.5, 0.02);
    const wg = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12);
    for (const z of [-0.9, -3.5]) for (const s of [-1, 1]) add(g, wg, mat(0x1b1b1b), s * 0.95, 0.42, z).rotation.z = Math.PI / 2;
    return g;
  } },
});
const ACT = ['bags', 'wire', 'boom', 'net'];
const FULL = ['pit', 'pit', 'barricade', 'canopy'];   // rows across the whole road
OB.cont = { hw: 1.15, len: 6, y0: 0, y1: 2.9, surf: () => 2.9, build() {   // a shipping container: another roof to run along
  const g = new THREE.Group();
  const c = pick([0x3e5a7a, 0x7a3e2e, 0x5b6b3a, 0x8a7a40, 0x2f6b5e]);
  box(g, 2.3, 2.75, 6, c, 0, 1.5, -3);
  const dark = mat(new THREE.Color(c).multiplyScalar(0.78).getHex());
  for (let i = 0; i < 9; i++) box(g, 2.36, 2.6, 0.08, dark, 0, 1.5, -0.35 - i * 0.66);
  box(g, 2.32, 0.06, 6.02, dark, 0, 2.9, -3);
  for (const s of [-1, 1]) box(g, 0.35, 0.12, 6, 0x333333, s * 0.9, 0.06, -3);
  return g;
} };
const BIG = { truck: 1, caravan: 1, cont: 1 };   // block the lane: change lane, or take a ramp onto the roof

const roadGeo = new THREE.PlaneGeometry(8.1, 10); roadGeo.rotateX(-Math.PI / 2); roadGeo.translate(0, 0, -5);
const PROP = {
  road() {   // 10 m of road (scaled shorter before a corner), from its origin toward -z
    const g = new THREE.Group();
    add(g, roadGeo, roadMat, 0, 0, 0);
    for (const s of [-1, 1]) box(g, 0.35, 0.18, 10, 0xb9b2a0, s * 4.2, 0.09, -5);
    return g;
  },
  corner() {   // the corner square + the wall straight ahead + the arrow sign; built for a right turn, mirrored for left
    const g = new THREE.Group();
    const sq = add(g, new THREE.PlaneGeometry(8.1, 8.1), asphMat, 0, 0.001, 0);
    sq.rotation.x = -Math.PI / 2;
    box(g, 8.8, 0.18, 0.35, 0xb9b2a0, 0, 0.09, -4.22);
    box(g, 0.35, 0.18, 8.1, 0xb9b2a0, -4.2, 0.09, 0);
    box(g, 12, 2.6, 1.0, 0x9c9a90, 0, 1.3, -5.1);
    for (let i = 0; i < 11; i++) box(g, 1.0, 0.3, 0.8, [0xb59b6a, 0xa88d5c][i % 2], -5 + i, 2.75, -5.1);
    const sign = add(g, new THREE.PlaneGeometry(3.4, 1.5), new THREE.MeshBasicMaterial({ map: arrowTex[1] }), 0, 1.5, -4.58);
    g.userData.sign = sign;
    const tower = PROP.tower(); tower.position.set(5.5, 0, -6.5); g.add(tower);
    return g;
  },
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
    box(g, 1.3, 0.1, 0.12, 0x4a4a4a, 0, 5, 0);
    add(g, new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff0b0 }), 0, 4.85, 0);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.shadow, color: 0xffe9a0, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 }));
    glow.scale.set(3, 3, 1); glow.position.set(0, 4.85, 0); g.add(glow);
    return g;
  },
  tee() {   // a junction: the square, the wall ahead, chevrons both ways (no curb on either side)
    const g = new THREE.Group();
    add(g, new THREE.PlaneGeometry(8.1, 8.1), asphMat, 0, 0.001, 0).rotation.x = -Math.PI / 2;
    box(g, 8.8, 0.18, 0.35, 0xb9b2a0, 0, 0.09, -4.22);
    box(g, 12, 2.6, 1.0, 0x9c9a90, 0, 1.3, -5.1);
    for (let i = 0; i < 11; i++) box(g, 1.0, 0.3, 0.8, [0xb59b6a, 0xa88d5c][i % 2], -5 + i, 2.75, -5.1);
    add(g, new THREE.PlaneGeometry(4.6, 1.6), new THREE.MeshBasicMaterial({ map: teeTex }), 0, 1.5, -4.58);
    return g;
  },
  gate() {   // a base gate over the road: the base's name, the guard post (ש.ג) and its raised boom
    const g = new THREE.Group();
    for (const s of [-1, 1]) box(g, 0.7, 6.2, 0.7, 0x7b8060, s * 5.3, 3.1, 0);
    box(g, 11.4, 1.3, 0.5, 0x4b5233, 0, 6.3, 0);
    g.userData.sign = add(g, new THREE.PlaneGeometry(9.8, 1.1), new THREE.MeshBasicMaterial({ map: THEMES[0].gateTex }), 0, 6.3, 0.27);
    box(g, 2.2, 2.5, 2.2, 0xe4dcc4, 7.4, 1.25, -0.5);
    box(g, 2.6, 0.2, 2.6, 0x7c3b2a, 7.4, 2.6, -0.5);
    box(g, 1.6, 0.8, 0.05, 0x2c3a48, 7.4, 1.6, 0.62);
    add(g, new THREE.PlaneGeometry(1.4, 0.44), new THREE.MeshBasicMaterial({ map: TX.sg }), 7.4, 2.22, 0.63);
    box(g, 0.25, 1.1, 0.25, 0xf0f0f0, 5.0, 0.55, 0.9);
    add(g, boxG(4.2, 0.16, 0.12), new THREE.MeshLambertMaterial({ map: TX.stripe }), 5.0, 2.7, 0.9).rotation.z = Math.PI / 2 - 0.15;
    return g;
  },
  // Tzrifin: eucalyptus, old stone buildings, the parade ground
  eucalyptus() {
    const g = new THREE.Group();
    const h = 7 + rnd() * 3;
    add(g, new THREE.CylinderGeometry(0.22, 0.38, h, 7), mat(0xcfc6b4), 0, h / 2, 0).rotation.z = (rnd() - 0.5) * 0.12;
    for (let i = 0; i < 5; i++) add(g, new THREE.IcosahedronGeometry(1.4 + rnd() * 0.8, 0), mat(i % 2 ? 0x6f8a5c : 0x86a06e), (rnd() - 0.5) * 2.6, h - 0.6 + rnd() * 2.2, (rnd() - 0.5) * 2.6).scale.y = 0.75;
    return g;
  },
  stoneBld() {
    const g = new THREE.Group();
    box(g, 9, 6, 8, 0xd6c49a, 0, 3, -4);
    box(g, 9.4, 0.4, 8.4, 0xbfae86, 0, 6.2, -4);
    box(g, 9.2, 0.25, 8.2, 0xbfae86, 0, 3.05, -4);
    for (const y of [1.5, 4.4]) for (let i = -3; i <= 3; i += 1.5) { box(g, 0.8, 1.3, 0.06, 0x2c3238, i, y, 0.02); for (const s of [-1, 1]) box(g, 0.06, 1.3, 0.8, 0x2c3238, s * 4.52, y, -4 + i); }
    box(g, 1.6, 2.4, 0.08, 0x5a4030, 0, 1.2, 0.05);
    return g;
  },
  parade() {
    const g = new THREE.Group();
    add(g, new THREE.PlaneGeometry(12, 14), mat(0xb9b5a8), 0, 0.03, -7).rotation.x = -Math.PI / 2;
    for (const x of [-4, 0, 4]) add(g, new THREE.CylinderGeometry(0.05, 0.07, 8, 6), mat(0xdedede), x, 4, -13);
    for (const x of [-4, 0, 4]) add(g, new THREE.PlaneGeometry(1.8, 1.3), new THREE.MeshLambertMaterial({ map: TX.flag, side: THREE.DoubleSide }), x + 0.95, 7.2, -13);
    box(g, 5, 0.8, 2.2, 0x9b9585, 0, 0.4, -11.5);
    return g;
  },
  // the Kirya: glass towers, the HQ tower with its mast, city trees, buses, cars
  glassTower() {
    const g = new THREE.Group();
    const m = new THREE.MeshLambertMaterial({ map: pick(winTexes) }), sh = rnd(), H = 30;
    if (sh < 0.45) add(g, boxG(8, H, 8), m, 0, H / 2, -4);
    else if (sh < 0.75) add(g, new THREE.CylinderGeometry(4.2, 4.2, H, 16), m, 0, H / 2, -4.2);
    else add(g, new THREE.CylinderGeometry(4.8, 4.8, H, 3), m, 0, H / 2, -4.2);
    box(g, 2.4, 2.5, 2.4, 0x9aa3a9, 0, H + 1.2, -4);
    return g;
  },
  matcal() {
    const g = new THREE.Group();
    add(g, boxG(9, 40, 9), new THREE.MeshLambertMaterial({ map: winTexes[1] }), 0, 20, -4.5);
    box(g, 9.6, 1, 9.6, 0x6c7378, 0, 40.5, -4.5);
    add(g, new THREE.CylinderGeometry(0.35, 0.6, 26, 6), mat(0xd8d8d8), 0, 54, -4.5);
    for (const y of [46, 52, 58, 64]) box(g, 2.4, 0.2, 0.2, 0xb0b0b0, 0, y, -4.5);
    add(g, new THREE.SphereGeometry(0.45, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a2a }), 0, 67.2, -4.5);
    return g;
  },
  cityTree() {
    const g = new THREE.Group();
    box(g, 1.2, 0.6, 1.2, 0x9a9a96, 0, 0.3, 0);
    add(g, new THREE.CylinderGeometry(0.1, 0.14, 2.4, 6), mat(0x6b4a2b), 0, 1.6, 0);
    add(g, new THREE.IcosahedronGeometry(1.2, 0), mat(0x4f8a35), 0, 3.3, 0);
    return g;
  },
  bus() {
    const g = new THREE.Group();
    box(g, 2.5, 2.9, 11, 0xf0f0f0, 0, 1.75, -5.5);
    box(g, 2.52, 1.0, 10.6, 0x2b3a4d, 0, 2.3, -5.6);
    box(g, 2.54, 0.35, 11, 0x2a8a3a, 0, 0.75, -5.5);
    const wg = new THREE.CylinderGeometry(0.5, 0.5, 0.3, 12);
    for (const z of [-2, -9]) for (const s of [-1, 1]) add(g, wg, mat(0x1b1b1b), s * 1.15, 0.5, z).rotation.z = Math.PI / 2;
    return g;
  },
  car() {
    const g = new THREE.Group();
    const c = pick([0xc8c8c8, 0x2b2b2b, 0xa83232, 0x3a5a8a, 0xe8e8e8, 0xd8b23a]);
    box(g, 1.8, 0.75, 4.2, c, 0, 0.7, -2.1);
    box(g, 1.6, 0.6, 2.2, c, 0, 1.35, -2.3);
    box(g, 1.64, 0.42, 1.9, 0x26313c, 0, 1.38, -2.3);
    const wg = new THREE.CylinderGeometry(0.34, 0.34, 0.25, 10);
    for (const z of [-0.8, -3.4]) for (const s of [-1, 1]) add(g, wg, mat(0x1b1b1b), s * 0.86, 0.34, z).rotation.z = Math.PI / 2;
    return g;
  },
  // navy base: warships out at sea, buoys, a lighthouse, harbour cranes
  warship() {
    const g = new THREE.Group();
    box(g, 6, 3.2, 40, 0x7d8791, 0, 1.0, -20);
    box(g, 6.1, 0.4, 40, 0x9e2b25, 0, -0.4, -20);
    const bow = add(g, new THREE.CylinderGeometry(3, 3, 3.2, 3, 1), mat(0x7d8791), 0, 1.0, -40.8); bow.rotation.y = Math.PI / 6; bow.scale.z = 1.6;
    box(g, 4.2, 4.5, 9, 0x9aa3ab, 0, 4.8, -16);
    box(g, 3.6, 0.9, 7, 0x2b3a4d, 0, 6.2, -16.2);
    box(g, 0.35, 7, 0.35, 0x555b60, 0, 10, -17);
    box(g, 3, 0.2, 0.2, 0x555b60, 0, 12, -17);
    box(g, 1.6, 1, 2.6, 0x6d757c, 0, 3.1, -32); box(g, 0.3, 0.3, 3, 0x444a50, 0, 3.3, -34);
    return g;
  },
  buoy() {
    const g = new THREE.Group();
    add(g, new THREE.CylinderGeometry(0.55, 0.7, 1.2, 10), mat(0xd23a2a), 0, 0.4, 0);
    add(g, new THREE.CylinderGeometry(0.56, 0.56, 0.3, 10), mat(0xf2f2f2), 0, 0.75, 0);
    add(g, new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe066 }), 0, 1.25, 0);
    return g;
  },
  lighthouse() {
    const g = new THREE.Group();
    add(g, new THREE.CylinderGeometry(3.5, 4.2, 1.6, 9), mat(0x6f6a60), 0, 0.6, 0);
    for (let i = 0; i < 5; i++) add(g, new THREE.CylinderGeometry(1.3 - i * 0.1, 1.4 - i * 0.1, 2, 12), mat(i % 2 ? 0xd23a2a : 0xf4f4f4), 0, 2.4 + i * 2, 0);
    add(g, new THREE.CylinderGeometry(1.1, 1.1, 1.2, 10), new THREE.MeshBasicMaterial({ color: 0xffe9a0 }), 0, 12, 0);
    add(g, new THREE.ConeGeometry(1.4, 1.2, 10), mat(0x2b2b2b), 0, 13.2, 0);
    return g;
  },
  crane() {
    const g = new THREE.Group();
    box(g, 7, 1.2, 7, 0x8a8a80, 0, 0.3, -3.5);
    for (const sx of [-1.6, 1.6]) for (const sz of [-1.9, -5.1]) box(g, 0.45, 9, 0.45, 0xd8a020, sx, 5.4, sz);
    box(g, 3.8, 1.4, 3.8, 0xd8a020, 0, 10.4, -3.5);
    box(g, 0.7, 0.7, 16, 0xd8a020, 0, 11.4, -1); box(g, 0.08, 6, 0.08, 0x333333, 0, 8.2, 5.8);
    return g;
  },
  // air force base: hangars, parked jets, the control tower
  hangar() {
    const g = new THREE.Group();
    box(g, 13, 4.5, 18, 0x7f8a74, 0, 2.25, -9);
    const roof = add(g, new THREE.CylinderGeometry(6.6, 6.6, 18, 14, 1, false, 0, Math.PI), mat(0x8c9781), 0, 4.5, -9);
    roof.rotation.z = Math.PI / 2; roof.rotation.y = Math.PI / 2; roof.scale.set(0.45, 1, 1);
    box(g, 9, 4.2, 0.2, 0x3a444c, 0, 2.1, 0.05);
    for (let i = -4; i <= 4; i += 1) box(g, 0.08, 4.2, 0.22, 0x55606a, i, 2.1, 0.08);
    return g;
  },
  jet() {
    const g = new THREE.Group();
    const c = 0x8e969c;
    box(g, 1.1, 1.1, 9, c, 0, 1.6, -4.5);
    add(g, new THREE.ConeGeometry(0.55, 2.2, 8), mat(c), 0, 1.6, -10.1).rotation.x = -Math.PI / 2;
    box(g, 0.8, 0.5, 2, 0x2b3a4d, 0, 2.25, -7.4);
    box(g, 6.4, 0.12, 3, c, 0, 1.4, -4.2);
    box(g, 3.2, 0.1, 1.4, c, 0, 1.5, -0.6);
    box(g, 0.12, 2, 1.8, c, 0, 2.8, -0.8);
    add(g, new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: TX.iaf, transparent: true }), 2.1, 1.47, -4.2).rotation.x = -Math.PI / 2;
    for (const [x, z] of [[0, -7.5], [-1, -3.5], [1, -3.5]]) box(g, 0.2, 1.1, 0.2, 0x333333, x, 0.55, z);
    return g;
  },
  ctower() {
    const g = new THREE.Group();
    box(g, 2.4, 11, 2.4, 0xe8e4d8, 0, 5.5, -1.2);
    box(g, 4.2, 2.2, 4.2, 0x26415c, 0, 12.1, -1.2);
    box(g, 4.6, 0.4, 4.6, 0xd8d4c8, 0, 13.4, -1.2);
    box(g, 0.15, 2.4, 0.15, 0x555555, 0, 14.8, -1.2);
    return g;
  },
  // Shalishoot base: office caravans, lawns, picnic tables, the canteen (שק"ם)
  office() {
    const g = new THREE.Group();
    box(g, 3, 2.7, 8, 0xf1efe8, 0, 1.6, -4);
    box(g, 3.2, 0.15, 8.2, 0x9da3a6, 0, 3.0, -4);
    for (const z of [-1.5, -4, -6.5]) for (const s of [-1, 1]) { box(g, 0.05, 0.8, 1.1, 0x2b3a4d, s * 1.52, 1.9, z); box(g, 0.3, 0.45, 0.6, 0xd0d0d0, s * 1.66, 2.5, z - 0.9); }
    box(g, 0.9, 2.0, 0.05, 0x8a6a42, 0, 1.25, 0.02);
    for (const z of [-0.8, -7.2]) box(g, 3, 0.25, 0.3, 0x707070, 0, 0.12, z);
    return g;
  },
  picnic() {
    const g = new THREE.Group();
    box(g, 2.0, 0.08, 0.9, 0x8a6a42, 0, 0.78, 0);
    for (const s of [-1, 1]) { box(g, 2.0, 0.06, 0.3, 0x8a6a42, 0, 0.45, s * 0.75); box(g, 0.08, 0.78, 0.08, 0x5a4030, s * 0.85, 0.39, 0); }
    add(g, new THREE.CylinderGeometry(0.03, 0.03, 2.4, 5), mat(0x777777), 0, 1.2, 0);
    add(g, new THREE.ConeGeometry(1.5, 0.6, 8), mat(0x2a7a8a), 0, 2.5, 0);
    return g;
  },
  kiosk() {
    const g = new THREE.Group();
    box(g, 3, 2.6, 3, 0xe8dcc0, 0, 1.3, -1.5);
    box(g, 3.6, 0.15, 1.2, 0xc0392b, 0, 2.5, 0.3);
    add(g, new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: TX.shekem }), 0, 2.9, 0.02);
    box(g, 2.0, 0.9, 0.05, 0x26313c, 0, 1.6, 0.02);
    return g;
  },
};
const SQUARE = { warship: 1, crane: 1, hangar: 1, jet: 1, ctower: 1, sign: 1, barracks: 1, container: 1, stoneBld: 1, office: 1, glassTower: 1, matcal: 1, parade: 1, bus: 1, car: 1, kiosk: 1 };   // stand square to the road
// what grows beside the road in each part of the run: [kind, weight, min x, max x]
const THEMES = [

  { name: '📍 בסיס צריפין', gate: 'ברוכים הבאים לבסיס צריפין', gbg: '#3d4a2a', sky: 0xa6d3ec, fog: 0xd6e7e3, ground: 0xb3b470, hill: 0x95a06a, hs: 0xffffff, hg: 0x8a8a55, hi: 1.9, sc: 0xfff3dd, si: 2.4, fence: true,
    props: [['eucalyptus', 6, 7, 14], ['stoneBld', 2, 11, 14], ['barracks', 2, 9, 13], ['parade', 1, 13, 15], ['tent', 2, 8, 12], ['tower', 1, 7.5, 9], ['flag', 1, 7, 9], ['sign', 2, 6.2, 6.6], ['jeep', 1, 7, 10]] },
  { name: '📍 הקריה, תל אביב', gate: 'הקריה - המטה הכללי', gbg: '#26303c', sky: 0x9fc0de, fog: 0xc5d3df, ground: 0xa3a3a0, hill: 0x8f969c, hs: 0xf4f8ff, hg: 0x6f7378, hi: 1.8, sc: 0xfff0e0, si: 2.3, fence: false,
    props: [['glassTower', 6, 12, 20], ['matcal', 1, 14, 16], ['cityTree', 4, 6.2, 7], ['bus', 1, 6.8, 7.2], ['car', 3, 6.4, 7.0], ['sign', 1, 6.2, 6.6]] },
  { name: '📍 בסיס שלישות', gate: 'ברוכים הבאים לבסיס שלישות', gbg: '#24502e', sky: 0x86ccf2, fog: 0xd3ebf3, ground: 0x92b862, hill: 0x7fa05a, hs: 0xffffff, hg: 0x7a9a50, hi: 1.9, sc: 0xfff6e0, si: 2.4, fence: true,
    props: [['office', 4, 9, 13], ['picnic', 2, 7, 9], ['flag', 2, 7, 9], ['car', 2, 7, 9], ['kiosk', 1, 8, 10], ['tank', 1, 8, 12], ['sign', 2, 6.2, 6.6], ['cityTree', 2, 7, 10]] },
  { name: '📍 כביש המדבר', sky: 0xf3b781, fog: 0xf0c9a0, ground: 0xe2ab6c, hill: 0xd99a5a, hs: 0xffe2c4, hg: 0xa0703f, hi: 1.7, sc: 0xffc896, si: 2.5, fence: false,
    props: [['palm', 4, 6.5, 14], ['rock', 4, 6.5, 16], ['sign', 1, 6.2, 6.6], ['tankV', 1, 9, 14], ['jeep', 1, 7, 10]] },
  { name: '📍 סיור לילה', sky: 0x0d1830, fog: 0x15233f, ground: 0x6a6550, hill: 0x2a3040, hs: 0x8ea6e0, hg: 0x2a2a30, hi: 1.0, sc: 0x9fb4ff, si: 0.9, fence: true, lamps: true,
    props: [['barracks', 3, 9, 13], ['tower', 2, 7.5, 9], ['container', 3, 8, 13], ['tent', 2, 8, 12], ['jeep', 1, 7, 10]] },
  { name: '📍 בסיס חיל הים', gate: 'ברוכים הבאים לבסיס חיל הים', gbg: '#1d3550', sky: 0x8cc8f0, fog: 0xbcdcf0, ground: 0x2f6f9a, hill: 0x55788f, hs: 0xf2f8ff, hg: 0x3a6a8a, hi: 1.9, sc: 0xfff2e0, si: 2.4, fence: false,
    props: [['warship', 3, 22, 40], ['buoy', 4, 7, 14], ['lighthouse', 1, 16, 24], ['crane', 2, 10, 15]] },
  { name: '📍 בסיס חיל האוויר', gate: 'ברוכים הבאים לבסיס חיל האוויר', gbg: '#20344a', sky: 0x9cd0f5, fog: 0xd0e6f5, ground: 0x9aa673, hill: 0x8a9a6a, hs: 0xffffff, hg: 0x8a8a60, hi: 1.9, sc: 0xfff3dd, si: 2.4, fence: true,
    props: [['hangar', 3, 13, 18], ['jet', 3, 8, 12], ['ctower', 1, 12, 16], ['flag', 1, 7, 9], ['sign', 1, 6.2, 6.6]] },
];
for (const th of THEMES) if (th.gate) th.gateTex = textTex(th.gate, 640, 72, th.gbg, '#ffffff', '900 40px Arial', '#f2d24a');
const ZONE_LEN = 900;
let ZORD = [Math.floor(rnd() * THEMES.length)], ZBAG = [];   // the areas of this run, in order (900 m each)
function newZones(first) {
  ZORD = [first === undefined ? Math.floor(rnd() * THEMES.length) : first];
  ZBAG = [...THEMES.keys()].filter((z) => z !== ZORD[0]);
}
newZones(ZORD[0]);
function zoneOf(d) {
  const k = Math.floor(Math.max(0, d) / ZONE_LEN);
  while (ZORD.length <= k) {
    if (!ZBAG.length) ZBAG = [...THEMES.keys()];
    const last = ZORD[ZORD.length - 1], c = ZBAG.filter((z) => z !== last);
    const z = pick(c.length ? c : ZBAG);
    ZBAG.splice(ZBAG.indexOf(z), 1); ZORD.push(z);
  }
  return ZORD[k];
}
const ZK = [   // what makes each area different: rows across the road (how often x, which), lane obstacles, MP cars x, ramp chance
  { sub: 'מסלול מכשולים!', full: 2.2, fullK: ['barricade', 'canopy', 'barricade', 'canopy', 'pit'], bigP: 0.22, act: ['bags', 'wire', 'boom', 'net', 'wire', 'bags'], bunker: 0.35, mp: 0.8, ramp: 0.3 },   // Tzrifin
  { sub: 'פקקים - מלא מכוניות!', full: 0.4, fullK: FULL, civ: 0.55, civBig: 0.75, bigP: 0.55, mp: 2.4, ramp: 0.5 },   // the Kirya
  { sub: 'זהירות, בורות ואסבסט!', asb: 0.22, full: 2.6, fullK: ['pit', 'pit', 'pit', 'barricade'], hole: 0.6, bigP: 0.22, mp: 0.8, ramp: 0.3 },   // Shalishoot
  { sub: 'שיירות ורמפות', full: 0.7, fullK: FULL, bigP: 0.65, mp: 1, ramp: 0.85 },   // the desert road
  { sub: 'מחסומים וניידות בחושך', full: 1.1, fullK: ['canopy', 'canopy', 'pit', 'barricade'], act: ['boom', 'net', 'boom', 'net', 'bags'], bigP: 0.35, mp: 1.6, ramp: 0.5 },   // night
  { sub: 'קופצים בין הספינות!', full: 0.6, fullK: FULL, mp: 0.6, ramp: 0.4, sea: 0.4 },   // the navy base: the road becomes sea
  { sub: 'מקפצה למטוסים - מלא מטבעות!', full: 0.8, fullK: FULL, mp: 1, ramp: 0.5, sky: 0.3 },   // the air force base: a launch pad up to the planes
];
// props keep away from corners (the other road passes there)
const nearCorner = (seg, d, m) => d > seg.end - m || (seg.i > 0 && d < seg.start + m);

// ---------- coins (one instanced mesh) ----------
const MAXC = 420;
const coinGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.08, 18);
coinGeo.rotateX(Math.PI / 2);
const coinMesh = new THREE.InstancedMesh(coinGeo, new THREE.MeshLambertMaterial({ color: 0xffc83d, emissive: 0x6a4200 }), MAXC);
coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
coinMesh.frustumCulled = false;
world.add(coinMesh);
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(1, 1, 1), ZERO = new THREE.Vector3(0, 0, 0);

// ---------- game state ----------
const S = {
  state: 'menu', paused: false, count: 0, t: 0, dist: 0, spd: 0, score: 0, coins: 0,
  lane: 1, prevLane: 1, x: 0, y: 0, vy: 0, air: false, drop: false, slide: 0, inv: 0,
  chaseUntil: -1, chaseC: 1, caughtT: 0, pw: { magnet: 0, shield: 0, x2: 0, chute: 0 },
  genD: 0, lastEnd: 0, nextPow: 0, propD: [0, 0], fenceD: 0, lampD: 0, roadD: 0, zone: 0, shake: 0,
  seg: null, turnOK: false, turns: 0, viewH: 0, aoff: new THREE.Vector3(), lean: 0, heroTurn: 0,
  camY: 0, gnd: 0, shop: false,
  tut: LS.get('tut', '') !== 'done', hinted: {},
};
let OBS = [], PROPS = [], COINS = [], POWS = [];

function clearTrack() {
  for (const o of OBS) give(o.kind, o.g);
  for (const p of POWS) give('pow', p.g);
  OBS = []; POWS = []; COINS = [];
}

function spawnObs(kind, lane, d, top) {
  const def = OB[kind], seg = segAt(d);
  const g = take(kind, def.build);
  place(g, seg, d, LX[lane]);
  if (top) g.scale.y = top;
  const o = { kind, g, seg, lane, x: LX[lane], d, len: def.len, hw: def.hw, y0: def.y0, y1: def.y1, top: top || 0, pd: false, px: false, dead: false };
  OBS.push(o);
  return o;
}
function coinAt(d, lane, y) {
  if (COINS.length >= MAXC) return;
  const p = pt(segAt(d), d, LX[lane], new THREE.Vector3()); p.y = y;
  COINS.push({ d, p, got: false });
}
// roofs: the height I stand at on obstacle o at metre d, and the highest roof under me that I can get onto
const surfOf = (o, d) => OB[o.kind].surf(o, clamp(d - o.d, 0, o.len));
let PITK = 'pit';   // what I fell into
function groundAt(seg, d, x, y, tol, noPit) {
  let g = 0, pit = false;
  for (const o of OBS) {
    if (o.dead || o.seg !== seg || d < o.d || d > o.d + o.len) continue;
    if (o.kind === 'pit' || o.kind === 'hole' || o.kind === 'sea') { if (!noPit && d > o.d + 0.3 && d < o.d + o.len - 0.3 && y < 0.3 && (o.kind !== 'hole' || Math.abs(x - o.x) < o.hw - 0.25)) { pit = true; PITK = o.kind; } continue; }
    if (!OB[o.kind].surf || Math.abs(x - o.x) > o.hw) continue;
    const s = surfOf(o, d);
    if (s > g && y >= s - tol) g = s;
  }
  return pit && g === 0 ? -6 : g;
}
function coinsOver(o) { for (let dd = 0.6; dd < o.len - 0.3; dd += 2.4) coinAt(o.d + dd, o.lane, surfOf(o, o.d + dd) + 0.9); }
function coinLine(lane, d0, d1, y) { for (let d = d0; d <= d1; d += 2.4) coinAt(d, lane, y === undefined ? 0.9 : y); }
function spawnPow(lane, d, type) {
  type = type || pick(['magnet', 'shield', 'x2']);
  const g = take('pow', () => {
    const gg = new THREE.Group();
    const b = add(gg, boxG(0.7, 0.7, 0.7), new THREE.MeshBasicMaterial({ map: iconTex.magnet }), 0, 0, 0);
    const ring = add(gg, new THREE.TorusGeometry(0.62, 0.05, 6, 24), new THREE.MeshBasicMaterial({ color: 0xffe14a }), 0, 0, 0);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false })); sp.scale.set(1.35, 1.35, 1); sp.visible = false; gg.add(sp);
    gg.userData = { b, ring, sp };
    return gg;
  });
  g.userData.b.material.map = iconTex[type]; g.userData.b.material.needsUpdate = true;
  const bt = BUBBLE[type], ud = g.userData;   // Tom's bubble icon when it has loaded, else the drawn box
  ud.sp.visible = !!bt; ud.b.visible = ud.ring.visible = !bt;
  if (bt) { ud.sp.material.map = bt; ud.sp.material.needsUpdate = true; }
  const seg = segAt(d);
  place(g, seg, d, LX[lane]);
  POWS.push({ g, type, d, p: g.position.clone(), got: false });
}

// one row of obstacles, then a gap that grows with the speed; nothing from 30 m before a corner to 20 m after it
const FLAT = { pit: 1, hole: 1, pad: 1, plane: 1 };   // things an MP car drives over or under
function laneClear(L, a, b) {   // nothing in lane L (or across the road) between metres a and b
  for (const o of OBS) { if (o.dead || FLAT[o.kind] || o.d > b || o.d + o.len < a) continue; if (o.hw > 3 || o.lane === L) return false; }
  return true;
}
// where a driving MP car (or train) will pass me: another lane must be free there
const MEETS = [], BLOCKK = { truck: 1, caravan: 1, cont: 1, asb: 1 };
function meetZone(d0, n, spd, v) {
  const R = clamp(spd * 3, 80, 150), m = d0 - (R * v) / (spd + v);   // it starts driving when I am R away
  const tl = n * OB.mpcar.len + (n - 1) * 1.2;
  return [m - 12, m + (spd * tl) / (spd + v) + 12];
}
function laneOpen(l, a, b) {
  for (const o of OBS) if (!o.dead && BLOCKK[o.kind] && o.lane === l && o.d < b && o.d + o.len > a) return false;
  for (const z of MEETS) if (z.l === l && z.a < b && z.b > a) return false;
  return true;
}
function mpOK(L, d0, n, spd, v) {
  while (MEETS.length && MEETS[0].b < S.dist - 60) MEETS.shift();
  const [a, b] = meetZone(d0, n, spd, v);
  return [0, 1, 2].some((l) => l !== L && laneOpen(l, a, b));
}
// a parachute opened: a clean strip to land on (Tom) - nothing on the road from here to a few seconds after I touch down,
// and no MP car already driving at it; the planes above stay
function clearLanding() {
  const a = S.dist - 3, b = S.dist + S.spd * (S.y / 6 + 0.3) + 35;
  for (const o of OBS) {
    if (o.dead || o.kind === 'plane' || o.seg !== S.seg) continue;
    if ((o.d < b && o.d + o.len > a) || (o.kind === 'mpcar' && o.d > a && o.d < b + 160)) { o.dead = true; o.g.visible = false; }
  }
}
function stretch(o, L) { o.len = L; o.g.scale.z = L / OB[o.kind].len; return o; }
function coinArc(d0, len, lane, y) { for (const f of [0.25, 0.5, 0.75]) coinAt(d0 + len * f, lane, y + 0.7 * (1 - Math.abs(f - 0.5) * 2)); }
// navy base: the road ends in the sea; ships across the whole road, jump from deck to deck (falling in = caught)
function seaCrossing(d, spd, room, gap) {
  const deck = OB.ship.surf(), maxEnd = d + room - 2, plan = [];
  const gapW = () => clamp(spd * (0.3 + rnd() * 0.07), 4.5, 14);   // too wide to run across, short enough to jump
  let p = d;
  const n = 3 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    const g0 = gapW(), L = Math.max(20, spd * 0.85) + rnd() * 8;
    if (p + g0 + L + 16 > maxEnd) break;
    plan.push([p, g0, L]); p += g0 + L;
  }
  if (plan.length < 2) return false;
  for (const [p0, g0, L] of plan) {
    stretch(spawnObs('sea', 1, p0), g0);
    stretch(spawnObs('ship', 1, p0 + g0), L);
    const cl = Math.floor(rnd() * 3);
    coinArc(p0, g0, cl, deck + 1.0);
    coinLine(cl, p0 + g0 + 1, p0 + g0 + L - 1, deck + 0.9);
  }
  const gl = gapW();
  stretch(spawnObs('sea', 1, p), gl);
  S.lastEnd = p + gl; S.genD = S.lastEnd + gap;
  return true;
}
// air force base: a launch pad in one lane throws me up onto a line of flying planes full of coins (falling = back on the road)
function skyRoute(d, spd, room, gap) {
  const top = OB.plane.surf(), maxEnd = d + room - 2, plan = [];
  let lane = Math.floor(rnd() * 3), p = d + 3 + spd * 0.42;   // the first plane starts while I am still going up
  const n = 4 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    const L = Math.max(20, spd * 0.8) + rnd() * 6;
    if (p + L > maxEnd) break;
    plan.push([lane, p, L]);
    p += L + clamp(spd * (0.3 + rnd() * 0.06), 5, 13);
    if (rnd() < 0.35) lane = lane === 1 ? pick([0, 2]) : 1;   // the next plane one lane over
  }
  if (plan.length < 3) return false;
  spawnObs('pad', plan[0][0], d);
  spawnPow(plan[0][0], Math.max(S.lastEnd + 2, d - 30), 'chute');   // take it: the only way to survive a fall from the planes
  coinLine(plan[0][0], d - 24, d - 1);
  plan.forEach(([l, p0, L], k) => {
    stretch(spawnObs('plane', l, p0), L);
    for (let dd = 0.8; dd < L - 0.5; dd += 1.2) coinAt(p0 + dd, l, top + 0.9);
    const nx = plan[k + 1];
    if (nx && nx[0] === l) coinArc(p0 + L, nx[1] - p0 - L, l, top + 1.0);
  });
  const last = plan[plan.length - 1];
  S.lastEnd = last[1] + last[2]; S.genD = S.lastEnd + gap;
  (S.skyEnds || (S.skyEnds = [])).push(S.lastEnd);   // the end of the route: a free parachute down
  return true;
}
function genRow() {
  const d = S.genD, seg = segAt(d);
  if (d > seg.end - 30) {
    if (seg === SEGS[SEGS.length - 1]) return false;   // the road past a junction is not there yet
    S.genD = seg.end + 0.01; return;
  }
  if (seg.i > 0) {   // a clear stretch after every corner: 1.6 s at the speed I will have there (at least 35 m)
    const v = speedAt(S.t + Math.max(0, seg.start - S.dist) / Math.max(S.spd, 8));
    const clearTo = seg.start + Math.max(35, v * 1.6);
    if (d < clearTo) { S.genD = S.lastEnd = clearTo; return; }
  }
  const spd = speedAt(S.t + Math.max(0, d - S.dist) / Math.max(S.spd, 8));
  const lvl0 = clamp((d - 70) / 3000, 0, 1.5);
  const gap = Math.max(15, spd * (1.15 - 0.3 * lvl0)) + rnd() * 8 * (1 - lvl0 * 0.4);   // closer and closer (at most 0.7 s apart)
  const room = seg.end - 30 - d;   // metres left before the corner zone
  if (d < 70) { coinLine(1, d, Math.min(d + gap - 3, d + room)); S.lastEnd = d; S.genD = d + gap; return; }
  const lvl = lvl0, Z = ZK[zoneOf(d)];
  if (Z.sea && d > 200 && room > 80 && rnd() < Z.sea && seaCrossing(d, spd, room, gap)) return;
  if (Z.sky && d > 200 && room > 110 && rnd() < Z.sky && skyRoute(d, spd, room, gap)) return;
  if (S.asb && (d >= S.asb.to || S.asb.seg !== seg)) S.asb = null;
  if (Z.asb && !S.asb && d > 250 && room > 50 && rnd() < Z.asb) {   // an asbestos hut: one lane blocked for 40-90 m
    const n = Math.min(4 + Math.floor(rnd() * 6), Math.floor((room - 4) / OB.asb.len)), L = pick([0, 1, 2].filter((l) => !S.mpRes || l !== S.mpRes.lane));
    for (let k = 0; k < n; k++) { const a = spawnObs('asb', L, d + k * OB.asb.len); a.g.userData.sign.visible = k === 0; }
    S.asb = { lane: L, to: d + n * OB.asb.len, seg };
  }
  const asbL = S.asb ? S.asb.lane : -1;
  // MP cars keep driving, so their lane is planned ahead: kept empty for a while, then the car (or train) comes down it
  if (S.mpRes && S.mpRes.seg !== seg) S.mpRes = null;
  if (!S.mpRes && d > 150 && rnd() < Math.min(0.6, (0.25 + lvl * 0.15) * Z.mp)) S.mpRes = { lane: pick([0, 1, 2].filter((l) => l !== asbL)), from: d, seg };
  const resL = S.mpRes ? S.mpRes.lane : -1;
  if (asbL < 0 && d > 260 && room > 6 && rnd() < Math.min(0.45, (0.1 + lvl * 0.14) * Z.full) * (resL >= 0 ? 0.5 : 1)) {   // a row across the whole road: jump the pit or the sandbags, slide under the net
    const kind = resL >= 0 ? 'pit' : pick(Z.fullK), cl = Math.floor(rnd() * 3);   // a car can drive over a pit, not through sandbags
    spawnObs(kind, 1, d);
    if (kind === 'canopy') coinLine(cl, d - 4, d + 3, 0.45);
    else for (let k = -3; k <= 3; k++) coinAt(d + OB[kind].len / 2 + k * 1.6, cl, 0.9 + 2.0 * (1 - (k / 3.6) ** 2));
    S.lastEnd = d + OB[kind].len; S.genD = S.lastEnd + gap;
    return;
  }
  const lanes = [null, null, null];
  const big = () => { const r = rnd(); return r < 0.5 ? 'truck' : r < 0.75 ? 'caravan' : 'cont'; };
  const act = () => {
    const r2 = rnd();
    if (Z.hole && d > 200 && r2 < Z.hole) return 'hole';
    if (Z.civ && r2 < Z.civ) return 'civ';
    if (d > 220 && r2 > 1 - (Z.bunker || 0.2)) return 'bunker';
    return pick(Z.act || ACT);
  };
  const bigL = () => (Z.civBig && rnd() < Z.civBig ? 'civ' : big());   // a lane blocker (in the Kirya mostly a traffic jam)
  const r = rnd(), anyT = () => (rnd() < 0.3 ? bigL() : act());
  if (r < 0.4 - lvl * 0.2) lanes[Math.floor(rnd() * 3)] = anyT();
  else if (r < 0.8 || d < 300) {
    const free = Math.floor(rnd() * 3);
    for (let i = 0; i < 3; i++) if (i !== free) lanes[i] = rnd() < (Z.bigP || 0.45) ? bigL() : act();
    if (rnd() < lvl * 0.45) lanes[free] = act();
  } else for (let i = 0; i < 3; i++) lanes[i] = anyT();
  for (let i = 0; i < 3; i++) if (lanes[i] && OB[lanes[i]].len > room) lanes[i] = pick(ACT);   // long ones must end before the corner zone
  if (lanes.every((t) => BIG[t])) lanes[Math.floor(rnd() * 3)] = pick(ACT);
  const reach = clamp(spd * 3, 80, 150) * (18 + lvl * 4) / (spd + 18 + lvl * 4) + 10;   // how far back an MP car drives before it meets me
  if (d > 200 && room > 14 && rnd() < Math.min(0.55, (0.22 + lvl * 0.14) * Z.mp)) {   // a police row: MP cars (trains) in one or two lanes, one lane to get through
    const open = Math.floor(rnd() * 3);
    for (let i = 0; i < 3; i++) lanes[i] = i === open ? (rnd() < lvl * 0.5 ? pick(ACT) : null) : rnd() < 0.45 + lvl * 0.3 ? 'mpcar' : pick(ACT);
    if (!lanes.includes('mpcar')) lanes[(open + 1) % 3] = 'mpcar';
    for (let i = 0; i < 3; i++) if (lanes[i] === 'mpcar' && !laneClear(i, d - reach, d)) lanes[i] = pick(ACT);   // something in the way of its drive
  }
  const freeL = [0, 1, 2].filter((i) => !lanes[i]);
  const okL = freeL.filter((l) => laneClear(l, d - reach, d));   // a clear lane all the way it will drive
  if (d > 200 && freeL.length >= 2 && okL.length && room > 8 && rnd() < Math.min(0.75, (0.28 + lvl * 0.22) * Z.mp)) {   // MP cars coming at me (like trains), always one lane left open
    const l1 = pick(okL); lanes[l1] = 'mpcar';
    const l2 = okL.filter((l) => l !== l1);
    if (freeL.length === 3 && l2.length && lvl > 0.3 && rnd() < 0.2 + lvl * 0.2) lanes[pick(l2)] = 'mpcar';
  }
  if (resL >= 0) {   // the planned MP lane: empty until the car has room to drive all the way to me, then the car
    if (d - S.mpRes.from >= reach) { lanes[resL] = laneClear(resL, d - reach, d) ? 'mpcar' : null; S.mpRes = null; }
    else lanes[resL] = null;
  }
  const hard = [asbL, resL].filter((l) => l >= 0);   // the asbestos lane and the MP lane are no way through
  if (hard.length) {   // so one of the other lanes can be got through
    if (asbL >= 0) lanes[asbL] = null;
    const pass = (t) => !t || ACT.includes(t) || t === 'hole' || t === 'bunker' || t === 'civ';
    const others = [0, 1, 2].filter((i) => !hard.includes(i));
    if (!others.some((i) => pass(lanes[i]))) lanes[pick(others)] = null;
  }
  let maxLen = 1;
  const roofs = [], chains = [];   // lanes whose roof I can get onto: [lane, obstacles]; ramp convoys: [lane, end]
  lanes.forEach((t, i) => {
    if (!t) return;
    let mpV = 0, mpN = 0;
    if (t === 'mpcar') {   // only if another lane is free where it will meet me (trucks, asbestos, other MP cars)
      mpV = 9 + rnd() * 5 + lvl * 4;
      mpN = rnd() < 0.45 + lvl * 0.3 ? 1 + Math.floor(rnd() * 2) : 0;
      while (mpN >= 0 && !mpOK(i, d, mpN + 1, spd, mpV)) mpN--;
      if (mpN < 0) { lanes[i] = null; return; }
    }
    const o = spawnObs(t, i, d);
    let end = o.len;
    if (t === 'mpcar') {   // drives back toward me, not past the row before; sometimes 2-3 bumper to bumper, like a train
      o.v = mpV; o.go = false; o.lead = null;
      let k = 1;
      for (; k <= mpN && end + 1.2 + OB.mpcar.len < room - 2; k++) {
        const c = spawnObs('mpcar', i, d + end + 1.2);
        Object.assign(c, { v: o.v, go: false, lead: o });   // caught only by touching a car (Tom) - no invisible boxes
        end += 1.2 + OB.mpcar.len;
      }
      const [a, b] = meetZone(d, k, spd, mpV);
      MEETS.push({ l: i, a, b });
    }
    if (t === 'bunker') roofs.push([i, [o]]);
    if (t === 'civ') {   // a traffic jam: up to 2 more cars bumper to bumper - change lane or run along the roofs
      const row = [o], n = Math.floor(rnd() * 3);
      for (let k = 0; k < n && end + 0.7 + OB.civ.len < room - 2; k++) { row.push(spawnObs('civ', i, d + end + 0.7)); end += 0.7 + OB.civ.len; }
      roofs.push([i, row]);
    }
    if (BIG[t] && d > 120 && rnd() < Z.ramp && d - 8 > S.lastEnd + 1) {   // a ramp up to a convoy of 3-5 roofs to run along
      const ramp = spawnObs('ramp', i, d - 8, OB[t].surf(o, 0));
      const row = [ramp, o];
      // groups of 2-3 connected roofs (time to see the next jump), a jump gap between groups
      const jg = clamp(spd * 0.33, 6, 13), groups = 2 + Math.floor(rnd() * 2);
      const conn = (prev) => (surfOf(prev, prev.d + prev.len - 0.1) >= 2.85 ? pick(['truck', 'truck', 'cont']) : pick(['cont', 'caravan']));   // a step I can run up
      let prev = o;
      grp: for (let gi = 0; gi < groups; gi++) {
        const size = gi === 0 ? 1 + Math.floor(rnd() * 2) : 2 + Math.floor(rnd() * 2);
        for (let k = 0; k < size; k++) {
          const hop = gi > 0 && k === 0;
          const t2 = hop ? pick(['truck', 'truck', 'cont']) : conn(prev);
          const gp = hop ? jg * (0.9 + rnd() * 0.2) : 0.5 + rnd() * 0.4;
          if (end + gp + OB[t2].len + (hop ? 10 : 0) > room - 2) break grp;   // a jump only when two roofs fit after it
          if (hop) { const y = surfOf(prev, d + end - 0.1) + 1.7; for (const f of [0.25, 0.5, 0.75]) coinAt(d + end + gp * f, i, y + 0.6 * (1 - Math.abs(f - 0.5) * 2)); }
          prev = spawnObs(t2, i, d + end + gp); row.push(prev); end += gp + OB[t2].len;
        }
      }
      roofs.push([i, row]);
      chains.push([i, d + end]);
    }
    maxLen = Math.max(maxLen, end);
  });
  // now and then a row of roofs in the next lane too, to hop across to
  for (const [i, chainEnd] of chains) {
    const nb = pick([i - 1, i + 1].filter((l) => l >= 0 && l <= 2 && l !== asbL && l !== resL && !chains.some((c) => c[0] === l) && lanes[l] !== 'mpcar'));
    if (nb === undefined || lanes[3 - i - nb] || hard.includes(3 - i - nb) || rnd() > 0.45) continue;   // only while the third lane stays open
    let p = d + 10;
    const row = [];
    while (true) {
      const t2 = big();
      if (p + OB[t2].len > chainEnd - 2) break;
      row.push(spawnObs(t2, nb, p)); p += OB[t2].len + 0.5 + rnd() * 0.5;
    }
    if (row.length) roofs.push([nb, row]);
  }
  // a power-up in an open lane now and then, or coins
  const open = [0, 1, 2].filter((i) => !lanes[i] && i !== asbL);
  let powLane = -1;
  if (d > S.nextPow && open.length && d - 6 > S.lastEnd + 2) {
    powLane = pick(open); spawnPow(powLane, d - 6);
    S.nextPow = d + 380 + rnd() * 320;
  }
  if (roofs.length && rnd() < 0.8) { for (const o of (chains.length ? roofs.find((r) => r[0] === chains[0][0]) : pick(roofs))[1]) coinsOver(o); }   // coins along the roofs (the ramp's convoy first)
  else if (rnd() < 0.8) {
    const cands = [0, 1, 2].filter((i) => i !== powLane && i !== asbL && !BIG[lanes[i]] && lanes[i] !== 'bunker' && lanes[i] !== 'mpcar' && lanes[i] !== 'civ');
    if (cands.length) {
      const cl = pick(cands), t = lanes[cl];
      if (!t) coinLine(cl, Math.max(S.lastEnd + 2, d - gap * 0.7), d + maxLen - 1);
      else if (t === 'bags' || t === 'wire' || t === 'hole') for (let k = -3; k <= 3; k++) coinAt(d + 0.4 + k * 1.5, cl, 0.9 + 2.0 * (1 - (k / 3.6) ** 2));
      else coinLine(cl, d - 4, d + 3, 0.45);
    }
  }
  S.lastEnd = d + maxLen;
  S.genD = d + maxLen + gap;
}

// a corner at the end of seg: the square, the wall ahead and the sign, pointing the turn
function addCorner(seg) {
  const g = take('corner', PROP.corner);
  place(g, seg, seg.end, 0);
  g.scale.x = seg.turn;   // the model is a right turn; -1 mirrors it
  g.userData.sign.material.map = arrowTex[seg.turn > 0 ? 1 : 0];
  g.userData.sign.scale.x = seg.turn;   // keep the sign the right way round after the mirror
  PROPS.push({ kind: 'corner', g, d: seg.end + 8 });
}

function addTee(seg) {
  const g = take('tee', PROP.tee);
  place(g, seg, seg.end, 0);
  PROPS.push({ kind: 'tee', g, d: seg.end + 8 });
  seg.stubs = {};
  pt(seg, seg.end, 0, v2);
  for (const s of [-1, 1]) {   // a stretch of road each way, until the player picks one
    const h2 = seg.h + (s * Math.PI) / 2, r = take('road', PROP.road);
    r.position.set(v2.x + Math.sin(h2) * HALF_ROAD, 0, v2.z - Math.cos(h2) * HALF_ROAD);
    r.rotation.y = -h2; r.scale.z = 7;
    const e = { kind: 'road', g: r, d: seg.end + 8 };
    PROPS.push(e); seg.stubs[s] = e;
  }
}

function spawnProps() {
  const ahead = S.dist + 200;
  while (SEGS[SEGS.length - 1].end < S.dist + 320) if (!addSeg()) break;
  const last = SEGS[SEGS.length - 1], open = last.fork && !last.chosen;   // nothing past a junction yet
  const roadTo = Math.min(ahead, open ? last.end - HALF_ROAD - 0.05 : Infinity), propTo = Math.min(ahead, open ? last.end - 15 : Infinity);
  // road pieces
  while (S.roadD < roadTo) {
    const seg = segAt(S.roadD);
    if (seg.i > 0 && S.roadD < seg.start + HALF_ROAD) { S.roadD = seg.start + HALF_ROAD; continue; }
    const L = Math.min(10, seg.end - HALF_ROAD - S.roadD);
    if (L < 0.05) { S.roadD = seg.end + HALF_ROAD; continue; }
    const g = take('road', PROP.road);
    place(g, seg, S.roadD, 0);
    g.scale.z = L / 10;
    PROPS.push({ kind: 'road', g, d: S.roadD + L });
    S.roadD += L;
  }
  for (const side of [0, 1]) {
    while (S.propD[side] < propTo) {
      const d = S.propD[side], seg = segAt(d);
      if (nearCorner(seg, d, 14)) { S.propD[side] = d + 5; continue; }
      const th = THEMES[zoneOf(d)];
      const list = [];
      for (const [k, w, x0, x1] of th.props) for (let i = 0; i < w; i++) list.push([k, x0, x1]);
      const [kind, x0, x1] = pick(list);
      const g = take(kind, PROP[kind]);
      const sx = side ? 1 : -1;
      const x = sx * (x0 + rnd() * (x1 - x0));
      if (kind === 'sign') { g.userData.face.material.map = pick(signTex); g.userData.face.material.needsUpdate = true; }
      const rot = kind === 'flag' || kind === 'palm' || kind === 'eucalyptus' || kind === 'cityTree' || kind === 'picnic' ? rnd() * 6 : SQUARE[kind] ? 0 : sx * (rnd() - 0.5) * 0.5;
      place(g, seg, d, x, rot);
      if (kind === 'glassTower') g.scale.y = 0.7 + rnd() * 1.1;
      PROPS.push({ kind, g, d });
      const len = { barracks: 10, container: 7, tankV: 7, tent: 5, tank: 4, tower: 4, jeep: 5, stoneBld: 9, parade: 15, glassTower: 10, matcal: 11, bus: 12, car: 5, office: 8, kiosk: 4, warship: 34, crane: 8, lighthouse: 6, hangar: 18, jet: 10, ctower: 5 }[kind] || 3;
      S.propD[side] = d + len + 2 + rnd() * 7;
    }
  }
  while (S.fenceD < propTo) {
    const seg = segAt(S.fenceD);
    if (nearCorner(seg, S.fenceD, 13)) { S.fenceD += 4; continue; }
    if (THEMES[zoneOf(S.fenceD)].fence) for (const s of [-1, 1]) { const g = take('fence', PROP.fence); place(g, seg, S.fenceD, s * 5.6); PROPS.push({ kind: 'fence', g, d: S.fenceD }); }
    S.fenceD += 12;
  }
  while (S.lampD < propTo) {
    const seg = segAt(S.lampD);
    if (nearCorner(seg, S.lampD, 10)) { S.lampD += 4; continue; }
    if (THEMES[zoneOf(S.lampD)].lamps) for (const s of [-1, 1]) { const g = take('lamp', PROP.lamp); place(g, seg, S.lampD, s * 4.9, s > 0 ? Math.PI : 0); PROPS.push({ kind: 'lamp', g, d: S.lampD }); }
    S.lampD += 24;
  }
  while (S.gateD < propTo) {   // each base's gate, just after the part starts (clear of corners)
    const d = S.gateD, seg = segAt(d);
    if (nearCorner(seg, d, 18)) { S.gateD += 6; continue; }
    const th = THEMES[zoneOf(d)];
    if (th.gate) {
      const g = take('gate', PROP.gate);
      g.userData.sign.material.map = th.gateTex; g.userData.sign.material.needsUpdate = true;
      place(g, seg, d, 0);
      PROPS.push({ kind: 'gate', g, d });
    }
    S.gateD = (Math.floor(d / ZONE_LEN) + 1) * ZONE_LEN;
  }
}

// ---------- theme colours (blend in when a new part starts) ----------
const cA = new THREE.Color(), cB = new THREE.Color();
function applyTheme(dt) {
  const th = THEMES[S.zone], k = dt < 0 ? 1 : damp(1.2, dt);
  const mix = (c, hex) => c.lerp(cB.set(hex), k);
  mix(scene.background, th.sky); mix(scene.fog.color, th.fog); mix(ground.material.color, th.ground);
  mix(hills.children[0].material.color, th.hill);
  mix(hemi.color, th.hs); mix(hemi.groundColor, th.hg); mix(sun.color, th.sc);
  hemi.intensity += (th.hi - hemi.intensity) * k; sun.intensity += (th.si - sun.intensity) * k;
  cA.setScalar(th.lamps ? 0.55 : 1);
  roadMat.color.lerp(cA, k); asphMat.color.lerp(cA, k);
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
  turn: () => { noise(0.18, 0.1, 1800); tone(500, 0.12, 'triangle', 0.08, 1.5); },
  bump: () => { noise(0.25, 0.35, 260); tone(140, 0.25, 'sine', 0.25, 0.5); },
  siren: () => { for (let i = 0; i < 3; i++) tone(620, 0.3, 'sawtooth', 0.03, 1.5, i * 0.33); },
  crash: () => { noise(0.5, 0.5, 300); tone(110, 0.5, 'sawtooth', 0.12, 0.4); },
  power: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.14, 'square', 0.04, 0, i * 0.07)),
};
function setMute(m) { muted = m; LS.set('mute', m ? '1' : '0'); $('muteBtn').innerHTML = ICON(m ? 'snd-off' : 'snd-on', 'bic'); }
setMute(muted);
$('muteBtn').onclick = (e) => { e.stopPropagation(); setMute(!muted); };

// ---------- HUD ----------
let toastT = 0;
function toast(msg, sec) {
  if (S.state === 'play' || S.state === 'caught') return;   // no text in the middle of a run (Tom)
  const el = $('toast'); el.textContent = msg; el.classList.remove('off'); toastT = sec || 1.6; }
let hintT = 0;
function hint(msg) {
  if (S.state === 'play' || S.state === 'caught') return;
  $('hint').textContent = msg; $('hint').hidden = false; hintT = 1.4; }
const HUD = { score: -1, coins: -1, pows: '' };
function drawHud() {
  const sc = Math.floor(S.score);
  if (sc !== HUD.score) { HUD.score = sc; $('score').textContent = sc; }
  if (S.coins !== HUD.coins) { HUD.coins = S.coins; $('coinN').textContent = S.coins; }
  const act = Object.keys(POWER).filter((k) => S.pw[k] > 0);
  const sig = act.join(',');
  if (sig !== HUD.pows) { HUD.pows = sig; $('pows').innerHTML = act.map((k) => `<div class="pow" data-k="${k}">${ICON('p-' + (k), 'pic')}<span>${POWER[k].n}<i></i></span></div>`).join(''); }
  for (const el of $('pows').children) el.querySelector('i').style.width = clamp((100 * S.pw[el.dataset.k]) / POWER[el.dataset.k].t, 0, 100) + '%';
}

// ---------- screens ----------
const SCREENS = ['menu', 'pause', 'over', 'ranks', 'shop'];
function show(id) { for (const s of SCREENS) $(s).hidden = s !== id; $('hud').hidden = !(id === '' || id === 'pause'); $('pows').hidden = $('hud').hidden; }
function bestLine() { const b = +LS.get('best', 0); $('bestLine').textContent = b ? '🏆 השיא שלך: ' + b : ''; }
const myName = () => (String(LS.get('name', '')).trim() || 'חייל').slice(0, 12);   // the name I gave Shalishoot

function resetWorld(keepZones) {   // a fresh road from metre 0 (props too); a new area order (from the menu: its area first)
  MEETS.length = 0;
  if (!keepZones) newZones(S.state === 'menu' ? ZORD[0] : undefined);
  clearTrack();
  for (const p of PROPS) give(p.kind, p.g);
  PROPS = []; SEGS = [];
  addSeg();
  Object.assign(S, { dist: 0, propD: [-30, -30], fenceD: -36, lampD: -48, roadD: -40, gateD: ZONE_LEN, asb: null, mpRes: null, zone: zoneOf(0), seg: SEGS[0], turnOK: false, turns: 0, viewH: 0, lean: 0, heroTurn: 0 });
  S.aoff.set(0, 0, 0);
  applyTheme(-1);
}
function resetRun() {
  resetWorld();
  Object.assign(S, { t: 0, score: 0, coins: 0, lane: 1, prevLane: 1, x: 0, y: 0, vy: 0, air: false, drop: false, slide: 0, inv: 0,
    chaseUntil: 3, chaseC: 1, caughtT: 0, pw: { magnet: 0, shield: 0, x2: 0, chute: 0 }, genD: 30, lastEnd: 0, nextPow: 250, shake: 0, hinted: {}, pitFall: false, high: false, chuteOn: false, skyEnds: [] });
}
function start() {
  const a = audio();
  if (a && a.state === 'suspended') a.resume();
  resetRun();
  S.state = 'play'; S.paused = false; S.count = 0; countShow(0); $('toast').classList.add('off'); $('hint').hidden = true; toastT = hintT = 0;
  show('');
  whistle(0.1);
  toast('🏃 רוצו! המצ מאחוריכם\n' + THEMES[S.zone].name, 2.2);
}
function pause() { if (S.state !== 'play' || S.paused) return; S.paused = true; show('pause'); }
window.SR_PAUSE = pause;   // Shalishoot calls it when the player leaves the game's frame
function resume() {   // 3, 2, 1 - then the run goes on (still paused while it counts)
  if (S.count > 0) return;
  show(''); last = performance.now(); S.count = 3; countShow(3);
}
function countShow(k) {
  const el = $('count');
  el.hidden = !k; if (!k) return;
  el.textContent = k; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  SFX.lane();
}
function toMenu() { if (window.SR_RELOAD) { location.reload(); return; } S.state = 'menu'; S.paused = false; S.count = 0; countShow(0); S.shop = false; setHero(myChar); resetWorld(); Object.assign(S, { x: 0, lane: 1, y: 0, air: false, slide: 0, pitFall: false, high: false, chuteOn: false, skyEnds: [] }); show('menu'); bestLine(); }
// ---------- the shop ----------
let shopI = 0;
const coinHtml = (n) => '<span class="coin"></span> ' + n;
function walletLine() { $('shopBtnN').innerHTML = coinHtml(wallet); }
function shopShow() {
  const c = CHARS[shopI], own = OWN.has(c.id);
  setHero(c.id);
  $('shName').textContent = c.n;
  $('shDesc').textContent = c.d;
  $('shWallet').innerHTML = coinHtml(wallet);
  $('shIdx').textContent = (shopI + 1) + ' / ' + CHARS.length;
  const b = $('shAct');
  b.classList.toggle('dim', !own && wallet < c.p);
  b.classList.toggle('chosen', own && myChar === c.id);
  if (own) b.innerHTML = myChar === c.id ? '✅ נבחר' : '👆 בוחרים בו';
  else if (wallet >= c.p) b.innerHTML = 'קונים · ' + coinHtml(c.p);
  else b.innerHTML = '🔒 ' + coinHtml(c.p) + '<small>חסרים עוד ' + (c.p - wallet) + '</small>';
}
function shopOpen() { S.shop = true; shopI = Math.max(0, CHARS.findIndex((c) => c.id === myChar)); show('shop'); shopShow(); }
function shopAct() {
  const c = CHARS[shopI];
  if (OWN.has(c.id)) { myChar = c.id; LS.set('char', c.id); SFX.lane(); }
  else if (wallet >= c.p) {
    wallet -= c.p; LS.set('wallet', wallet);
    OWN.add(c.id); LS.set('own', [...OWN].join(','));
    myChar = c.id; LS.set('char', c.id);
    SFX.power(); toast('🎉 ' + c.n + ' שלך!', 1.8);
  } else { SFX.bump(); return; }
  shopShow();
}
$('shopBtn').onclick = shopOpen;
$('shPrev').onclick = () => { shopI = (shopI + CHARS.length - 1) % CHARS.length; shopShow(); };
$('shNext').onclick = () => { shopI = (shopI + 1) % CHARS.length; shopShow(); };
$('shAct').onclick = shopAct;
$('shBack').onclick = () => { S.shop = false; setHero(myChar); walletLine(); show('menu'); };
$('playBtn').onclick = start;
$('againBtn').onclick = start;
$('pauseBtn').onclick = (e) => { e.stopPropagation(); pause(); };
$('resumeBtn').onclick = resume;
$('quitBtn').onclick = toMenu;
$('overMenuBtn').onclick = toMenu;
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

const CAUGHT_LINES = ['המצ תפס אותך - 7 ימי מחבוש 😬', 'נתפסת! חוזרים לבסיס...', 'נשפטת על בריחה. בפעם הבאה מהר יותר!', 'סוף הריצה - המצ לא סולח', 'נתפסת. איפה הגימלים כשצריך אותם?'];
const END_LINES = {
  wall: ['רצת ישר לתוך הקיר 🧱 - המצ רק היה צריך לאסוף אותך', 'שכחת לפנות! הקיר ניצח', 'בפנייה מחליקים הצידה - הקיר לא זז'],
  pit: ['נפלת לבור 🕳️ - המצ רק הושיט יד', 'קופצים מעל בורות, לא לתוכם!', 'הבור ניצח. המצ צוחק מלמעלה'],
  sky: ['נפלת מהמטוס בלי מצנח 🪂', 'בלי מצנח לא קופצים ממטוסים!', 'בפעם הבאה - לוקחים מצנח לפני המקפצה'],
  sea: ['נפלת למים 🌊 - חיל הים העביר אותך למצ', 'שכחת לקפוץ - הספינה הפליגה בלי אותך', 'גלים 1, אתה 0'],
  car: ['נכנסת ישר בניידת של המצ 🚓', 'המצ לא היה צריך לרדוף - באת אליו', 'ניידת ממול? עוברים נתיב!'],
};
let hitKind = '';
function caught(kind) {
  if (S.state !== 'play') return;
  hitKind = kind || '';
  S.state = 'caught'; S.caughtT = 0; S.shake = 0.5;
  if (kind === 'wall') S.spd = 0;
  if (kind === 'pit' || kind === 'sea') { S.pitFall = true; S.spd = Math.min(S.spd, 5); }
  SFX.crash(); whistle(0.35);
  $('hint').hidden = true;
}
function finish() {
  S.state = 'over';
  const score = Math.floor(S.score), best = +LS.get('best', 0), rec = score > best;
  if (rec) LS.set('best', score);
  if (S.tut) { S.tut = false; LS.set('tut', 'done'); }
  $('overTitle').innerHTML = ICON('siren', 'hic') + ' נתפסת!';
  $('overLine').textContent = pick(END_LINES[hitKind] || CAUGHT_LINES);
  $('overScore').textContent = score;
  $('overCoins').innerHTML = '<span class="coin"></span> ' + S.coins;
  $('overMeters').textContent = '🏃 ' + Math.floor(S.dist) + ' מ׳';
  $('overRec').hidden = !(rec && score > 0);
  $('overBest').textContent = rec ? '' : 'השיא שלך: ' + best;
  wallet += S.coins; LS.set('wallet', wallet); walletLine();
  const canBuy = CHARS.some((c) => !OWN.has(c.id) && c.p <= wallet);
  $('overWallet').innerHTML = 'בארנק: ' + coinHtml(wallet) + (canBuy ? '<br>' + ICON('medal') + ' יש לך מספיק לדמות חדשה!' : '');
  show('over');
  const su = SHAL && typeof SHAL.shalU === 'function' ? SHAL.shalU() : '';
  const row = { s: score, c: S.coins, m: Math.floor(S.dist), t: S.turns, n: myName() };
  if (su) row.su = su;
  if (score > 0 && !LOCAL) fbPost(TOPIC, row).then(() => { BD.cache = null; if (rec && su) recCheck(score, best, row.n); });
}

// ---------- input: swipes and keys ----------
const turnWindow = () => Math.max(9, S.spd * 0.45);   // how early before a corner a turn swipe counts (metres)
function act(dir) {
  if (S.state !== 'play' || S.paused) return;
  if (dir === 'L' || dir === 'R') {
    const toEnd = S.seg.end - S.dist;
    if (!S.turnOK && toEnd < turnWindow() && toEnd > -2.5) {
      const want = dir === 'R' ? 1 : -1;
      if (S.seg.fork && !S.seg.chosen) chooseFork(S.seg, want);   // a junction: either way is right
      if (want === S.seg.turn) { S.turnOK = true; SFX.turn(); $('hint').hidden = true; return; }
    }
    const nl = clamp(S.lane + (dir === 'R' ? 1 : -1), 0, 2);
    if (nl !== S.lane) { S.prevLane = S.lane; S.lane = nl; SFX.lane(); }
  } else if (dir === 'U') {
    if (!S.air || S.coy > 0) { S.air = true; S.coy = 0; S.jbuf = 0; S.drop = false; S.vy = JUMP_V; S.slide = 0; SFX.jump(); }   // also just after running off a roof
    else S.jbuf = 0.25;   // still in the air: jump the moment I land
  } else if (dir === 'D') {
    if (S.air) { S.drop = true; S.vy = Math.min(S.vy, -8); } else { S.slide = SLIDE_T; SFX.slide(); }
  }
}
let sw = null;
addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('button, input, a')) return; sw = { x: e.clientX, y: e.clientY, done: false }; });
addEventListener('pointermove', (e) => {
  if (!sw || sw.done) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  if (Math.hypot(dx, dy) < 18) return;
  sw.done = true;
  act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : dy < 0 ? 'U' : 'D');
});
addEventListener('pointerup', (e) => {
  if (sw && !sw.done) { const dx = e.clientX - sw.x, dy = e.clientY - sw.y; if (Math.hypot(dx, dy) >= 10) act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : dy < 0 ? 'U' : 'D'); }   // a quick flick
  sw = null;
});
addEventListener('pointercancel', () => { sw = null; });
addEventListener('keydown', (e) => {
  const k = { ArrowLeft: 'L', a: 'L', ArrowRight: 'R', d: 'R', ArrowUp: 'U', w: 'U', ' ': 'U', ArrowDown: 'D', s: 'D' }[e.key];
  if (k && S.state === 'play') { e.preventDefault(); act(k); }
  if (e.key === 'Escape' || e.key === 'p') { if (S.paused) resume(); else pause(); }
});

// ---------- the simulation (fixed steps) ----------
const NEW_KINDS = { ramp: 1, bunker: 1, pit: 1, barricade: 1, canopy: 1, mpcar: 1, civ: 1, hole: 1, asb: 1, sea: 1, pad: 1 };
const HINTS = { bags: '⬆ החליקו למעלה - קפיצה', wire: '⬆ קופצים מעל הגדר', boom: '⬆ קפיצה או ⬇ התכופפות', net: '⬇ החליקו למטה - מתכופפים', truck: '⬅ ➡ עוברים נתיב', caravan: '⬅ ➡ עוברים נתיב', cont: '⬅ ➡ עוברים נתיב', ramp: '⬆ רמפה! עולים וקופצים ממשאית למשאית', bunker: '⬆ קופצים על הבונקר',
  pit: '⬆ בור! קופצים מעליו', barricade: '⬆ שקי חול לרוחב - קופצים', canopy: '⬇ רשת לרוחב - מתכופפים', mpcar: '🚓 ניידת! ⬅ ➡ או ⬆', civ: '🚗 פקק! ⬅ ➡ או ⬆ על הגג', hole: '⬆ בור בנתיב - קופצים או ⬅ ➡', asb: '🧱 אסבסט! גבוה מדי - עוברים נתיב', sea: '🌊 מים! קופצים לספינה', ship: '⬆ קופצים מספינה לספינה', pad: '🚀 מקפצה למטוסים! בלי 🪂 מצנח אסור ליפול' };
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
  caught(o.kind === 'mpcar' ? 'car' : '');
}
// round the corner: the player's world point, measured in the next segment
function doTurn() {
  const a = S.seg, b = a.next;
  if (!b) return;
  pt(a, S.dist, S.x, v1);
  pt(a, S.dist, 0, v3);
  const dx = v1.x - b.ox, dz = v1.z - b.oz, s = Math.sin(b.h), c = Math.cos(b.h);
  S.dist = b.start + dx * s - dz * c;
  S.x = dx * c + dz * s;
  S.lane = S.prevLane = 1;
  S.seg = b; S.turnOK = false; S.turns++;
  pt(b, S.dist, 0, v2);
  S.aoff.add(v3.sub(v2));   // the view's centre slides over instead of jumping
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
  // corners
  if (S.state === 'menu' && S.dist >= S.seg.end) { if (S.seg.fork && !S.seg.chosen) chooseFork(S.seg, pick([-1, 1])); doTurn(); }
  if (S.state === 'play') {
    const toEnd = S.seg.end - S.dist;
    if (S.turnOK && toEnd <= 0) doTurn();
    else if (!S.turnOK && toEnd < -2.5) {
      if (S.pw.shield > 0 || window.SR_GOD) { if (S.pw.shield > 0) { S.pw.shield = 0; toast('🩹 הגימלים הצילו אותך!'); } if (S.seg.fork && !S.seg.chosen) chooseFork(S.seg, pick([-1, 1])); doTurn(); } else return caught('wall');
    } else if (!S.turnOK && toEnd < turnWindow() + 6 && toEnd > 0 && !S.hinted['turn' + S.seg.i] && (S.tut || S.turns < 1 || (S.seg.fork && !LS.get('seen.fork', '')))) {
      S.hinted['turn' + S.seg.i] = 1;
      if (S.seg.fork) { LS.set('seen.fork', 1); hint('⬅ צומת! ימינה או שמאלה ➡'); }
      else hint(S.seg.turn > 0 ? 'פנייה! החליקו ימינה ➡' : '⬅ פנייה! החליקו שמאלה');
    }
  }
  // body
  S.x += (LX[S.lane] - S.x) * damp(16, dt);
  const G = S.pitFall ? -6 : groundAt(S.seg, S.dist, S.x, S.y, S.air ? UP_AIR : UP_RUN);   // the road (0), the roof I am on, or a pit
  if (!S.air && S.y > G + 0.05) { S.air = true; S.vy = 0; S.coy = 0.16; }   // ran off the end of a roof: a jump still works for a moment
  S.coy = Math.max(0, (S.coy || 0) - dt); S.jbuf = Math.max(0, (S.jbuf || 0) - dt);
  let fellSky = false;
  if (S.air) {
    if (S.y > 6) S.high = true;   // up with the planes
    if (S.high && !S.chuteOn && S.vy < 0 && S.y < 6.4 && G < 3 && S.state === 'play') {
      const done = (S.skyEnds || []).some((e) => S.dist > e - 2 && S.dist < e + 30);
      if (done) { S.chuteOn = true; S.drop = false; clearLanding(); toast('🪂 נחיתה! כל הכבוד', 1.4); SFX.power(); }   // made it to the end: landed for free, my parachute is kept
      else if (S.pw.chute > 0) { S.chuteOn = true; S.pw.chute = 0; S.drop = false; clearLanding(); toast('🪂 המצנח נפתח!', 1.4); SFX.power(); }   // missed a plane: my parachute opens
    }
    S.vy -= GRAV * (S.drop ? 2.4 : 1) * dt;
    if (S.chuteOn) S.vy = Math.max(S.vy, -6);
    S.y += S.vy * dt;
    if (S.vy <= 0 && S.y <= G) {
      if (S.high && G < 3 && !S.chuteOn) fellSky = true;   // hit the ground from the planes with no parachute
      S.y = G; S.air = false; S.vy = 0; S.high = false; S.chuteOn = false; SFX.land();
      if (S.drop) { S.drop = false; S.slide = SLIDE_T; SFX.slide(); }
      if (S.jbuf > 0 && S.state === 'play' && !fellSky) { S.jbuf = 0; S.slide = 0; S.air = true; S.vy = JUMP_V; SFX.jump(); }   // the jump I asked for just before landing
    }
  } else S.y = G;
  S.gnd = G;
  if (S.state === 'play' && !S.air && S.y < 0.3) for (const o of OBS) {   // a launch pad: up to the planes
    if (o.kind !== 'pad' || o.dead || o.seg !== S.seg || o.lane !== S.lane || S.dist < o.d || S.dist > o.d + o.len) continue;
    S.air = true; S.high = true; S.vy = LAUNCH_V; S.drop = false; S.slide = 0; SFX.jump(); SFX.power(); toast('🚀 טסים!', 1.2);
    break;
  }
  if (S.slide > 0) S.slide -= dt;
  if (S.inv > 0) S.inv -= dt;
  if (S.state !== 'play') return;
  if (fellSky && !window.SR_GOD) return caught('sky');
  if (S.y < -0.6) {   // fell into a pit
    if (S.pw.shield > 0 || window.SR_GOD) { if (S.pw.shield > 0) { S.pw.shield = 0; toast('🩹 הגימלים הצילו אותך!'); } S.y = 0.4; S.vy = JUMP_V; S.air = true; }
    else return caught(PITK === 'sea' ? 'sea' : 'pit');
  }
  for (const k in S.pw) if (S.pw[k] > 0 && k !== 'chute') S.pw[k] -= dt;
  for (const o of OBS) if (o.kind === 'mpcar' && !o.dead) {   // MP cars drive at me once I am near
    if (!o.go && o.seg === S.seg && (o.lead ? o.lead.go : o.d - S.dist < clamp(S.spd * 3, 80, 150))) { o.go = true; if (!o.lead) SFX.siren(); }
    if (o.go) { o.d -= o.v * dt; place(o.g, o.seg, o.d, o.x); }   // keeps driving, past me and away
  }
  // obstacles (only those on my segment can touch me)
  const h = S.slide > 0 ? SLIDE_H : PH;
  for (const o of OBS) {
    if (o.dead || o.seg !== S.seg) { o.pd = o.px = false; continue; }
    // first runs: say what to do with what is coming (new things get one hint for everyone)
    const isNew = NEW_KINDS[o.kind] && !LS.get('seen.' + o.kind, '');
    if ((S.tut || isNew) && !S.hinted[o.kind] && (o.hw > 3 || o.lane === S.lane) && S.y < 0.5 && o.d - S.dist < S.spd * 1.1 + 4 && o.d > S.dist) {
      S.hinted[o.kind] = 1; if (isNew) LS.set('seen.' + o.kind, 1);
      hint(HINTS[o.kind]);
    }
    if (o.d > S.dist + 3 || o.d + o.len < S.dist - 3 || o.kind === 'pit' || o.kind === 'hole' || o.kind === 'sea' || o.kind === 'pad' || o.kind === 'plane') { o.pd = o.px = false; continue; }
    const dOv = S.dist + PD > o.d && S.dist - PD < o.d + o.len;
    const xOv = Math.abs(S.x - o.x) < o.hw + PW;
    const yOv = OB[o.kind].surf ? S.y < surfOf(o, S.dist) - (S.air ? UP_AIR : UP_RUN) && S.y + h > o.y0 : S.y < o.y1 && S.y + h > o.y0;
    if (dOv && xOv && yOv && S.inv <= 0) { hit(o, o.pd && !o.px); if (S.state !== 'play') return; }
    o.pd = dOv; o.px = xOv;
  }
  // coins and power-ups: by world distance (they may sit just round a corner)
  const P = pt(S.seg, S.dist, S.x, v1);
  const mag = S.pw.magnet > 0;
  for (const c of COINS) {
    if (c.got) continue;
    const dx = c.p.x - P.x, dz = c.p.z - P.z, d2 = dx * dx + dz * dz;
    if (d2 > 400) continue;
    if (mag && d2 < 256) { const k = damp(9, dt); c.p.x -= dx * k; c.p.z -= dz * k; c.p.y += (S.y + 1 - c.p.y) * k; }
    if (d2 < 0.75 && c.p.y > S.y - 0.3 && c.p.y < S.y + h + 0.4) {
      c.got = true; S.coins++; S.score += 5 * (S.pw.x2 > 0 ? 2 : 1); SFX.coin();
    }
  }
  for (const p of POWS) {
    if (p.got) continue;
    const dx = p.p.x - P.x, dz = p.p.z - P.z;
    if (dx * dx + dz * dz < 0.8 && S.y < 1.6) {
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
  while (SEGS.length > 3 && SEGS[1].end < S.dist - 120) SEGS.shift();   // keep the last corners for the police behind me
}

// ---------- drawing ----------
const camPos = new THREE.Vector3(5, 2.6, -6), camLook = new THREE.Vector3(0, 1.2, 0), wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3();
const anchor = new THREE.Vector3();
const chuteG = (() => {
  const g = new THREE.Group();
  const cols = [0xff7a1a, 0xf4f4f4];
  for (let i = 0; i < 8; i++) {
    const p = add(g, new THREE.SphereGeometry(1.9, 4, 4, (i * Math.PI) / 4, Math.PI / 4, 0, Math.PI / 2.4), new THREE.MeshLambertMaterial({ color: cols[i % 2], side: THREE.DoubleSide }), 0, 0, 0);
    p.scale.y = 0.6;
  }
  const lm = new THREE.LineBasicMaterial({ color: 0x333333 });
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, r = 1.75;
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(Math.cos(a) * r, 0.25, Math.sin(a) * r), new THREE.Vector3(0, -2.2, 0)]), lm));
  }
  g.visible = false;
  world.add(g);   // beside the hero, in the turning world
  return g;
})();
function placeMan(m, seg, d, x, y, rot, gnd) {
  gnd = gnd || 0;
  pt(seg, d, x, m.root.position); m.root.position.y = y;
  m.root.rotation.y = -seg.h + (rot || 0);
  m.shadow.position.set(m.root.position.x, gnd + 0.03, m.root.position.z);
  const s = clamp(1 - (y - gnd) * 0.25, 0.4, 1); m.shadow.scale.set(s, s, s);
}
function draw(dt) {
  const tt = performance.now() / 1000;
  // the view: the road point under me at the origin, my heading toward -z (the turn swings in)
  S.aoff.multiplyScalar(Math.exp(-dt * 6));
  pt(S.seg, S.dist, 0, anchor).add(S.aoff);
  S.viewH += (S.seg.h - S.viewH) * damp(S.state === 'menu' ? 3 : 7, dt);
  const c = Math.cos(S.viewH), s = Math.sin(S.viewH);
  world.rotation.y = S.viewH;
  world.position.set(-(anchor.x * c + anchor.z * s), 0, -(-anchor.x * s + anchor.z * c));
  ground.position.set(anchor.x, -0.02, anchor.z);
  TX.sand.offset.set(anchor.x / 10, -anchor.z / 10);
  hills.position.set(anchor.x, 0, anchor.z);
  const fl = Math.floor(tt * 7) % 2;
  sirenR.color.setHex(fl ? 0xff2222 : 0x3a0808); sirenB.color.setHex(fl ? 0x0c1438 : 0x2a6cff);
  for (const p of POWS) { p.g.position.y = 1.0 + Math.sin(tt * 3) * 0.15; p.g.userData.b.rotation.y = tt * 2; p.g.userData.ring.rotation.y = -tt * 1.5; p.g.userData.sp.material.rotation = Math.sin(tt * 2) * 0.15; }
  let n = 0;
  tmpQ.setFromEuler(tmpE.set(0, tt * 3, 0));
  for (const cn of COINS) {
    if (cn.got || n >= MAXC || cn.d > S.dist + 200) continue;
    tmpM.compose(cn.p, tmpQ, tmpS); coinMesh.setMatrixAt(n++, tmpM);
  }
  tmpM.compose(ZERO, tmpQ, tmpV.set(0, 0, 0));
  for (let i = n; i < coinMesh.count; i++) coinMesh.setMatrixAt(i, tmpM);
  coinMesh.instanceMatrix.needsUpdate = true;
  // hero: leans into a turn he has swiped for; turns round with hands up when caught
  const rate = 7 + S.spd * 0.42;
  if (S.state === 'menu' || S.state === 'icon') pose(hero, 'run', dt, 6.5);
  else if (S.state === 'caught' || S.state === 'over') pose(hero, S.caughtT > 0.35 || S.state === 'over' ? 'hands' : 'run', dt, rate);
  else pose(hero, S.air ? 'jump' : S.slide > 0 ? 'slide' : 'run', dt, rate);
  S.lean += ((S.turnOK ? -S.seg.turn * 0.55 : 0) - S.lean) * damp(10, dt);
  S.heroTurn += ((S.state === 'caught' || S.state === 'over' ? Math.PI : 0) - S.heroTurn) * damp(5, dt);
  const shadowG = groundAt(S.seg, S.dist, S.x, S.y + 0.01, 0);
  placeMan(hero, S.seg, S.dist, S.x, S.y, S.lean + S.heroTurn, shadowG);
  chuteG.visible = !!S.chuteOn;
  if (S.chuteOn) { chuteG.position.copy(hero.root.position); chuteG.position.y += 3.3; chuteG.rotation.y = hero.root.rotation.y; }
  const camT = S.high ? Math.max(shadowG, Math.min(S.y, 7.5)) : shadowG;   // up with the planes: stay at plane height, not the road between them
  S.camY += (camT - S.camY) * damp(5, dt);
  if (S.inv > 0 && S.state === 'play') hero.root.visible = Math.floor(tt * 14) % 2 === 0; else hero.root.visible = true;
  // the military police: right behind when chasing, far back otherwise (round the last corner too)
  const chasing = S.state === 'menu' || S.state === 'icon' || S.state === 'caught' || S.state === 'over' || S.t < S.chaseUntil;
  S.chaseC += ((chasing ? 1 : 0) - S.chaseC) * damp(chasing ? 3 : 0.7, dt);
  const near = S.state === 'caught' || S.state === 'over';
  mps.forEach((m, i) => {
    const side = i ? 1 : -1;
    const back = near ? 1.15 + i * 0.25 : S.state === 'menu' || S.state === 'icon' ? 3.2 + i * 0.6 : 1.9 + i * 0.5 + (1 - S.chaseC) * 9;
    const d = S.dist - back, seg = d < S.seg.start ? segAt(d) : S.seg;
    const tx = (seg === S.seg ? S.x : 0) + side * (near ? 0.75 : 0.85);
    m.x += (tx - m.x) * damp(near ? 6 : 4, dt);
    const my = seg === S.seg ? groundAt(seg, d, m.x, (m.y || 0), UP_AIR, true) : 0;   // they follow me up the ramps
    m.y = (m.y || 0) + (my - (m.y || 0)) * damp(14, dt);
    placeMan(m, seg, d, m.x, m.y, 0, m.y);
    pose(m, near && S.caughtT > 0.6 ? 'grab' : 'run', dt, S.state === 'menu' ? 6.5 : rate * 0.95);
    m.root.visible = m.shadow.visible = back < 11;
  });
  // camera (in the view, where the road runs toward -z)
  if (S.state === 'icon') {
    wantPos.set(1.5, 2.1, -3.1); wantLook.set(0.1, 1.45, 1.0);
  } else if (S.state === 'menu' && S.shop) {
    const a = Math.sin(tt * 0.4) * 0.35;
    wantPos.set(2.6 * Math.sin(a), 1.75, -3.6 * Math.cos(a)); wantLook.set(0, 0.55, 0);
  } else if (S.state === 'menu') {
    const a = Math.sin(tt * 0.25) * 0.5;
    wantPos.set(3.8 * Math.cos(a) + 0.5, 2.3, -5.6 - Math.sin(a) * 1.5); wantLook.set(0, 1.35, 1.2);
  } else if (S.state === 'caught' || S.state === 'over') {
    wantPos.set(S.x + 1.6, 3.0, 5.2); wantLook.set(S.x, 1.1, 0.4);
  } else {
    const up = Math.max(0, S.camY - 4);   // high up: a bit higher still, to see the next plane
    wantPos.set(S.x * 0.6, 5.2 + S.camY * 0.9 + up * 0.35 + (S.y - S.camY) * 0.3, 6.6); wantLook.set(S.x * 0.7, 0.1 + S.camY * 0.85 + up * 0.2 + (S.y - S.camY) * 0.35, -9);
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
  if (dt > 1.2 && S.state === 'play' && !S.paused) { pause(); dt = 0; }   // the tab or frame was away
  dt = Math.min(dt, 0.1);
  if (S.count > 0) {   // the 3-2-1 after a pause
    const k0 = Math.ceil(S.count);
    S.count -= dt;
    if (S.count <= 0) { S.count = 0; S.paused = false; acc = 0; countShow(0); }
    else if (Math.ceil(S.count) !== k0) countShow(Math.ceil(S.count));
  }
  if (!S.paused) {
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 14) { step(STEP); acc -= STEP; n++; }
    if (n >= 14) acc = 0;
    spawnProps();
    if (S.state === 'play') { while (S.genD < S.dist + 190) if (genRow() === false) break; }
    recycle();
    const z = zoneOf(S.dist);
    if (z !== S.zone) { S.zone = z; if (S.state === 'play') toast(THEMES[z].name + '\n' + ZK[z].sub, 2.6); }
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
show('menu'); bestLine(); walletLine();
$('ver').textContent = 'v' + GAME_V;
requestAnimationFrame(frame);

// ---------- score board (the same Firebase database as Shalishoot) ----------
const FB = { key: 'AIzaSyCPNEfi4e5nUel_k9FMiUMkdGZL1-I5Rc4', db: 'https://glimmerisle-93c86-default-rtdb.europe-west1.firebasedatabase.app' };
const net = (u, o) => (window.SHAL_FETCH || fetch)(u, o);
const FBK = 'soldierrun.fb';
const TOPIC = 'srun1';   // scores {s, c: coins, m: metres, t: corners, n: name, su: Shalishoot id}
const LOCAL = /^(localhost|127\.)/.test(location.hostname) || navigator.webdriver === true || window.SR_TEST === 1;   // test copies and test browsers never post scores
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
function warp(d) {   // tests: jump to metre d on a fresh straight stretch
  resetWorld(true);
  SEGS[0].end = d + 200;
  Object.assign(S, { dist: d, roadD: d - 40, propD: [d - 30, d - 30], fenceD: d - 36, lampD: d - 48, gateD: (Math.floor(d / ZONE_LEN) + 1) * ZONE_LEN, genD: d + 30, lastEnd: d, zone: zoneOf(d) });
}
window.SR = { S, act, start, warp, MODELS, pow: spawnPow, caught, hero: () => hero, zones: (a) => { ZORD = a.slice(); ZBAG = []; }, zoneOf, sea: seaCrossing, sky: skyRoute, spawn: spawnObs, tee: addTee, CHARS, setHero, wallet: (n) => { if (n !== undefined) { wallet = n; walletLine(); } return wallet; }, OBS: () => OBS, COINS: () => COINS, SEGS: () => SEGS, step };
