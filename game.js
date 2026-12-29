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
import { rboxG, ballG, cylG, leafG, frondG, tuftsG, rim, VMAT, bake, shade, softMan, makeSky, makeFx } from './look.js?v=30';

const $ = (id) => document.getElementById(id);
// the daily run (v29): the road is made from numbers that depend only on the date, so everyone gets the same road.
// rnd() is the usual random, except while a piece of a daily road is being made: then every piece has its own fixed numbers
// (withSeed), so it does not matter how fast a phone draws or what the player did before.
let rndF = Math.random;
const rnd = () => rndF();
function seeded(txt) {
  let h = 1779033703 ^ txt.length;
  for (let i = 0; i < txt.length; i++) { h = Math.imul(h ^ txt.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ilDay = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
let DAILY = '';   // the date of the daily run that is on, '' = a usual run
function withSeed(key, f) { if (!DAILY) return f(); const was = rndF; rndF = seeded(DAILY + '|' + key); try { return f(); } finally { rndF = was; } }
const pick = (a) => a[Math.floor(rnd() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (k, dt) => 1 - Math.exp(-k * dt);

const LW = 2.3, LX = [-LW, 0, LW];          // lane centres (x)
const GRAV = 40, JUMP_V = 13, LAUNCH_V = 26.5;   // launch pad: up to 8.8 m
const _G = GRAV;               // jump peak = v*v/2g = 2.1 m, 0.65 s in the air
const PH = 1.8, SLIDE_H = 0.75, PW = 0.32, PD = 0.3, SLIDE_T = 0.62;
const UP_RUN = 0.5, UP_AIR = 0.9;          // how far below a roof's edge I may be and still get onto it (running / in the air)
const STEP = 1 / 120;
const GAME_V = 30;   // shown on the menu; also in index.html (game.js?v=), the look.js import above and sw.js (CACHE)
const HALF_ROAD = 4.05;                     // the corner square is 8.1 x 8.1
const speedAt = (t) => 13 + 29 * (1 - Math.exp(-t / 140));   // 13 m/s, 23 after a minute, 29.5 after two, 34 after three, max 42 (Tom: harder)
// the speed a run has at metre d (it depends only on the time since the start, so also only on the way): for the daily road
function speedAtD(d) { let a = 0, b = Math.max(1, d / 13); for (let i = 0; i < 40; i++) { const t = (a + b) / 2; if (42 * t - 29 * 140 * (1 - Math.exp(-t / 140)) < d) a = t; else b = t; } return Math.round(speedAt(a) * 1000) / 1000; }

const LS = {
  get(k, d) { try { const v = localStorage.getItem('soldierrun.' + k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('soldierrun.' + k, String(v)); } catch (e) { /* private window */ } },
};
const SHAL = (() => { try { return window.parent !== window && typeof window.parent.chatOpen === 'function' ? window.parent : null; } catch (e) { return null; } })();

// ---------- renderer, scene, camera, light ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe3ee, 70, 210);
const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 320);
const hemi = new THREE.HemisphereLight(0xffffff, 0x9a8455, 1.9);
const sun = new THREE.DirectionalLight(0xfff3dd, 2.4);
scene.add(hemi, sun, sun.target);
const world = new THREE.Group();
scene.add(world);
// the sun's shadows: a box over the road from just behind me to 48 m ahead
const SUN_D = new THREE.Vector3(-8, 14, 6).normalize(), SUN_AT = new THREE.Vector3(0, 0, -20), sunR = new THREE.Vector3(), sunU = new THREE.Vector3(), BACKW = new THREE.Vector3(0, 0, -1);
let sunZ = 6;   // behind me while running; in front when the camera looks at the faces
{ const c = sun.shadow.camera; c.left = -15; c.right = 15; c.top = 27; c.bottom = -27; c.near = 1; c.far = 95; c.up.set(0, 0, -1); }
sun.shadow.normalBias = 0.05; sun.shadow.bias = -0.0004; sun.shadow.radius = 2;
function placeSun(k) {   // moves in whole shadow pixels with the road, so the edges do not crawl
  sunZ += ((S.state === 'play' ? 6 : -7) - sunZ) * k;
  SUN_D.set(-8, 14, sunZ).normalize(); sunR.crossVectors(BACKW, SUN_D).normalize(); sunU.crossVectors(SUN_D, sunR);
  const tx = 30 / sun.shadow.mapSize.x, ty = 54 / sun.shadow.mapSize.y, w = world.position;
  const a = w.dot(sunR), b = w.dot(sunU), da = a - Math.round(a / tx) * tx, db = b - Math.round(b / ty) * ty;
  sun.target.position.copy(SUN_AT).addScaledVector(sunR, da).addScaledVector(sunU, db);
  sun.position.copy(sun.target.position).addScaledVector(SUN_D, 48);
}
// how rich the picture is: 2 = all, 1 = lighter shadows, 0 = no shadows. Falls by itself on a phone that can't keep up
let QUAL = -1;
function setQual(q) {
  if (q === QUAL) return;
  const QUAL0 = QUAL < 0;   // the first time: nothing is compiled yet
  QUAL = q;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, [1.15, 1.4, 1.75][q]));
  renderer.setSize(innerWidth, innerHeight, false);
  if (q > 0 || QUAL0) sun.castShadow = q > 0;   // no shadows = new shaders, a long stop: never in the middle of a run (settleQual does it after)
  sun.shadow.mapSize.set(q > 1 ? 1024 : 512, q > 1 ? 2048 : 1024);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
}
function settleQual() { if (S.state !== 'play' && sun.castShadow !== QUAL > 0) sun.castShadow = QUAL > 0; }
const PACE = { n: 0, t: 0, before: 0, done: false };
function watchPace(dt) {   // called with the real frame time while running
  if (PACE.done || QUAL <= 0 || window.SR_TEST || dt > 0.3) return;
  PACE.n++; PACE.t += dt;
  if (PACE.t < 3) return;
  const avg = PACE.t / PACE.n;
  PACE.n = PACE.t = 0;
  if (PACE.before && avg > PACE.before * 0.88) { setQual(QUAL + 1); PACE.done = true; LS.set('qual', GAME_V + ':' + QUAL); return; }   // lighter did not help (a 30 fps phone mode): keep it pretty
  if (avg > 1 / 40) { PACE.before = avg; setQual(QUAL - 1); LS.set('qual', GAME_V + ':' + QUAL); } else PACE.done = true;
}

let baseFov = 65;
function fit() {
  const w = innerWidth, h = innerHeight, aspect = w / h;
  renderer.setSize(w, h, false);
  camera.aspect = aspect;
  // portrait phones: widen the view so all three lanes stay on screen
  camera.fov = baseFov = clamp((2 * Math.atan(4.4 / (aspect * 9)) * 180) / Math.PI, 55, 82);
  camera.updateProjectionMatrix();
}
addEventListener('resize', fit);
{ const q = LS.get('qual', '').split(':'); setQual(+q[0] === GAME_V ? clamp(+q[1] || 0, 0, 2) : 2); }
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
function addSeg() { const p = SEGS[SEGS.length - 1]; return withSeed('s' + (p ? p.i + 1 : 0), addSeg0); }
function addSeg0() {
  const p = SEGS[SEGS.length - 1];
  if (!p) { SEGS.push({ i: 0, start: -100, end: 300 + rnd() * 120, ox: 0, oz: 100, h: 0, turn: pick([-1, 1]) }); return true; }
  if (p.fork && !p.chosen) return false;
  pt(p, p.end, 0, v1);
  const pp = SEGS[SEGS.length - 2];
  const tr = pick([-1, 1]), turn = pp && pp.turn === p.turn ? -p.turn : tr;   // left and right both, never three the same way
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
const blot = (g, x, y, r, c0, c1) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, c0); q.addColorStop(1, c1); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); };
const asphalt = (g, w, h) => {
  g.fillStyle = '#64666b'; g.fillRect(0, 0, w, h);
  const k = w / 256;
  for (let i = 0; i < 26; i++) { const x = rnd() * w, y = rnd() * h, r = (18 + rnd() * 34) * k, d = rnd() < 0.5; for (const o of [-h, 0, h]) blot(g, x, y + o, r, d ? 'rgba(40,42,50,.13)' : 'rgba(150,146,138,.12)', 'rgba(90,90,90,0)'); }
  for (let i = 0; i < 5200 * k; i++) { const v = 74 + Math.floor(rnd() * 56); g.fillStyle = `rgba(${v},${v},${v + 4},.5)`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.4, 1 + rnd() * 1.4); }
};
const crack = (g, x, y, n) => { g.strokeStyle = 'rgba(34,34,38,.5)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y); let a = rnd() * 6; for (let i = 0; i < n; i++) { a += (rnd() - 0.5) * 1.3; x += Math.cos(a) * 11; y += Math.sin(a) * 11; g.lineTo(x, y); } g.stroke(); };
const worn = (g, n, w, h, c) => { g.fillStyle = c; for (let i = 0; i < n; i++) g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.6, 1 + rnd() * 2.6); };

const groundPaint = (g, w, h, cols, blades, len) => {   // soft patches that wrap round, then short strokes
  g.fillStyle = '#f1f1ea'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 46; i++) { const x = rnd() * w, y = rnd() * h, r = 40 + rnd() * 80, c = cols[i % cols.length]; for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) blot(g, x + ox, y + oy, r, c, c.replace(/,[^,]*\)$/, ',0)')); }
  for (let i = 0; i < blades; i++) { const x = rnd() * w, y = rnd() * h, d = rnd() < 0.55; g.strokeStyle = d ? 'rgba(84,104,54,.3)' : 'rgba(255,255,220,.36)'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * len * 0.8, y - rnd() * len); g.stroke(); }
};
const TX = {
  tread: canvasTex(64, 64, (g, w, h) => {   // steel ramp: bars across the slope
    g.fillStyle = '#6a6f57'; g.fillRect(0, 0, w, h); speckle(g, w, h, 160, 80, 40);
    g.fillStyle = '#8b917a'; for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 5, h);
  }, [1, 1]),
  road: canvasTex(512, 512, (g, w, h) => {
    asphalt(g, w, h);
    for (const x of [92, 256, 420]) for (const s of [-36, 36]) { const q = g.createLinearGradient(x + s - 18, 0, x + s + 18, 0); q.addColorStop(0, 'rgba(40,40,46,0)'); q.addColorStop(0.5, 'rgba(40,40,46,.2)'); q.addColorStop(1, 'rgba(40,40,46,0)'); g.fillStyle = q; g.fillRect(x + s - 18, 0, 36, h); }   // wheel tracks
    crack(g, 130, 110, 6);
    g.fillStyle = '#f7f2e2'; for (const x of [182, 329]) g.fillRect(x - 6, 0, 12, 236);
    g.fillStyle = '#ffc93a'; g.fillRect(12, 0, 11, h); g.fillRect(w - 23, 0, 11, h);
    worn(g, 1500, w, h, 'rgba(96,97,101,.55)');
    for (const [a, b] of [[0, 1], [w, -1]]) { const q = g.createLinearGradient(a, 0, a + 46 * b, 0); q.addColorStop(0, 'rgba(28,24,18,.42)'); q.addColorStop(1, 'rgba(28,24,18,0)'); g.fillStyle = q; g.fillRect(b > 0 ? 0 : w - 46, 0, 46, h); }   // dirt by the curb
  }),
  asph: canvasTex(512, 512, (g, w, h) => { asphalt(g, w, h); }),
  // the ground, nearly white (each area gives the colour): grass, sand, paving, sea
  grass: canvasTex(512, 512, (g, w, h) => groundPaint(g, w, h, ['rgba(255,250,190,.5)', 'rgba(150,190,120,.42)', 'rgba(205,225,150,.45)'], 5200, 11), [20, 20]),
  sand: canvasTex(512, 512, (g, w, h) => { groundPaint(g, w, h, ['rgba(255,240,215,.5)', 'rgba(205,175,150,.4)', 'rgba(255,225,185,.4)'], 1500, 3); g.lineWidth = 3; for (let i = 0; i < 34; i++) { const y = (i / 34) * h; g.strokeStyle = i % 2 ? 'rgba(160,120,90,.13)' : 'rgba(255,255,240,.25)'; g.beginPath(); for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin((x / w) * 12.566 + i * 0.9) * 5); g.stroke(); } }, [20, 20]),
  pave: canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#aeaaa0'; g.fillRect(0, 0, w, h); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = 186 + Math.floor(rnd() * 26); g.fillStyle = `rgb(${v},${v - 3},${v - 10})`; g.fillRect(x * 32 + 1.5, y * 32 + 1.5, 29, 29); } speckle(g, w, h, 1500, 165, 40); }, [40, 40]),
  sea: canvasTex(512, 512, (g, w, h) => {
    groundPaint(g, w, h, ['rgba(190,235,245,.4)', 'rgba(130,175,205,.45)', 'rgba(215,245,250,.3)'], 0, 0);
    g.lineCap = 'round';
    for (let i = 0; i < 120; i++) { const x = rnd() * w, y = rnd() * h, l = 12 + rnd() * 30; for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 1.5 + (i % 3); g.beginPath(); g.moveTo(x + ox - l, y + oy); g.quadraticCurveTo(x + ox - l / 2, y + oy - 6, x + ox, y + oy); g.quadraticCurveTo(x + ox + l / 2, y + oy - 6, x + ox + l, y + oy); g.stroke(); } }
  }, [20, 20]),
  // what lies along the road: gravel fading into the ground; curbs; roof tiles; corrugated sheet; concrete; plaster
  verge: canvasTex(128, 256, (g, w, h) => {
    for (let i = 0; i < 2600; i++) { const x = Math.pow(rnd(), 1.7) * w, v = 150 + Math.floor(rnd() * 70); g.fillStyle = `rgba(${v},${v - 8},${v - 22},${(1 - x / w) * 0.9})`; const r = 2 + rnd() * 5; g.beginPath(); g.ellipse(x, rnd() * h, r, r * 0.7, rnd() * 3, 0, 7); g.fill(); }
    const q = g.createLinearGradient(0, 0, w, 0); q.addColorStop(0, 'rgba(186,172,144,.95)'); q.addColorStop(0.45, 'rgba(186,172,144,.5)'); q.addColorStop(1, 'rgba(186,172,144,0)'); g.globalCompositeOperation = 'destination-over'; g.fillStyle = q; g.fillRect(0, 0, w, h);
  }),
  curb: canvasTex(16, 256, (g, w, h) => { g.fillStyle = '#cfcac0'; g.fillRect(0, 0, w, h); speckle(g, w, h, 260, 170, 50); g.fillStyle = 'rgba(70,66,58,.55)'; for (let i = 0; i < 10; i++) g.fillRect(0, i * 25.6, w, 2); }),
  curbR: canvasTex(16, 256, (g, w, h) => { for (let i = 0; i < 10; i++) { g.fillStyle = i % 2 ? '#e9e6de' : '#cf3a30'; g.fillRect(0, i * 25.6, w, 26); } worn(g, 160, w, h, 'rgba(120,112,100,.4)'); }),
  curbB: canvasTex(16, 256, (g, w, h) => { for (let i = 0; i < 10; i++) { g.fillStyle = i % 2 ? '#eceae4' : '#2f66b8'; g.fillRect(0, i * 25.6, w, 26); } worn(g, 160, w, h, 'rgba(120,112,100,.4)'); }),
  tiles: canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#b5512f'; g.fillRect(0, 0, w, h); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = rnd() * 34 - 17; g.fillStyle = `rgb(${196 + v},${94 + v * 0.8},${58 + v * 0.6})`; g.beginPath(); g.rect(x * 16 + 1, y * 16, 14, 7); g.arc(x * 16 + 8, y * 16 + 7, 7, 0, Math.PI); g.fill(); g.fillStyle = 'rgba(60,16,6,.32)'; g.fillRect(x * 16, y * 16 + 13, 16, 3); } }, [5, 5]),
  corr: canvasTex(256, 64, (g, w, h) => { for (let x = 0; x < w; x++) { const v = 214 + Math.sin((x / w) * Math.PI * 32) * 26; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, 1, h); } }, [2, 1]),
  conc: canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#e4e1d8'; g.fillRect(0, 0, w, h); for (let i = 0; i < 30; i++) blot(g, rnd() * w, rnd() * h, 14 + rnd() * 40, rnd() < 0.5 ? 'rgba(120,115,100,.16)' : 'rgba(255,255,250,.2)', 'rgba(200,200,190,0)'); speckle(g, w, h, 1100, 175, 55); g.strokeStyle = 'rgba(80,76,66,.4)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2); }),
  plaster: canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, w, h); for (let i = 0; i < 24; i++) blot(g, rnd() * w, rnd() * h, 16 + rnd() * 46, 'rgba(170,155,125,.13)', 'rgba(200,190,170,0)'); const q = g.createLinearGradient(0, h, 0, h * 0.72); q.addColorStop(0, 'rgba(96,78,50,.5)'); q.addColorStop(1, 'rgba(120,100,70,0)'); g.fillStyle = q; g.fillRect(0, 0, w, h); }),
  glow: canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 1, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }),
  beam: canvasTex(64, 128, (g, w, h) => { for (let y = 0; y < h; y++) { const t = y / h, q = g.createLinearGradient(0, 0, w, 0), a = Math.pow(1 - t, 1.6) * 0.9, e = 0.32 - t * 0.3; q.addColorStop(0, 'rgba(255,255,255,0)'); q.addColorStop(Math.max(0.01, e), 'rgba(255,255,255,0)'); q.addColorStop(0.5, `rgba(255,255,255,${a})`); q.addColorStop(Math.min(0.99, 1 - e), 'rgba(255,255,255,0)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, h - 1 - y, w, 1.2); } }),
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
const lam = (map, o) => new THREE.MeshLambertMaterial(Object.assign({ map }, o || {}));
const M_CURB = [lam(TX.curb), lam(TX.curbR), lam(TX.curbB)], M_TILES = lam(TX.tiles), M_VERGE = lam(TX.verge, { transparent: true, depthWrite: false }), M_PAVE = lam(TX.pave), M_TUFT = new THREE.MeshLambertMaterial({ vertexColors: true });
const M_WIN = new THREE.MeshLambertMaterial({ color: 0x4d6f8c, emissive: 0xffb84a, emissiveIntensity: 0 });   // window glass: lit from inside at night
M_WIN.userData.keep = true;
const M_BEAM = new THREE.MeshBasicMaterial({ map: TX.beam, color: 0xfff0c0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
const M_POOL = new THREE.MeshBasicMaterial({ map: TX.glow, color: 0xffc878, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending });
const TINTED = new Map();   // plaster, corrugated sheet and concrete in any colour
const tint = (tex, c) => { const k = tex + c; if (!TINTED.has(k)) TINTED.set(k, lam(TX[tex], { color: c })); return TINTED.get(k); };
// a window: light frame, a sill, glass. f: 'z' = on a front wall, 's' = on a side wall (side s)
function win(p, w, h, x, y, z, f, s, frame) {
  const c = frame || 0xf3efe4;
  if (f === 's') { box(p, 0.07, h + 0.18, w + 0.18, c, x, y, z); box(p, 0.09, h, w, M_WIN, x + s * 0.012, y, z); box(p, 0.11, h, 0.06, c, x + s * 0.012, y, z); box(p, 0.2, 0.07, w + 0.3, c, x + s * 0.05, y - h / 2 - 0.1, z); }
  else { box(p, w + 0.18, h + 0.18, 0.07, c, x, y, z); box(p, w, h, 0.09, M_WIN, x, y, z + 0.012); box(p, 0.06, h, 0.11, c, x, y, z + 0.012); box(p, w + 0.3, 0.07, 0.2, c, x, y - h / 2 - 0.1, z + 0.05); }
}
function door(p, w, h, x, y, z, c) { box(p, w + 0.2, h + 0.1, 0.07, 0xf3efe4, x, y + 0.05, z); box(p, w, h, 0.1, c, x, y, z + 0.015); box(p, w * 0.7, h * 0.32, 0.12, new THREE.Color(c).multiplyScalar(0.82).getHex(), x, y + h * 0.22, z + 0.012); add(p, ballG(0.05, 8, 6), mat(0xe0c060), x + w * 0.36, y - 0.05, z + 0.09); }
const wheels = (p, r, w, xs, zs) => { for (const z of zs) for (const s of [-1, 1]) { add(p, cylG(r, r, w, 18), mat(0x202022), s * xs, r, z).rotation.z = Math.PI / 2; add(p, cylG(r * 0.56, r * 0.56, w + 0.03, 12), mat(0xb9bcc0), s * xs, r, z).rotation.z = Math.PI / 2; } };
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
const winTexes = [['#5d7a92', '#9cc0da', '#cfe2f0'], ['#5f7283', '#93a9bb', '#d0dee8'], ['#bcae92', '#5b6670', '#8b98a2']].map(([bg, a, b]) => canvasTex(64, 128, (g, w, h) => {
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
TX.pit = canvasTex(512, 224, (g, w, h) => {   // looking into a hole: the far wall in layers of earth, then the dark
  const r = g.createLinearGradient(0, 0, 0, h); r.addColorStop(0, '#9a7348'); r.addColorStop(0.2, '#70502f'); r.addColorStop(0.42, '#3b2817'); r.addColorStop(0.68, '#120b06'); r.addColorStop(1, '#050302');
  g.fillStyle = r; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 5; i++) { g.strokeStyle = `rgba(${i % 2 ? '40,24,12' : '190,150,100'},${0.34 - i * 0.05})`; g.lineWidth = 5 - i * 0.6; g.beginPath(); for (let x = 0; x <= w; x += 20) g.lineTo(x, 14 + i * 17 + Math.sin(x * 0.03 + i) * 4 + rnd() * 5); g.stroke(); }
  for (let i = 0; i < 46; i++) { const y = rnd() * h * 0.45, v = 1 - y / (h * 0.5); g.fillStyle = `rgba(${170 * v + 20},${135 * v + 12},${95 * v + 8},.8)`; g.beginPath(); g.ellipse(rnd() * w, y, 4 + rnd() * 8, 3 + rnd() * 5, 0, 0, 7); g.fill(); }
  for (const [a, b] of [[0, 1], [w, -1]]) { const q = g.createLinearGradient(a, 0, a + 60 * b, 0); q.addColorStop(0, 'rgba(110,80,48,.8)'); q.addColorStop(1, 'rgba(40,26,14,0)'); g.fillStyle = q; g.fillRect(b > 0 ? 0 : w - 60, 0, 60, h); }
});
TX.water = canvasTex(256, 256, (g, w, h) => {
  const wq = g.createLinearGradient(0, 0, 0, h); wq.addColorStop(0, '#2f86b4'); wq.addColorStop(0.5, '#3f9cc6'); wq.addColorStop(1, '#2f86b4'); g.fillStyle = wq; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 18; i++) blot(g, rnd() * w, rnd() * h, 20 + rnd() * 40, i % 2 ? 'rgba(20,80,130,.3)' : 'rgba(150,230,240,.25)', 'rgba(60,150,190,0)');
  g.lineCap = 'round';
  for (let i = 0; i < 44; i++) { const x = rnd() * w, y = rnd() * h, l = 6 + rnd() * 16; g.strokeStyle = `rgba(255,255,255,${0.2 + rnd() * 0.4})`; g.lineWidth = 1 + (i % 3) * 0.6; g.beginPath(); g.moveTo(x - l, y); g.quadraticCurveTo(x - l / 2, y - 3, x, y); g.quadraticCurveTo(x + l / 2, y - 3, x + l, y); g.stroke(); }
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
// Tom's icon sheet (8 Dec, tests/cut_run_icons.py -> ui/*.webp)
const ICON = (n, c = 'ic') => `<img class="${c}" src="ui/${n}.webp?v=${GAME_V}" alt="">`;
for (const n of ['siren', 'medal', 'snd-off', 'p-magnet', 'p-shield', 'p-x2', 'p-chute']) new Image().src = `ui/${n}.webp?v=${GAME_V}`;   // ready before they show
const POWER = {
  magnet: { n: 'מגנט', t: 10 },
  shield: { n: 'גימלים', t: 25 },
  x2: { n: 'נקודות x2', t: 12 },
  chute: { n: 'מצנח', t: 1 },   // kept until I fall from a plane (air force base only)
};

// ---------- ground (follows the view, its pattern stays put) and far hills ----------
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400, 60, 60), new THREE.MeshLambertMaterial({ color: 0xd9c08a, map: TX.grass }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
world.add(ground);
const sky = makeSky();
sky.mesh.scale.setScalar(250);
scene.add(sky.mesh);
const fx = makeFx();
world.add(fx.mesh);
const glowR = new THREE.SpriteMaterial({ map: TX.glow, color: 0xff3030, blending: THREE.AdditiveBlending, depthWrite: false }), glowB = new THREE.SpriteMaterial({ map: TX.glow, color: 0x3a7dff, blending: THREE.AdditiveBlending, depthWrite: false });
const sirenR = new THREE.MeshBasicMaterial({ color: 0xff2222 }), sirenB = new THREE.MeshBasicMaterial({ color: 0x2a5cff });
function sirenGlow(g, y, z) {   // the flashing halo over a police car, its headlights and their light on the road
  for (const [m, x] of [[glowR, -0.4], [glowB, 0.4]]) { const s = new THREE.Sprite(m); s.scale.set(2.6, 2.6, 1); s.position.set(x, y, z); g.add(s); }
  const b = add(g, beamGeo, M_BEAM, 0, 0.06, 0); b.userData.keep = true; b.renderOrder = 2;
}
const beamGeo = new THREE.PlaneGeometry(4.6, 11, 1, 4); beamGeo.rotateX(-Math.PI / 2); beamGeo.rotateY(Math.PI); beamGeo.translate(0, 0, 5.6);

// ---------- people ----------
// ---------- 3D models made from Tom's pictures (tests/make_model.py packs them: rigged, small) ----------
const MODELS = {};
const LOADING = {};
const loadModel = (name, ext) => LOADING[name] || (LOADING[name] = fetchModel(name, ext || 'jpg').catch((e) => { delete LOADING[name]; throw e; }));
async function fetchModel(name, ext) {
  const [buf, img] = await Promise.all([
    fetch(`models/${name}.bin?v=${GAME_V}`).then((r) => { if (!r.ok) throw new Error('model ' + r.status); return r.arrayBuffer(); }),
    new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = `models/${name}.${ext}?v=${GAME_V}`; }),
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
  if (!h.static) {   // people: round normals - every corner takes the average of the faces that meet there (no flat patches on the face)
    const sum = new Map(), key = (i) => P[i * 4] + ',' + P[i * 4 + 1] + ',' + P[i * 4 + 2];
    for (let i = 0; i < I.length; i += 3) {
      v1.fromArray(pos, I[i] * 3); v2.fromArray(pos, I[i + 1] * 3).sub(v1); v3.fromArray(pos, I[i + 2] * 3).sub(v1); v2.cross(v3);
      for (let c = 0; c < 3; c++) { const k = key(I[i + c]); if (!sum.has(k)) sum.set(k, new THREE.Vector3()); sum.get(k).add(v2); }
    }
    for (let i = 0; i < n; i++) { const q = sum.get(key(i)); if (q && q.lengthSq() > 0) { v1.copy(q).normalize(); if (v1.x * nor[i * 3] + v1.y * nor[i * 3 + 1] + v1.z * nor[i * 3 + 2] > 0) v1.toArray(nor, i * 3); } }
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
  MODELS[name].mat = h.static ? MODELS[name].mat : rim(MODELS[name].mat, 0.45);
  if (h.parts) {
    const M = MODELS[name]; let at = 0;
    if (h.ds) M.mat.side = THREE.DoubleSide;   // thin sheets: cloth, leaves
    if (h.parts.length > 1) h.parts.forEach(([, k], i) => { g.addGroup(at, k, i); at += k; });
    M.mats = h.parts.map(([k]) => (k === 'win' ? M_WIN : k.startsWith('lit:') ? new THREE.MeshBasicMaterial({ color: parseInt(k.slice(4), 16) }) : k === 'paint' ? 'paint' : M.mat));
    M.paints = new Map();
  }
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
  mesh.add(bones[0]); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = false;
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
  const { root, body, legs, arms } = softMan(o);
  if (o.vest) {
    const v = add(body, new THREE.PlaneGeometry(0.42, 0.34), new THREE.MeshBasicMaterial({ map: TX.mp }), 0, 1.14, 0.178);
    v.material.color.setScalar(0.85);
  }
  return { root, body, legs, arms, shadow: manShadow(), ph: rnd() * 6, x: 0 };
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
const BASE = { shirt: 0x7c8a4c, pants: 0x6d7a45, boot: 0x3a2a1c, belt: 0x4a4028, skin: 0xe0ab80, helmet: 0x5f6f3a, pack: 0x5f6d3c, packTop: 0x515e33 };
const CHARS = [
  { id: 'tiron', n: 'הטירון', d: 'קסדה, תרמיל ורובה. יוצא לדרך', p: 0, o: { model: 'hero' } },
  { id: 'jobnik', n: "הג'ובניק", d: 'קפה ביד ומשקפיים. לא רגיל לרוץ', p: 300, o: { model: 'jobnik', hat: 'hair', hairTop: 0x2a1d14, glasses: 0x202020, hold: 'mug', pack: 0, shirt: 0x86944f } },
  { id: 'golani', n: "הגולנצ'יק", d: 'כומתה חומה, לב של אריה', p: 700, o: { model: 'golani', hat: 'beret', beret: 0x6b4526 } },
  { id: 'tzanhan', n: 'הצנחן', d: 'כומתה אדומה ונעליים אדומות', p: 1200, o: { model: 'tzanhan', hat: 'beret', beret: 0x8e1d2c, boot: 0x9a4526, glasses: 0x111111 } },
  { id: 'givati', n: 'הגבעתית', d: 'כומתה סגולה וקוקו שמתנפנף', p: 1800, o: { model: 'givati', hat: 'beret', beret: 0x6a2a80, hair: 0x4a2c18, hairTop: 0x4a2c18, skin: 0xe2b48c, lashes: true, eye: 0x4a6a3a } },
  { id: 'tabah', n: 'הטבח', d: 'בורח עם המצקת. השקשוקה תחכה', p: 2500, o: { model: 'tabah', hat: 'chef', shirt: 0xf0f0f0, apron: true, hold: 'ladle', pack: 0, belt: 0xcfcfcf } },
  { id: 'shiryon', n: 'השריונר', d: 'קסדת טנק וסרבל. רגיל לרכב, לא לרוץ', p: 3500, o: { model: 'shiryon', hat: 'beret', beret: 0x161616, shirt: 0x5a6142, pants: 0x5a6142, belt: 0x2f2f25, pack: 0 } },
  { id: 'komando', n: 'הקומנדו', d: 'אפוד מלא וכובע גרב. המצ לא רואה אותו בלילה', p: 5000, o: { model: 'komando', hat: 'beanie', beanie: 0x26292c, shirt: 0x343a40, pants: 0x2c3136, belt: 0x17191b, boot: 0x1a1a1c, glasses: 0x0a0a0a, pack: 0x26292d, packTop: 0x1d2023 } },
  { id: 'ramatkal', n: 'הרמטכ"ל', d: 'כובע מצחייה ודרגות זהב. גם הוא בורח', p: 9000, o: { model: 'ramatkal', hat: 'cap', capC: 0x55613a, stars: true, shirt: 0x929d68, pants: 0x6c784a, belt: 0x2b2b2b, pack: 0 } },
];
const charOf = (id) => CHARS.find((c) => c.id === id) || CHARS[0];
const OWN = new Set(LS.get('own', 'tiron').split(','));
let wallet = +LS.get('wallet', 0) || 0, myChar = OWN.has(LS.get('char', 'tiron')) ? LS.get('char', 'tiron') : 'tiron';
let hero = makeMan(Object.assign({}, BASE, charOf(myChar).o)), heroId = '', heroWant = '';
world.add(hero.root, hero.shadow); hero.root.visible = false;   // hidden until its 3D model is here
function putHero(id) {
  const ph = hero.ph;
  world.remove(hero.root, hero.shadow);
  hero = makeMan(Object.assign({}, BASE, charOf(id).o)); hero.ph = ph; heroId = id;
  world.add(hero.root, hero.shadow);
}
function setHero(id) {   // the one before stays until the new model has loaded; no network = the simple drawn one
  heroWant = id;
  if (id === heroId) return;
  const m = charOf(id).o.model;
  if (MODELS[m]) { putHero(id); return; }
  loadModel(m).catch((e) => console.warn(m + ' model', e)).then(() => { if (heroWant === id && heroId !== id) putHero(id); });
}
setHero(myChar);
setTimeout(() => { if (!heroId) putHero(heroWant); }, 6000);
const loadChars = async () => { for (const c of CHARS) await loadModel(c.o.model).catch(() => {}); };   // the shop: all of them, one after the other
const mps = [0, 1].map((i) => {
  const m = makeMan({ shirt: 0x6b7048, pants: 0x5c6040, boot: 0x1c1c1c, belt: 0x1c1c1c, skin: i ? 0xc68f65 : 0xe0b48e, helmet: 0xf3f3f3, vest: true });
  world.add(m.root, m.shadow);
  return m;
});
// obstacles made from Tom's 3D models (tests/make_static.py fits each one into its obstacle's box): the drawn ones swap over when it loads
function modelObs(kind, name, surf, deco) {
  loadModel(name).then(() => {
    const M = MODELS[name];
    const fill = (g) => { g.clear(); g.add(new THREE.Mesh(M.g, M.mat)); if (deco) deco(g); return shade(g); };
    OB[kind].build = () => fill(new THREE.Group());
    if (surf) OB[kind].surf = surf;
    for (const g of POOL[kind] || []) fill(g);
    for (const o of OBS) if (o.kind === kind) fill(o.g);
  }).catch((e) => console.warn(name + ' model', e));
}
modelObs('truck', 'truck', (o, dd) => (dd < 5.4 ? 3.32 : dd < 7.2 ? 3.08 : 2.88));   // canvas, its front, the cab
modelObs('cont', 'cont');
modelObs('mpcar', 'mpcar', null, (g) => {   // the flashing lights on its light bar
  add(g, boxG(0.6, 0.14, 0.3), sirenR, -0.32, 1.57, -2.23); add(g, boxG(0.6, 0.14, 0.3), sirenB, 0.32, 1.57, -2.23); sirenGlow(g, 1.65, -2.1);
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
  let g = a.pop();
  if (!g) { const was = rndF; rndF = Math.random; try { g = bake(build()); } finally { rndF = was; } }   // how a thing looks is never part of the daily road
  g.visible = true; g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.scale.set(1, 1, 1);
  if (!g.parent) world.add(g);
  return g;
}
function give(kind, g) { g.visible = false; (POOL[kind] || (POOL[kind] = [])).push(g); }

// obstacles: origin = middle of the face toward the player, the body goes back (-z) by len
const bagG = rboxG(0.56, 0.31, 0.76, 0.14);
const OB = {
  bags: { hw: 1.0, len: 0.8, y0: 0, y1: 0.85, build() {
    const g = new THREE.Group();
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - (r === 2 ? 1 : 0); i++) {
      const b = add(g, bagG, mat([0xd2b683, 0xc4a570, 0xdcc391][(i + r) % 3]), -0.76 + i * 0.5 + (r % 2) * 0.25, 0.15 + r * 0.27, -0.4);
      b.rotation.y = (rnd() - 0.5) * 0.2; b.rotation.z = (rnd() - 0.5) * 0.08;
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
    box(g, 2.2, 1.43, 8, tint('conc', 0xc9c4b0), 0, 0.715, -4);
    box(g, 2.3, 0.14, 8.1, 0xb4af9d, 0, 1.48, -4.02);
    box(g, 2.22, 0.22, 7.96, 0x7d7967, 0, 0.11, -4);
    box(g, 1.3, 0.17, 0.06, 0x1d1d1d, 0, 1.0, 0.01);
    for (const s of [-1, 1]) for (const z of [-2.2, -5.6]) box(g, 0.05, 0.17, 1.1, 0x1d1d1d, s * 1.1, 1.0, z);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) add(g, rboxG(0.56, 0.28, 0.42, 0.12), mat([0xd2b683, 0xc4a570][i % 2]), s * 0.78, 0.14 + i * 0.25, 0.35);
    box(g, 0.05, 1.5, 0.05, 0x333333, 1.0, 2.3, -7.6);
    return g;
  } },
  // an army caravan: go round it, or up a ramp onto its roof
  caravan: { hw: 1.12, len: 7, y0: 0, y1: 2.75, surf: () => 2.75, build() {
    const g = new THREE.Group();
    box(g, 2.2, 2.4, 7, tint('corr', 0xf0e2ba), 0, 1.45, -3.5);
    box(g, 2.3, 0.15, 7.1, 0xc9bd98, 0, 2.675, -3.5); box(g, 2.215, 0.3, 7.01, 0x5f8a5a, 0, 0.75, -3.5);
    box(g, 2.21, 0.1, 6.98, 0x8a8068, 0, 0.32, -3.5);
    for (const z of [-0.5, -3.5, -6.5]) for (const s of [-1, 1]) box(g, 0.22, 0.26, 0.22, 0x55554f, s * 0.9, 0.13, z);
    door(g, 0.75, 1.75, -0.48, 1.22, 0.02, 0x9a6b40);
    win(g, 0.6, 0.55, 0.55, 1.7, 0.02, 'z');
    for (const s of [-1, 1]) for (const z of [-1.8, -5.2]) win(g, 1.1, 0.65, s * 1.1, 1.75, z, 's', s);
    box(g, 0.5, 0.35, 0.5, 0xcfcfcf, 0.55, 2.4, -0.3);
    return g;
  } },
};
Object.assign(OB, {
  // an old asbestos hut (Shalishoot): 10 m pieces in a row block one lane for a while; too tall to get onto
  asb: { hw: 1.15, len: 10, y0: 0, y1: 4.3, build() {
    const g = new THREE.Group();
    const wall = new THREE.MeshLambertMaterial({ map: TX.asb });
    box(g, 2.3, 3.9, 10, wall, 0, 1.95, -5);
    const roof = add(g, prism(1.5, 10.2, 0.55), mat(0xaaa79e), 0, 4.25, -5);
    roof.scale.x = 1.05;
    for (const s of [-1, 1]) for (const z of [-2.5, -7.5]) win(g, 1.4, 0.9, s * 1.15, 2.3, z, 's', s, 0x8a877e);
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
    box(g, 10, 0.06, 23.6, 0x77828c, 0, 1.62, -12); for (const x of [-4.6, 4.6]) box(g, 0.14, 0.02, 23.4, 0xffd23a, x, 1.655, -12);
    for (const s of [-1, 1]) { box(g, 0.1, 0.1, 24, 0xd8d8d8, s * 5.1, 2.5, -12); for (let z = -0.5; z > -24; z -= 3) box(g, 0.08, 0.9, 0.08, 0xd8d8d8, s * 5.1, 2.05, z); }
    box(g, 1.6, 3.6, 6, 0x9aa3ab, 4.4, 3.4, -13); box(g, 1.62, 0.7, 5, 0x2b3a4d, 4.4, 4.4, -13);
    box(g, 0.25, 4, 0.25, 0x555b60, 4.4, 7, -13);
    add(g, new THREE.CircleGeometry(1.3, 20), mat(0xf2f2f2), 0, 1.66, -4).rotation.x = -Math.PI / 2;
    add(g, new THREE.CircleGeometry(1.05, 20), mat(0x77828c), 0, 1.67, -4).rotation.x = -Math.PI / 2;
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
    const c = 0xa3ad9f;
    add(g, rboxG(2.4, 2.4, 20, 0.5), mat(c), 0, 6.3, -10);
    box(g, 2.0, 0.06, 19, 0x8d968b, 0, 7.52, -10);
    add(g, rboxG(2.0, 1.7, 3.0, 0.7), mat(c), 0, 6.1, -20.7); box(g, 1.3, 0.4, 0.3, 0x26313c, 0, 6.72, -21.85);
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
    for (const z of [0.05, -3.45]) for (let i = 0; i < 9; i++) box(g, 0.7 + rnd() * 0.4, 0.07, 0.25, 0x6d6e72, -3.6 + i * 0.9, 0.035, z + (rnd() - 0.5) * 0.1);
    for (const s of [-1, 1]) add(g, new THREE.ConeGeometry(0.22, 0.6, 8), mat(0xff7a1a), s * 3.85, 0.3, 0.7);
    return g;
  } },
  // sandbags across the whole road: jump
  barricade: { hw: 4.1, len: 0.9, y0: 0, y1: 0.85, build() {
    const g = new THREE.Group();
    for (let r = 0; r < 3; r++) for (let i = 0; i < 15 - (r === 2 ? 1 : 0); i++) {
      const b = add(g, bagG, mat([0xd2b683, 0xc4a570, 0xdcc391][(i + r) % 3]), -3.64 + i * 0.52 + (r % 2) * 0.26, 0.15 + r * 0.27, -0.45);
      b.rotation.y = (rnd() - 0.5) * 0.2; b.rotation.z = (rnd() - 0.5) * 0.08;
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
    box(g, 1.9, 0.25, 0.12, 0x333333, 0, 0.5, 0.02); sirenGlow(g, 2.45, -2.3);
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

const roadGeo = new THREE.PlaneGeometry(8.1, 10, 1, 8); roadGeo.rotateX(-Math.PI / 2); roadGeo.translate(0, 0, -5);
// both sides of the road as one shape: a strip from x0 to x1 (height y), u from the road outward, v along it; with a wall down to the road for curbs
function sideGeo(x0, x1, y, us, vs, wall) {
  const pos = [], uv = [], nor = [], idx = [], N = 8;
  const strip = (a, b, n) => { for (const s of [-1, 1]) { const v0 = pos.length / 3; for (let i = 0; i <= N; i++) { const z = (-10 * i) / N; pos.push(a[0] * s, a[1], z, b[0] * s, b[1], z); uv.push(0, (i / N) * vs, us, (i / N) * vs); nor.push(n[0] * s, n[1], 0, n[0] * s, n[1], 0); if (i < N) { const k = v0 + i * 2; if (s > 0) idx.push(k, k + 1, k + 3, k, k + 3, k + 2); else idx.push(k, k + 3, k + 1, k, k + 2, k + 3); } } } };
  strip([x0, y], [x1, y], [0, 1]);
  if (wall) { strip([x0, 0], [x0, y], [-1, 0.2]); strip([x1, y], [x1, -0.3], [1, 0]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
const curbGeo = sideGeo(4.03, 4.38, 0.18, 1, 1, true), vergeGeo = sideGeo(4.36, 7.2, -0.012, 1, 1), walkGeo = sideGeo(4.36, 9.6, 0.14, 0.33, 0.625, true), quayGeo = sideGeo(4.36, 5.9, 0.16, 0.1, 0.625, true);
function dressRoad(g, th, plants) {   // a piece of road takes the clothes of its area
  const u = g.userData;
  u.curb.material = M_CURB[plants === null ? 0 : th.curb || 0];
  const v = th.verge || 'gravel';
  u.side.geometry = v === 'walk' ? walkGeo : v === 'quay' ? quayGeo : vergeGeo; u.side.material = v === 'gravel' ? M_VERGE : M_PAVE; u.side.receiveShadow = true;
  u.tufts.visible = !!(plants && th.tufts); if (u.tufts.visible) u.tufts.geometry = tuftsG(th.tufts, Math.floor(rnd() * 4));
}
const cachedTorus = new THREE.TorusGeometry(0.24, 0.018, 3, 10);
const PROP = {
  road() {   // 10 m of road (scaled shorter before a corner), from its origin toward -z
    const g = new THREE.Group();
    add(g, roadGeo, roadMat, 0, 0, 0);
    g.userData = { flat: true, curb: add(g, curbGeo, M_CURB[0]), side: add(g, vergeGeo, M_VERGE), tufts: add(g, tuftsG('grass', 0), M_TUFT) };
    return g;
  },
  corner() {   // the corner square + the wall straight ahead + the arrow sign; built for a right turn, mirrored for left
    const g = new THREE.Group();
    const sq = add(g, new THREE.PlaneGeometry(8.1, 8.1), asphMat, 0, 0.001, 0);
    sq.rotation.x = -Math.PI / 2;
    box(g, 8.8, 0.18, 0.35, 0xd6d0c2, 0, 0.09, -4.22);
    box(g, 0.35, 0.18, 8.1, 0xd6d0c2, -4.2, 0.09, 0);
    for (let i = 0; i < 4; i++) box(g, 2.98, 2.6, 1.0, tint('conc', 0xc4c0b2), -4.5 + i * 3, 1.3, -5.1);
    for (let i = 0; i < 11; i++) add(g, rboxG(1.08, 0.34, 0.85, 0.15), mat([0xd2b683, 0xc4a570][i % 2]), -5 + i, 2.75, -5.1);
    const sign = add(g, new THREE.PlaneGeometry(3.4, 1.5), new THREE.MeshBasicMaterial({ map: arrowTex[1] }), 0, 1.5, -4.58);
    g.userData.sign = sign;
    const tower = PROP.tower(); tower.position.set(5.5, 0, -6.5); g.add(tower);
    return g;
  },
  fence() {
    const g = new THREE.Group();
    g.userData.flat = true;
    for (const z of [0, -3, -6, -9]) { box(g, 0.09, 2.2, 0.09, 0x8b9094, 0, 1.1, z); box(g, 0.07, 0.42, 0.07, 0x8b9094, 0.12, 2.32, z).rotation.z = -0.6; }
    for (const y of [0.25, 0.9, 1.5, 2.1]) box(g, 0.03, 0.03, 12, 0xb4b9bc, 0, y, -6);
    for (let i = 0; i < 3; i++) box(g, 0.022, 0.022, 12, 0xb4b9bc, 0.08 + i * 0.09, 2.24 + i * 0.1, -6);
    const tg = cachedTorus;
    for (let i = 0; i < 20; i++) { const t = add(g, tg, mat(0xa9aeb2), 0.12, 2.52, -i * 0.6); t.rotation.y = Math.PI / 2 + (i % 2 ? 0.35 : -0.35); }
    return g;
  },
  tower() {
    const g = new THREE.Group();
    for (const x of [-1, 1]) for (const z of [-1, 1]) box(g, 0.2, 5, 0.2, 0x6b4a2b, x * 1.1, 2.5, -1.2 + z * 1.1);
    for (const y of [1.4, 3.2]) for (const s of [-1, 1]) { const b = box(g, 2.6, 0.1, 0.1, 0x7d5a38, 0, y, -1.2 + s * 1.1); b.rotation.z = 0.6 * s; const c = box(g, 0.1, 0.1, 2.6, 0x7d5a38, s * 1.1, y, -1.2); c.rotation.x = 0.6 * s; }
    box(g, 3.1, 0.16, 3.1, 0x8a6a45, 0, 4.85, -1.2);
    for (const [w, d, x, z] of [[2.9, 0.12, 0, 0.25], [2.9, 0.12, 0, -2.65], [0.12, 2.9, 1.42, -1.2], [0.12, 2.9, -1.42, -1.2]]) { box(g, w, 1.0, d, 0x8a9560, x, 5.4, z); box(g, w * 0.98, 0.7, d * 0.4, 0x2a332c, x * 0.96, 6.2, z); }
    for (const x of [-1.4, 1.4]) for (const z of [0.2, -2.6]) box(g, 0.14, 1.8, 0.14, 0x6b4a2b, x, 5.9, z);
    add(g, new THREE.ConeGeometry(2.6, 1.1, 4), mat(0x6f7a48), 0, 7.3, -1.2).rotation.y = Math.PI / 4;
    for (let i = 0; i < 4; i++) add(g, rboxG(0.72, 0.28, 0.4, 0.12), mat(i % 2 ? 0xd2b683 : 0xc4a570), -1.05 + i * 0.7, 6.0, 0.3);
    return g;
  },
  barracks() {
    const g = new THREE.Group();
    box(g, 5, 2.8, 9, tint('plaster', 0xf0e4c2), 0, 1.4, -4.5);
    box(g, 5.14, 0.45, 9.14, 0x9a8f78, 0, 0.22, -4.5);
    add(g, prism(3.2, 9.9, 0.5), M_TILES, 0, 2.75 + 1.6 * 0.5, -4.5);
    for (const z of [-1.8, -4.5, -7.2]) for (const s of [-1, 1]) win(g, 1.2, 0.95, s * 2.5, 1.7, z, 's', s);
    for (const s of [-1, 1]) win(g, 0.8, 0.9, s * 1.6, 1.7, 0.02, 'z');
    door(g, 1.0, 2.0, 0, 1.05, 0.02, 0x3f6b4a); box(g, 1.8, 0.16, 0.8, 0xb8b0a0, 0, 0.08, 0.45); box(g, 1.7, 0.1, 0.9, 0x8f4a30, 0, 2.4, 0.45);
    return g;
  },
  tent() {
    const g = new THREE.Group();
    add(g, prism(2.1, 4.8, 0.85), lam(TX.camo), 0, 1.05 * 0.85, -2.3);
    add(g, prism(0.9, 0.1, 1.1), mat(0x2c321c), 0, 0.5, 0.09);
    for (const s of [-1, 1]) for (const z of [0.1, -4.7]) { box(g, 0.03, 1.9, 0.03, 0xd8d0b0, s * 1.9, 0.7, z).rotation.z = s * 0.95; add(g, cylG(0.05, 0.02, 0.3, 6), mat(0x6b4a2b), s * 2.6, 0.1, z); }
    return g;
  },
  tank() {
    const g = new THREE.Group();
    for (const x of [-1, 1]) for (const z of [-0.6, -2.4]) box(g, 0.2, 2.2, 0.2, 0x6b6b6b, x * 1.0, 1.1, z);
    add(g, cylG(1.4, 1.4, 2.2, 20), mat(0xe4e8e4), 0, 3.2, -1.5); add(g, cylG(0.2, 1.46, 0.45, 20), mat(0xb9c0bc), 0, 4.5, -1.5); for (const y of [2.5, 3.9]) add(g, cylG(1.43, 1.43, 0.1, 20), mat(0x9aa39e), 0, y, -1.5); box(g, 0.1, 3.4, 0.1, 0x8a8f8c, 1.45, 2.2, -1.0);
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
    add(g, rboxG(1.8, 0.75, 3.8, 0.16), mat(0x7a8a4a), 0, 0.92, -1.9);
    add(g, rboxG(1.7, 0.95, 2.0, 0.14), mat(0x8c9a5c), 0, 1.7, -2.6); box(g, 1.5, 0.5, 0.06, 0x35506a, 0, 1.8, -1.58); for (const s of [-1, 1]) box(g, 0.06, 0.45, 1.5, 0x35506a, s * 0.84, 1.8, -2.6);
    wheels(g, 0.42, 0.3, 0.86, [-0.75, -3.05]);
    for (const s of [-1, 1]) { add(g, ballG(0.13), mat(0xfff2c0), s * 0.62, 1.02, 0.0, 1).scale.z = 0.5; box(g, 0.5, 0.1, 0.9, 0x62703a, s * 0.78, 1.0, -0.75); }
    box(g, 1.2, 0.3, 0.05, 0x2e3522, 0, 0.95, 0.01); box(g, 1.85, 0.16, 0.2, 0x3a3f2c, 0, 0.6, 0.05);
    return g;
  },
  palm() {
    const g = new THREE.Group();
    const lean = 0.05 + rnd() * 0.08, H = 6 + rnd() * 2.2, n = 8;
    let x = 0, y = 0;
    for (let i = 0; i < n; i++) { const a = lean * i * 0.32, l = H / n, s = add(g, cylG(0.17, 0.235, l * 1.12, 9), mat(i % 2 ? 0xa9845a : 0x977248), x, y + l / 2, 0); s.rotation.z = -a; const k = 1.12 - i * 0.05; s.scale.set(k, 1, k); x += Math.sin(a) * l; y += Math.cos(a) * l; }
    add(g, ballG(0.32), mat(0x7a6a34), x, y, 0);
    for (let i = 0; i < 4; i++) add(g, ballG(0.13), mat(0xb0602a), x + Math.cos(i * 1.6) * 0.3, y - 0.28, Math.sin(i * 1.6) * 0.3);
    for (let i = 0; i < 11; i++) { const l = add(g, frondG(), mat([0x5fa03c, 0x6fb145, 0x4f8f36][i % 3]), x, y + 0.1, 0); l.rotation.y = (i / 11) * Math.PI * 2 + rnd() * 0.2; l.scale.setScalar(0.92 + rnd() * 0.25); l.scale.y *= i % 2 ? 1.0 : 0.55; }
    return g;
  },
  rock() {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) { const r = add(g, new THREE.DodecahedronGeometry(0.5 + rnd() * 0.9, 0), mat([0xc09a70, 0xad8a64, 0xcfab80][i]), (rnd() - 0.5) * 2, 0.2, -rnd() * 2); r.scale.y = 0.6; r.rotation.set(rnd(), rnd(), rnd()); }
    return g;
  },
  tankV() {
    const g = new THREE.Group();
    add(g, rboxG(2.9, 0.95, 6, 0.25), mat(0x9a9460), 0, 1.0, -3);
    for (const s of [-1, 1]) { add(g, rboxG(0.62, 0.86, 6.3, 0.4), mat(0x36352c), s * 1.55, 0.5, -3); for (let i = 0; i < 6; i++) add(g, cylG(0.3, 0.3, 0.66, 14), mat(0x7d784e), s * 1.56, 0.42, -0.6 - i * 0.95).rotation.z = Math.PI / 2; box(g, 0.7, 0.07, 6.1, 0x8a8455, s * 1.52, 1.12, -3); }
    add(g, rboxG(2.1, 0.8, 2.9, 0.3), mat(0xa8a26c), 0, 1.85, -3.4); add(g, cylG(0.36, 0.4, 0.24, 14), mat(0x8a8455), 0.4, 2.35, -3.8); add(g, cylG(0.17, 0.17, 0.5, 12), mat(0x7d784e), 0, 1.9, 0.6).rotation.x = Math.PI / 2;
    add(g, new THREE.CylinderGeometry(0.1, 0.12, 3.2, 8), mat(0x55553a), 0, 1.9, -0.6).rotation.x = Math.PI / 2;
    return g;
  },
  lamp() {
    const g = new THREE.Group();
    box(g, 0.12, 5, 0.12, 0x4a4a4a, 0, 2.5, 0);
    box(g, 1.3, 0.1, 0.12, 0x4a4a4a, 0, 5, 0);
    add(g, new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff0b0 }), 0, 4.85, 0);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.glow, color: 0xffd98a, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 }));
    glow.scale.set(3, 3, 1); glow.position.set(0, 4.85, 0); g.add(glow);
    const pool = add(g, new THREE.PlaneGeometry(8.5, 8.5, 1, 3), M_POOL, 1.8, 0.05, 0); pool.rotation.x = -Math.PI / 2; pool.renderOrder = 2;   // its light on the road
    return g;
  },
  tee() {   // a junction: the square, the wall ahead, chevrons both ways (no curb on either side)
    const g = new THREE.Group();
    add(g, new THREE.PlaneGeometry(8.1, 8.1), asphMat, 0, 0.001, 0).rotation.x = -Math.PI / 2;
    box(g, 8.8, 0.18, 0.35, 0xd6d0c2, 0, 0.09, -4.22);
    for (let i = 0; i < 4; i++) box(g, 2.98, 2.6, 1.0, tint('conc', 0xc4c0b2), -4.5 + i * 3, 1.3, -5.1);
    for (let i = 0; i < 11; i++) add(g, rboxG(1.08, 0.34, 0.85, 0.15), mat([0xd2b683, 0xc4a570][i % 2]), -5 + i, 2.75, -5.1);
    add(g, new THREE.PlaneGeometry(4.6, 1.6), new THREE.MeshBasicMaterial({ map: teeTex }), 0, 1.5, -4.58);
    return g;
  },
  gate() {   // a base gate over the road: the base's name, the guard post (ש.ג) and its raised boom
    const g = new THREE.Group();
    for (const s of [-1, 1]) { box(g, 0.8, 6.0, 0.8, tint('conc', 0xd8d0b4), s * 5.3, 3.0, 0); box(g, 1.1, 0.5, 1.1, 0xb4ac92, s * 5.3, 0.25, 0); add(g, new THREE.PlaneGeometry(1.5, 1.05), new THREE.MeshLambertMaterial({ map: TX.flag, side: THREE.DoubleSide }), s * 5.3 + 0.75, 8.6, 0); add(g, cylG(0.05, 0.05, 2.4, 6), mat(0xe8e8e8), s * 5.3, 8.0, 0); }
    add(g, rboxG(11.8, 1.55, 0.6, 0.16), mat(0x5d6a3c), 0, 6.3, 0);
    g.userData.sign = add(g, new THREE.PlaneGeometry(9.8, 1.1), new THREE.MeshBasicMaterial({ map: THEMES[0].gateTex }), 0, 6.3, 0.27);
    box(g, 2.2, 2.5, 2.2, tint('plaster', 0xfff2d4), 7.4, 1.25, -0.5);
    box(g, 2.7, 0.2, 2.7, 0xb5512f, 7.4, 2.6, -0.5);
    win(g, 1.5, 0.8, 7.4, 1.5, 0.62, 'z');
    add(g, new THREE.PlaneGeometry(1.4, 0.44), new THREE.MeshBasicMaterial({ map: TX.sg }), 7.4, 2.22, 0.63);
    box(g, 0.25, 1.1, 0.25, 0xf0f0f0, 5.0, 0.55, 0.9);
    add(g, boxG(4.2, 0.16, 0.12), new THREE.MeshLambertMaterial({ map: TX.stripe }), 5.0, 2.7, 0.9).rotation.z = Math.PI / 2 - 0.15;
    return g;
  },
  // Tzrifin: eucalyptus, old stone buildings, the parade ground
  eucalyptus() {
    const g = new THREE.Group();
    const h = 6.5 + rnd() * 3, lean = (rnd() - 0.5) * 0.16;
    add(g, cylG(0.2, 0.42, h, 10), mat(0xddd2bd), 0, h / 2, 0).rotation.z = lean;
    for (let i = 0; i < 4; i++) add(g, cylG(0.3, 0.36, 0.4, 9), mat(0xb7a78c), -lean * (i * 1.6 - h * 0.38), 0.5 + i * 1.6, 0).scale.set(1 - i * 0.1, 1, 1 - i * 0.1);
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + rnd(), b = add(g, cylG(0.07, 0.13, 2.6, 7), mat(0xd2c6b0), Math.cos(a) * 0.8, h + 0.1, Math.sin(a) * 0.8); b.rotation.set(Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7); }
    for (let i = 0; i < 8; i++) { const a = i * 0.785 + rnd() * 0.5, r = i < 5 ? 1.7 : 0.6, b = add(g, leafG(i % 4), mat([0x86a860, 0x769a56, 0x98b872][i % 3]), Math.cos(a) * r, h + (i < 5 ? rnd() * 1.2 : 1.6 + rnd()), Math.sin(a) * r); b.scale.set(1.3 + rnd() * 0.5, 0.85 + rnd() * 0.35, 1.3 + rnd() * 0.5); b.rotation.y = rnd() * 6; }
    return g;
  },
  stoneBld() {
    const g = new THREE.Group();
    box(g, 9, 6, 8, tint('plaster', 0xecd9a8), 0, 3, -4);
    box(g, 9.2, 0.6, 8.2, 0xb5a078, 0, 0.3, -4);
    box(g, 9.5, 0.45, 8.5, 0xe6d6ae, 0, 6.15, -4); box(g, 9.2, 0.3, 8.2, 0xd8c698, 0, 6.5, -4);
    box(g, 9.2, 0.25, 8.2, 0xe0cfa4, 0, 3.05, -4);
    for (const y of [1.6, 4.5]) for (let i = -3; i <= 3; i += 1.5) { if (i || y > 3) win(g, 0.75, 1.3, i, y, 0.02, 'z', 0, 0xf6ecd2); for (const s of [-1, 1]) win(g, 0.75, 1.3, s * 4.5, y, -4 + i, 's', s, 0xf6ecd2); }
    door(g, 1.3, 2.3, 0, 1.2, 0.03, 0x4a7a86); box(g, 2.2, 0.18, 1.0, 0xc8baa0, 0, 0.09, 0.5);
    for (const x of [-2.6, 2.6]) add(g, cylG(0.5, 0.5, 0.9, 14), mat(0xf0f2f0), x, 7.1, -5).rotation.z = Math.PI / 2;
    return g;
  },
  parade() {
    const g = new THREE.Group();
    add(g, new THREE.PlaneGeometry(12, 14), mat(0xd5d0c2), 0, 0.03, -7).rotation.x = -Math.PI / 2;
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
    add(g, rboxG(1.3, 0.6, 1.3, 0.1), mat(0xc9c5ba), 0, 0.3, 0); box(g, 1.05, 0.08, 1.05, 0x6b4a30, 0, 0.6, 0);
    add(g, cylG(0.09, 0.15, 2.4, 9), mat(0x86623c), 0, 1.7, 0);
    for (let i = 0; i < 5; i++) { const a = i * 1.57, r = i < 4 ? 0.5 : 0, b = add(g, leafG(i), mat([0x68aa42, 0x5a9a3a, 0x79ba4c][i % 3]), Math.cos(a) * r, i < 4 ? 3.1 + rnd() * 0.3 : 3.85, Math.sin(a) * r); b.scale.setScalar(0.85 + rnd() * 0.25); b.rotation.y = rnd() * 6; }
    return g;
  },
  bus() {
    const g = new THREE.Group();
    add(g, rboxG(2.5, 2.75, 11, 0.28), mat(0xf6f6f2), 0, 1.78, -5.5);
    box(g, 2.53, 0.95, 10.0, 0x35506a, 0, 2.35, -5.6); for (let i = 0; i < 8; i++) box(g, 2.55, 0.95, 0.1, 0xe8e8e4, 0, 2.35, -0.9 - i * 1.32);
    box(g, 2.1, 1.3, 0.06, 0x35506a, 0, 2.2, 0.01); box(g, 1.5, 0.28, 0.08, 0xffa62a, 0, 2.98, 0.0); box(g, 2.54, 0.42, 10.7, 0x3aa04a, 0, 1.0, -5.5);
    for (const s of [-1, 1]) add(g, ballG(0.14), mat(0xfff2c0), s * 0.9, 0.95, 0.0).scale.z = 0.4;
    wheels(g, 0.5, 0.3, 1.12, [-2, -9]);
    return g;
  },
  car() {
    const g = new THREE.Group();
    const c = pick([0xd8dadc, 0x44484e, 0xd04038, 0x3f77bd, 0xf4f4f2, 0xf0bf3a, 0x4fa39a]);
    add(g, rboxG(1.8, 0.62, 4.25, 0.2), mat(c), 0, 0.68, -2.12);
    add(g, rboxG(1.56, 0.74, 2.5, 0.26), mat(c), 0, 1.27, -2.4);
    box(g, 1.3, 0.42, 0.1, 0x2e4459, 0, 1.27, -1.16).rotation.x = -0.18; box(g, 1.3, 0.4, 0.1, 0x2e4459, 0, 1.27, -3.64).rotation.x = 0.18;
    for (const s of [-1, 1]) for (const z of [-1.85, -2.9]) box(g, 0.08, 0.38, 0.86, 0x2e4459, s * 0.765, 1.28, z);
    wheels(g, 0.34, 0.24, 0.82, [-0.85, -3.4]);
    for (const s of [-1, 1]) { box(g, 0.36, 0.15, 0.08, 0xd02a22, s * 0.6, 0.78, 0.0); box(g, 0.36, 0.15, 0.08, 0xfff2c8, s * 0.6, 0.74, -4.24); }
    box(g, 0.62, 0.15, 0.06, 0xffd23a, 0, 0.62, 0.02); box(g, 1.75, 0.14, 0.14, 0x3a3d42, 0, 0.42, 0.0);
    return g;
  },
  // navy base: warships out at sea, buoys, a lighthouse, harbour cranes
  warship() {
    const g = new THREE.Group();
    box(g, 6, 3.2, 40, 0x9aa6b1, 0, 1.0, -20); for (let i = 0; i < 9; i++) add(g, cylG(0.22, 0.22, 0.05, 10), mat(0x2b3a4d), 3.02, 1.7, -4 - i * 3.6).rotation.z = Math.PI / 2;
    box(g, 6.1, 0.4, 40, 0x9e2b25, 0, -0.4, -20);
    const bow = add(g, new THREE.CylinderGeometry(3, 3, 3.2, 3, 1), mat(0x9aa6b1), 0, 1.0, -40.8); bow.rotation.y = Math.PI / 6; bow.scale.z = 1.6;
    box(g, 4.2, 4.5, 9, 0xb9c3cb, 0, 4.8, -16); add(g, ballG(0.9), mat(0xf0f2f2), 0, 8.0, -14); add(g, cylG(0.7, 0.9, 2.2, 14), mat(0x8c97a1), 0, 4.0, -9);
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
    box(g, 13, 4.5, 18, tint('corr', 0xaebb9e), 0, 2.25, -9);
    const roof = add(g, new THREE.CylinderGeometry(6.6, 6.6, 18, 24, 1, false, 0, Math.PI), mat(0xb4c0a6), 0, 4.5, -9);
    roof.rotation.z = Math.PI / 2; roof.rotation.y = Math.PI / 2; roof.scale.set(0.45, 1, 1);
    box(g, 9, 4.2, 0.2, 0x55656f, 0, 2.1, 0.05);
    for (let i = -4; i <= 4; i += 1) box(g, 0.08, 4.2, 0.22, 0x7b8b95, i, 2.1, 0.08);
    for (let i = 0; i < 12; i++) box(g, 0.75, 0.3, 0.24, i % 2 ? 0x22252a : 0xffcc2a, -4.12 + i * 0.75, 4.35, 0.08);
    return g;
  },
  jet() {
    const g = new THREE.Group();
    const c = 0xaab4bc;
    add(g, cylG(0.58, 0.62, 9, 14), mat(c), 0, 1.6, -4.5).rotation.x = Math.PI / 2; add(g, cylG(0.5, 0.42, 0.5, 14), mat(0x3a3d42), 0, 1.6, 0.2).rotation.x = Math.PI / 2;
    add(g, new THREE.ConeGeometry(0.58, 2.4, 14), mat(0x7d8790), 0, 1.6, -10.2).rotation.x = -Math.PI / 2;
    add(g, ballG(0.5), mat(0x35506a), 0, 2.1, -7.2).scale.set(0.8, 0.8, 2.2);
    box(g, 6.4, 0.12, 3, c, 0, 1.4, -4.2);
    box(g, 3.2, 0.1, 1.4, c, 0, 1.5, -0.6);
    box(g, 0.12, 2, 1.8, c, 0, 2.8, -0.8);
    add(g, new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: TX.iaf, transparent: true }), 2.1, 1.47, -4.2).rotation.x = -Math.PI / 2;
    for (const [x, z] of [[0, -7.5], [-1, -3.5], [1, -3.5]]) box(g, 0.2, 1.1, 0.2, 0x333333, x, 0.55, z);
    return g;
  },
  ctower() {
    const g = new THREE.Group();
    box(g, 2.4, 11, 2.4, tint('plaster', 0xfffaf0), 0, 5.5, -1.2); box(g, 2.44, 0.8, 2.44, 0xd8483a, 0, 9.8, -1.2);
    add(g, cylG(2.6, 2.0, 2.2, 8), M_WIN, 0, 12.1, -1.2); add(g, cylG(2.1, 1.3, 0.5, 8), mat(0xe8e4d8), 0, 10.9, -1.2);
    box(g, 4.6, 0.4, 4.6, 0xd8d4c8, 0, 13.4, -1.2);
    box(g, 0.15, 2.4, 0.15, 0x555555, 0, 14.8, -1.2);
    return g;
  },
  // Shalishoot base: office caravans, lawns, picnic tables, the canteen (שק"ם)
  office() {
    const g = new THREE.Group();
    box(g, 3, 2.7, 8, tint('corr', 0xfffaf0), 0, 1.6, -4); box(g, 3.03, 0.35, 8.03, 0x4f9a78, 0, 0.72, -4);
    box(g, 3.3, 0.18, 8.3, 0xc9d0d2, 0, 3.02, -4);
    for (const z of [-1.5, -4, -6.5]) for (const s of [-1, 1]) { win(g, 1.1, 0.85, s * 1.5, 1.85, z, 's', s); add(g, rboxG(0.32, 0.45, 0.62, 0.05), mat(0xe8eaea), s * 1.68, 2.55, z - 1.0); }
    door(g, 0.95, 2.0, 0, 1.3, 0.02, 0x3f78a8); box(g, 1.6, 0.28, 0.9, 0xc4beb0, 0, 0.14, 0.5);
    for (const z of [-0.8, -7.2]) box(g, 3, 0.25, 0.3, 0x707070, 0, 0.12, z);
    return g;
  },
  picnic() {
    const g = new THREE.Group();
    box(g, 2.0, 0.08, 0.9, 0x8a6a42, 0, 0.78, 0);
    for (const s of [-1, 1]) { box(g, 2.0, 0.06, 0.3, 0x8a6a42, 0, 0.45, s * 0.75); box(g, 0.08, 0.78, 0.08, 0x5a4030, s * 0.85, 0.39, 0); }
    add(g, new THREE.CylinderGeometry(0.03, 0.03, 2.4, 5), mat(0x777777), 0, 1.2, 0);
    for (let i = 0; i < 8; i++) add(g, new THREE.ConeGeometry(1.6, 0.6, 1, 1, false, (i * Math.PI) / 4, Math.PI / 4), mat(i % 2 ? 0xffffff : 0xe8543a), 0, 2.5, 0);
    return g;
  },
  kiosk() {
    const g = new THREE.Group();
    box(g, 3, 2.6, 3, tint('plaster', 0xfff0d0), 0, 1.3, -1.5); box(g, 3.3, 0.16, 3.3, 0xb5512f, 0, 2.66, -1.5);
    for (let i = 0; i < 8; i++) box(g, 0.45, 0.07, 1.2, i % 2 ? 0xffffff : 0xe03a30, -1.575 + i * 0.45, 2.35, 0.5).rotation.x = 0.28;
    add(g, new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: TX.shekem }), 0, 2.9, 0.02);
    box(g, 2.0, 0.9, 0.05, 0x26313c, 0, 1.6, 0.02);
    return g;
  },
};
const SQUARE = { warship: 1, crane: 1, hangar: 1, jet: 1, ctower: 1, sign: 1, barracks: 1, container: 1, stoneBld: 1, office: 1, glassTower: 1, matcal: 1, parade: 1, bus: 1, car: 1, kiosk: 1 };   // stand square to the road
// what grows beside the road in each part of the run: [kind, weight, min x, max x]
const THEMES = [

  { name: '📍 בסיס צריפין', gate: 'ברוכים הבאים לבסיס צריפין', gbg: '#3d4a2a', sky: 0xa6d3ec, fog: 0xd6e7e3, ground: 0xb2c46c, hill: 0x6f9466, hs: 0xffffff, hg: 0x8a8a55, hi: 1.9, sc: 0xfff3dd, si: 2.4, fence: true,
    gt: 'grass', curb: 1, tufts: 'flowers', top: 0x3f93dd, sun: [0xffe9b8, 0.17, 0.25, 0.036], cl: 1, hh: 1,
    props: [['eucalyptus', 6, 7, 14], ['stoneBld', 2, 11, 14], ['barracks', 2, 9, 13], ['parade', 1, 13, 15], ['tent', 2, 8, 12], ['tower', 1, 7.5, 9], ['flag', 1, 7, 9], ['sign', 2, 6.2, 6.6], ['jeep', 1, 7, 10]] },
  { name: '📍 הקריה, תל אביב', gate: 'הקריה - המטה הכללי', gbg: '#26303c', sky: 0x9fc0de, fog: 0xc5d3df, ground: 0xc4c1b8, hill: 0x7d93ad, hs: 0xf4f8ff, hg: 0x6f7378, hi: 1.8, sc: 0xfff0e0, si: 2.3, fence: false,
    gt: 'pave', curb: 2, verge: 'walk', top: 0x4a86cc, sun: [0xffe2ae, -0.1, 0.23, 0.038], cl: 0.85, city: 1,
    props: [['glassTower', 6, 12, 20], ['matcal', 1, 14, 16], ['cityTree', 4, 6.2, 7], ['bus', 1, 6.8, 7.2], ['car', 3, 6.4, 7.0], ['sign', 1, 6.2, 6.6]] },
  { name: '📍 בסיס שלישות', gate: 'ברוכים הבאים לבסיס שלישות', gbg: '#24502e', sky: 0x86ccf2, fog: 0xd3ebf3, ground: 0x98c95c, hill: 0x5f9a62, hs: 0xffffff, hg: 0x7a9a50, hi: 1.9, sc: 0xfff6e0, si: 2.4, fence: true,
    gt: 'grass', curb: 1, tufts: 'flowers', top: 0x2f8ae0, sun: [0xfff0c0, 0.18, 0.27, 0.036], cl: 1, hh: 0.9,
    props: [['office', 4, 9, 13], ['picnic', 2, 7, 9], ['flag', 2, 7, 9], ['car', 2, 7, 9], ['kiosk', 1, 8, 10], ['tank', 1, 8, 12], ['sign', 2, 6.2, 6.6], ['cityTree', 2, 7, 10]] },
  { name: '📍 כביש המדבר', sky: 0xf3b781, fog: 0xffc795, ground: 0xeeb877, hill: 0xb0625a, hs: 0xffe2c4, hg: 0xa0703f, hi: 1.7, sc: 0xffc896, si: 2.5, fence: false,
    gt: 'sand', tufts: 'dry', top: 0x7a5fa8, sun: [0xffc46a, 0.13, 0.11, 0.085], cl: 0.55, cc: 0xffc9a8, glow: 1.7, hh: 1.9,
    props: [['palm', 4, 6.5, 14], ['rock', 4, 6.5, 16], ['sign', 1, 6.2, 6.6], ['tankV', 1, 9, 14], ['jeep', 1, 7, 10]] },
  { name: '📍 סיור לילה', sky: 0x0d1830, fog: 0x263a72, ground: 0x7f9a78, hill: 0x141c3c, hs: 0x8ea6ff, hg: 0x34344e, hi: 1.5, sc: 0xb4c6ff, si: 1.5, fence: true, lamps: true,
    gt: 'grass', tufts: 'grass', top: 0x070c26, sun: [0xdce6ff, 0.14, 0.215, 0.036], cl: 0.35, cc: 0x5a6ea8, glow: 0.5, stars: 1, hh: 1.1,
    props: [['barracks', 3, 9, 13], ['tower', 2, 7.5, 9], ['container', 3, 8, 13], ['tent', 2, 8, 12], ['jeep', 1, 7, 10]] },
  { name: '📍 בסיס חיל הים', gate: 'ברוכים הבאים לבסיס חיל הים', gbg: '#1d3550', sky: 0x8cc8f0, fog: 0xbcdcf0, ground: 0x3a9bc8, hill: 0x4f86a4, hs: 0xf2f8ff, hg: 0x3a6a8a, hi: 1.9, sc: 0xfff2e0, si: 2.4, fence: false,
    gt: 'sea', verge: 'quay', curb: 2, top: 0x2380d8, sun: [0xfff2c8, -0.17, 0.25, 0.036], cl: 1, hh: 0.45,
    props: [['warship', 3, 22, 40], ['buoy', 4, 7, 14], ['lighthouse', 1, 16, 24], ['crane', 2, 10, 15]] },
  { name: '📍 בסיס חיל האוויר', gate: 'ברוכים הבאים לבסיס חיל האוויר', gbg: '#20344a', sky: 0x9cd0f5, fog: 0xd0e6f5, ground: 0xa9c06a, hill: 0x6f9a78, hs: 0xffffff, hg: 0x8a8a60, hi: 1.9, sc: 0xfff3dd, si: 2.4, fence: true,
    gt: 'grass', tufts: 'grass', curb: 0, top: 0x2c86e6, sun: [0xfff0c4, 0.17, 0.27, 0.036], cl: 1.0, hh: 1.2,
    props: [['hangar', 3, 13, 18], ['jet', 3, 8, 12], ['ctower', 1, 12, 16], ['flag', 1, 7, 9], ['sign', 1, 6.2, 6.6]] },
];
for (const th of THEMES) if (th.gate) th.gateTex = textTex(th.gate, 640, 72, th.gbg, '#ffffff', '900 40px Arial', '#f2d24a');
const ZONE_LEN = 900;
let ZORD = [Math.floor(rnd() * THEMES.length)], ZBAG = [];   // the areas of this run, in order (900 m each)
function newZones(first) {
  ZORD = [first === undefined ? Math.floor(rnd() * THEMES.length) : first];
  ZBAG = [...THEMES.keys()].filter((z) => z !== ZORD[0]);
  if (DAILY) zoneOf(80 * ZONE_LEN);   // all the areas of the day at once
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

// ---------- everything as a 3D model (Tom, 29 Dec): the shapes above are only for the moment before a model has arrived ----------
const PAINTS = [0xd8dadc, 0x5a6068, 0xd04038, 0x3f77bd, 0xf4f4f2, 0xf0bf3a, 0x4fa39a];
function thingMesh(name, paint) {
  const M = MODELS[name];
  const one = (m) => { if (m !== 'paint') return m; if (!M.paints.has(paint)) M.paints.set(paint, new THREE.MeshLambertMaterial({ map: M.mat.map, color: paint, side: M.mat.side })); return M.paints.get(paint); };
  return new THREE.Mesh(M.g, !M.mats ? M.mat : M.mats.length > 1 ? M.mats.map(one) : one(M.mats[0]));
}
const any = (a) => a[Math.floor(Math.random() * a.length)];   // looks only: never part of the daily road
const plate = (g, w, h, map, x, y, z) => add(g, new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map }), x, y, z);
const grown = (g, m) => { m.rotation.y = Math.random() * 6.28; m.scale.setScalar(0.86 + Math.random() * 0.3); };
// a hole in the road that is really deep: it is drawn before everything else, then an invisible lid keeps the road from covering it (no stencil buffer: it made runs stall)
const PIT_DARK = new THREE.MeshBasicMaterial({ color: 0x0c0805, depthTest: false, depthWrite: false });   // first the dark, then the walls over it
const PIT_LID = new THREE.MeshBasicMaterial({ colorWrite: false });
const PIT_ORDER = -7;   // while I fall into one I am drawn with it
function deepHole(g, name, w, z0, z1) {
  const lid = new THREE.PlaneGeometry(w * 2, z0 - z1); lid.rotateX(-Math.PI / 2);
  for (const [m, o] of [[PIT_DARK, PIT_ORDER - 2], [PIT_LID, PIT_ORDER + 1]]) { const q = add(g, lid, m, 0, 0.014, (z0 + z1) / 2); q.renderOrder = o; q.userData.flat = true; }
  const k = add(g, MODELS[name].g, MODELS[name].mat); k.renderOrder = PIT_ORDER - 1; k.userData.flat = true;
}
// kind: [models it needs, how it is put together]
const say = (name) => (g) => { g.add(thingMesh(name)); };
const THINGS = {
  bags: ['bags'], wire: ['wire'], boom: ['boom'], net: ['net'], ramp: ['ramp'], bunker: ['bunker'], caravan: ['caravan'], ship: ['ship'], pad: ['pad'], plane: ['plane'], barricade: ['barricade'], canopy: ['canopy'],
  civ: ['civ', (g) => g.add(thingMesh('civ', any(PAINTS)))],
  asb: ['asb', (g) => { g.add(thingMesh('asb')); g.userData.sign = plate(g, 1.9, 0.5, TX.asbSign, 0, 2.75, 0.04); }],
  pit: ['pit pitrim', (g) => { deepHole(g, 'pit', 4.0, -0.1, -3.3); g.add(thingMesh('pitrim')); }],
  hole: ['hole holerim', (g) => { deepHole(g, 'hole', 0.98, -0.08, -2.48); g.add(thingMesh('holerim')); }],
  car: ['civ', (g) => g.add(thingMesh('civ', any(PAINTS)))],
  container: ['cont', (g) => { const M = MODELS.cont; M.tints = M.tints || [0xffffff, 0xffc9a0, 0xe8ffb8].map((c) => new THREE.MeshLambertMaterial({ map: M.mat.map, color: c })); add(g, M.g, any(M.tints)); }],
  fence: ['fence', (g) => { g.userData.flat = true; g.add(thingMesh('fence')); }],
  corner: ['corner tower', (g) => { g.add(thingMesh('corner')); g.userData.sign = plate(g, 3.4, 1.5, arrowTex[1], 0, 1.5, -4.59); const t = thingMesh('tower'); t.position.set(5.5, 0, -6.5); g.add(t); add(g, new THREE.PlaneGeometry(8.1, 8.1), asphMat, 0, 0.001, 0).rotation.x = -Math.PI / 2; }],
  tee: ['tee', (g) => { g.add(thingMesh('tee')); plate(g, 4.6, 1.6, teeTex, 0, 1.5, -4.59); add(g, new THREE.PlaneGeometry(8.1, 8.1), asphMat, 0, 0.001, 0).rotation.x = -Math.PI / 2; }],
  gate: ['gate', (g) => { g.add(thingMesh('gate')); g.userData.sign = plate(g, 9.8, 1.1, THEMES[0].gateTex, 0, 6.3, 0.27); plate(g, 1.3, 0.38, TX.sg, 7.4, 2.2, 0.64); }],
  sign: ['sign', (g) => { g.add(thingMesh('sign')); g.userData.face = add(g, new THREE.PlaneGeometry(2.8, 1.22), new THREE.MeshLambertMaterial({ map: signTex[0] }), 0, 2.1, 0); }],
  lamp: ['lamp', (g) => {
    g.add(thingMesh('lamp'));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.glow, color: 0xffd98a, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 })); glow.scale.set(2.8, 2.8, 1); glow.position.set(0.93, 5.2, 0); g.add(glow);
    const pool = add(g, new THREE.PlaneGeometry(8.5, 8.5, 1, 3), M_POOL, 2.2, 0.05, 0); pool.rotation.x = -Math.PI / 2; pool.renderOrder = 2;
  }],
  kiosk: ['kiosk', (g) => { g.add(thingMesh('kiosk')); plate(g, 2.4, 0.6, TX.shekem, 0, 3.14, 0.115); }],
  glassTower: ['glassTower glassTower2 glassTower3', (g) => g.add(thingMesh(any(['glassTower', 'glassTower2', 'glassTower3'])))],
  palm: ['palm', (g) => { const m = thingMesh('palm'); grown(g, m); g.add(m); }], eucalyptus: ['eucalyptus', (g) => { const m = thingMesh('eucalyptus'); grown(g, m); g.add(m); }],
  cityTree: ['cityTree', (g) => { const m = thingMesh('cityTree'); m.scale.setScalar(0.92 + Math.random() * 0.16); g.add(m); }], rock: ['rock', (g) => { const m = thingMesh('rock'); grown(g, m); g.add(m); }],
};
for (const k of ['tower', 'barracks', 'tent', 'tank', 'flag', 'jeep', 'tankV', 'stoneBld', 'parade', 'matcal', 'bus', 'warship', 'buoy', 'lighthouse', 'crane', 'hangar', 'jet', 'ctower', 'office', 'picnic']) THINGS[k] = [k];
function swapIn(kind) {   // the models of this kind are here: from now on it is built from them, and the ones already made change
  const [need, put] = THINGS[kind], make = put || say(need), build = () => { const g = new THREE.Group(); make(g); return g; };
  if (OB[kind]) OB[kind].build = build; else PROP[kind] = build;
  const redo = (g) => {
    const old = g.userData, n = shade(build());
    g.traverse((m) => { if (m.isMesh) m.geometry.dispose(); }); g.clear();
    for (const c of [...n.children]) g.add(c);
    for (const k of ['sign', 'face']) if (old[k] && n.userData[k]) { const a = old[k], b = n.userData[k]; b.material.map = a.material.map; b.visible = a.visible; b.scale.copy(a.scale); }   // which words, which way
    g.userData = n.userData;
  };
  for (const g of POOL[kind] || []) redo(g);
  for (const o of OBS) if (o.kind === kind) redo(o.g);
  for (const o of PROPS) if (o.kind === kind) redo(o.g);
  while ((POOL[kind] || []).length < 2) { const g = shade(build()); world.add(g); give(kind, g); }   // two ready, so a run never stops to make one
}
const say2 = (kind) => { const [need, put] = THINGS[kind], g = new THREE.Group(); (put || say(need))(g); return g; };
const ready = (g) => (renderer.compileAsync ? renderer.compileAsync(shade(g), camera, scene).catch(() => {}) : Promise.resolve());   // its shaders are made off to the side first: a run never stops for them
const THING_READY = {};
const loadThing = async (kind) => {
  if (THING_READY[kind]) return;
  THING_READY[kind] = 1;
  try { for (const n of THINGS[kind][0].split(' ')) { await loadModel(n, n === 'cont' ? 'jpg' : 'webp'); if (MODELS[n].mat.map) renderer.initTexture(MODELS[n].mat.map); } await ready(say2(kind)); swapIn(kind); } catch (e) { delete THING_READY[kind]; console.warn(kind + ' model', e); }
};
(async () => {   // the road first, then what stands beside it: the area I start in, the next ones, the rest
  const zone = (z) => THEMES[z].props.map((p) => p[0]).concat(THEMES[z].fence ? 'fence' : [], THEMES[z].lamps ? 'lamp' : [], THEMES[z].gate ? 'gate' : []);
  const left = new Set(Object.keys(THINGS));
  const next = () => {
    for (const k of ['bags', 'wire', 'boom', 'net', 'ramp', 'corner', 'tee']) if (left.has(k)) return k;
    const at = Math.floor(Math.max(0, S.dist) / ZONE_LEN);
    for (const k of zone(zoneOf(at * ZONE_LEN))) if (left.has(k)) return k;
    for (const k of ['pit', 'barricade', 'canopy', 'caravan', 'bunker', 'hole', 'asb', 'civ', 'ship', 'pad', 'plane']) if (left.has(k)) return k;
    for (const z of [at + 1, at + 2]) for (const k of zone(zoneOf(z * ZONE_LEN))) if (left.has(k)) return k;
    return [...left][0];
  };
  const run = async () => { while (left.size) { const k = next(); left.delete(k); await loadThing(k); } };
  await Promise.resolve();   // the rest of this file first
  await Promise.all([run(), run(), run()]);
})();

// ---------- coins (one instanced mesh) ----------
const MAXC = 420;
const coinGeo = (() => {
  const g = new THREE.Group(), st = new THREE.Shape();
  add(g, cylG(0.3, 0.3, 0.05, 24), mat(0xf2a81e)).rotation.x = Math.PI / 2;
  add(g, new THREE.TorusGeometry(0.3, 0.042, 8, 24), mat(0xffd75e));
  for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 + Math.PI / 2, r = i % 2 ? 0.085 : 0.2; st[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  add(g, new THREE.ExtrudeGeometry(st, { depth: 0.09, bevelEnabled: false }), mat(0xffe88a), 0, 0, -0.045);
  bake(g);
  const c = g.children[0].geometry, k = c.attributes.color;
  for (let i = 0; i < k.count; i++) { const m = 1 / 0.66; k.setXYZ(i, Math.min(1, k.getX(i) * m), Math.min(1, k.getY(i) * m), Math.min(1, k.getZ(i) * m)); }   // no dark side on gold
  return c;
})();
const coinMesh = new THREE.InstancedMesh(coinGeo, new THREE.MeshPhongMaterial({ vertexColors: true, emissive: 0x7a4a00, emissiveIntensity: 0.9, specular: 0xfff0b0, shininess: 40 }), MAXC);
coinMesh.castShadow = true;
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
  const o = { kind, g, seg, lane, x: LX[lane], d, d0: d, len: def.len, hw: def.hw, y0: def.y0, y1: def.y1, top: top || 0, pd: false, px: false, dead: false };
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
const BUBBLES = new Map();
function bubbleMat(c, edge) {   // clear in the middle, bright at the edge, with a spot of light (its own tiny shader: the big ones made runs stall)
  if (!BUBBLES.has(c)) BUBBLES.set(c, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uC: { value: new THREE.Color(c) }, uE: { value: new THREE.Color(edge) } },
    vertexShader: 'varying vec3 vN, vP; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vP = -p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: `uniform vec3 uC, uE; varying vec3 vN, vP;
      void main() {
        vec3 n = normalize(vN), v = normalize(vP);
        float f = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.4), s = smoothstep(0.975, 0.99, dot(n, normalize(vec3(-0.45, 0.62, 0.64)))) * 0.9;
        gl_FragColor = vec4(mix(uC, uE, f) + s, clamp(0.12 + f * 0.85 + s, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
  }));
  return BUBBLES.get(c);
}
const POW_READY = {};
const powReady = (type) => POW_READY[type] || (POW_READY[type] = loadModel('p_' + type, 'webp').then(async () => {
  const g = new THREE.Group(); g.add(thingMesh('p_' + type)); add(g, ballG(0.64, 28, 18), type === 'x2' ? bubbleMat(0xffc08a, 0xff8a4a) : bubbleMat(0xb9d8ff, 0xc9a8ff));
  await ready(g); POW_READY[type].ok = true;
}));
for (const k of ['magnet', 'shield', 'x2', 'chute']) powReady(k).catch(() => {});
function spawnPow(lane, d, type) {
  type = type || pick(['magnet', 'shield', 'x2']);
  const g = take('pow', () => {
    const gg = new THREE.Group(), in3 = new THREE.Group(); in3.scale.setScalar(1.3); gg.add(in3);
    const ball = add(gg, ballG(0.64, 28, 18), bubbleMat(0xb9d8ff, 0xc9a8ff)); ball.renderOrder = 3;
    gg.userData = { in3, ball };
    return gg;
  });
  const ud = g.userData, name = 'p_' + type;
  ud.ball.material = type === 'x2' ? bubbleMat(0xffc08a, 0xff8a4a) : bubbleMat(0xb9d8ff, 0xc9a8ff);
  ud.in3.clear();
  if (POW_READY[type] && POW_READY[type].ok) ud.in3.add(shade(thingMesh(name))); else { add(ud.in3, boxG(0.6, 0.6, 0.6), new THREE.MeshBasicMaterial({ map: iconTex[type] })); powReady(type).then(() => { ud.in3.clear(); ud.in3.add(shade(thingMesh(name))); }).catch(() => {}); }
  const seg = segAt(d);
  place(g, seg, d, LX[lane]);
  POWS.push({ g, type, d, p: g.position.clone(), got: false });
}

// one row of obstacles, then a gap that grows with the speed; nothing from 30 m before a corner to 20 m after it
const FLAT = { pit: 1, hole: 1, pad: 1, plane: 1 };   // things an MP car drives over or under
function laneClear(L, a, b) {   // nothing in lane L (or across the road) between metres a and b
  for (const o of OBS) { const od = DAILY ? o.d0 : o.d; if ((o.dead && !DAILY) || FLAT[o.kind] || od > b || od + o.len < a) continue; if (o.hw > 3 || o.lane === L) return false; }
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
  for (const o of OBS) if ((!o.dead || DAILY) && BLOCKK[o.kind] && o.lane === l && o.d < b && o.d + o.len > a) return false;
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
let rowN = 0;
function genRow() { const ok = withSeed('r' + rowN, genRow0); if (ok !== false) rowN++; return ok; }
function genRow0() {
  const d = S.genD, seg = segAt(d);
  if (d > seg.end - 30) {
    if (seg === SEGS[SEGS.length - 1]) return false;   // the road past a junction is not there yet
    S.genD = seg.end + 0.01; return;
  }
  if (seg.i > 0) {   // a clear stretch after every corner: 1.6 s at the speed I will have there (at least 35 m)
    const v = DAILY ? speedAtD(seg.start) : speedAt(S.t + Math.max(0, seg.start - S.dist) / Math.max(S.spd, 8));
    const clearTo = seg.start + Math.max(35, v * 1.6);
    if (d < clearTo) { S.genD = S.lastEnd = clearTo; return; }
  }
  const spd = DAILY ? speedAtD(d) : speedAt(S.t + Math.max(0, d - S.dist) / Math.max(S.spd, 8));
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
    r.rotation.y = -h2; r.scale.z = 7; dressRoad(r, THEMES[zoneOf(seg.end)], null);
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
    dressRoad(g, THEMES[zoneOf(S.roadD)], !nearCorner(seg, S.roadD, 20) && !nearCorner(seg, S.roadD + L, 20));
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
  mix(scene.fog.color, th.fog); mix(ground.material.color, th.ground);
  mix(hemi.color, th.hs); mix(hemi.groundColor, th.hg); mix(sun.color, th.sc);
  hemi.intensity += (th.hi - hemi.intensity) * k; sun.intensity += (th.si - sun.intensity) * k;
  if (ground.material.map !== TX[th.gt]) { ground.material.map = TX[th.gt]; ground.material.needsUpdate = true; }
  const u = sky.u, ln = (a, b) => a + (b - a) * k, K = u.uK.value, sp = u.uSunP.value;
  u.uFog.value.copy(scene.fog.color); mix(u.uTop.value, th.top); mix(u.uHill.value, th.hill); mix(u.uSun.value, th.sun[0]); mix(u.uCloud.value, th.cc || 0xffffff);
  sp.set(ln(sp.x, th.sun[1]), ln(sp.y, th.sun[2]), ln(sp.z, th.sun[3]));
  K.set(ln(K.x, th.cl), ln(K.y, th.stars || 0), ln(K.z, th.hh || 0.6), ln(K.w, th.city || 0));
  u.uGlow.value = ln(u.uGlow.value, th.glow || 1);
  const night = th.lamps ? 1 : 0;
  M_WIN.emissiveIntensity = ln(M_WIN.emissiveIntensity, night * 1.1); M_BEAM.opacity = ln(M_BEAM.opacity, 0.1 + night * 0.6);
  cA.setScalar(night ? 0.8 : 1);
  roadMat.color.lerp(cA, k); asphMat.color.lerp(cA, k);
  M_VERGE.color.copy(ground.material.color).lerp(cB.set(0xffffff), 0.35); M_TUFT.color.lerp(cB.set(night ? 0x8fa0d0 : 0xffffff), k);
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
  if (S.coins !== HUD.coins) { HUD.coins = S.coins; $('coinN').textContent = S.coins; const el = $('coins'); el.classList.remove('pop'); void el.offsetWidth; if (S.coins) el.classList.add('pop'); }
  const act = Object.keys(POWER).filter((k) => S.pw[k] > 0);
  const sig = act.join(',');
  if (sig !== HUD.pows) { HUD.pows = sig; $('pows').innerHTML = act.map((k) => `<div class="pow" data-k="${k}">${ICON('p-' + (k), 'pic')}<span>${POWER[k].n}<i></i></span></div>`).join(''); }
  for (const el of $('pows').children) el.querySelector('i').style.width = clamp((100 * S.pw[el.dataset.k]) / POWER[el.dataset.k].t, 0, 100) + '%';
}

// ---------- screens ----------
const SCREENS = ['menu', 'pause', 'over', 'ranks', 'shop', 'how'];
function show(id) { for (const s of SCREENS) $(s).hidden = s !== id; $('hud').hidden = !(id === '' || id === 'pause'); $('pows').hidden = $('hud').hidden; }
function bestLine() { const b = +LS.get('best', 0); $('bestLine').textContent = b ? 'השיא שלך: ' + b : ''; const x = dayBest(ilDay(Date.now())); $('dailySub').textContent = x ? 'השיא שלך היום: ' + x : 'אותו מסלול לכולם'; }
function dayBest(day) { const [d, s] = LS.get('dbest', '').split(':'); return d === day ? +s || 0 : 0; }
const myName = () => (String(LS.get('name', '')).trim() || 'חייל').slice(0, 12);   // the name I gave Shalishoot

function resetWorld(keepZones) {   // a fresh road from metre 0 (props too); a new area order (from the menu: its area first)
  MEETS.length = 0;
  if (!keepZones) withSeed('z', () => newZones(S.state === 'menu' && !DAILY ? ZORD[0] : undefined));
  clearTrack(); fx.clear();
  for (const p of PROPS) give(p.kind, p.g);
  PROPS = []; SEGS = [];
  addSeg();
  Object.assign(S, { dist: 0, propD: [-30, -30], fenceD: -36, lampD: -48, roadD: -40, gateD: ZONE_LEN, asb: null, mpRes: null, zone: zoneOf(0), seg: SEGS[0], turnOK: false, turns: 0, viewH: 0, lean: 0, heroTurn: 0 });
  S.aoff.set(0, 0, 0);
  applyTheme(-1);
}
function resetRun() {
  rowN = 0;
  resetWorld();
  Object.assign(S, { t: 0, score: 0, coins: 0, lane: 1, prevLane: 1, x: 0, y: 0, vy: 0, air: false, drop: false, slide: 0, inv: 0,
    chaseUntil: 3, chaseC: 1, caughtT: 0, pw: { magnet: 0, shield: 0, x2: 0, chute: 0 }, genD: 30, lastEnd: 0, nextPow: 250, shake: 0, hinted: {}, pitFall: false, high: false, chuteOn: false, skyEnds: [] });
}
function start(daily) {
  DAILY = daily === true ? ilDay(Date.now() + SRV.off) : '';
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
function toMenu() { if (window.SR_RELOAD) { location.reload(); return; } S.state = 'menu'; DAILY = ''; S.paused = false; S.count = 0; countShow(0); S.shop = false; setHero(myChar); resetWorld(); Object.assign(S, { x: 0, lane: 1, y: 0, air: false, slide: 0, pitFall: false, high: false, chuteOn: false, skyEnds: [] }); show('menu'); bestLine(); }
// ---------- the shop ----------
let shopI = 0;
const coinHtml = (n) => '<span class="coin"></span> ' + n;
function walletLine() { /* the coins show in the shop */ }
function shopShow() {
  const c = CHARS[shopI], own = OWN.has(c.id);
  setHero(c.id);
  $('shName').textContent = c.n;
  $('shDesc').textContent = c.d;
  $('shWallet').innerHTML = coinHtml(wallet);
  $('shIdx').innerHTML = CHARS.map((x, i) => `<i class="${OWN.has(x.id) ? 'own' : ''}${i === shopI ? ' on' : ''}"></i>`).join('');
  const b = $('shAct');
  b.classList.toggle('dim', !own && wallet < c.p);
  b.classList.toggle('chosen', own && myChar === c.id);
  if (own) b.innerHTML = myChar === c.id ? '✅ נבחר' : '👆 בוחרים בו';
  else if (wallet >= c.p) b.innerHTML = 'קונים · ' + coinHtml(c.p);
  else b.innerHTML = '🔒 ' + coinHtml(c.p) + '<small>חסרים עוד ' + (c.p - wallet) + '</small>';
}
function shopOpen() { S.shop = true; shopI = Math.max(0, CHARS.findIndex((c) => c.id === myChar)); show('shop'); shopShow(); loadChars(); }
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
$('howBtn').onclick = () => show('how');
$('howBack').onclick = () => show('menu');
$('shPrev').onclick = () => { shopI = (shopI + CHARS.length - 1) % CHARS.length; shopShow(); };
$('shNext').onclick = () => { shopI = (shopI + 1) % CHARS.length; shopShow(); };
$('shAct').onclick = shopAct;
$('shBack').onclick = () => { S.shop = false; setHero(myChar); walletLine(); show('menu'); };
$('playBtn').onclick = () => start();
$('dailyBtn').onclick = () => start(true);
$('againBtn').onclick = () => start(!!DAILY);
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
  $('overTitle').innerHTML = ICON('siren', 'hic') + (DAILY ? ' הריצה היומית' : ' נתפסת!');
  $('overLine').textContent = pick(END_LINES[hitKind] || CAUGHT_LINES);
  $('overScore').textContent = score;
  $('overCoins').innerHTML = '<span class="coin"></span> ' + S.coins;
  $('overMeters').innerHTML = ICON('run') + ' ' + Math.floor(S.dist) + ' מ׳';
  $('overRec').hidden = !(rec && score > 0);
  const dDay = DAILY, dWas = dDay ? dayBest(dDay) : 0, dRec = !!dDay && score > dWas;
  if (dRec) LS.set('dbest', dDay + ':' + score);
  $('overBest').textContent = dDay ? (dRec ? (dWas ? '🎉 השיא שלך היום! (קודם: ' + dWas + ')' : '') : 'השיא שלך היום: ' + dWas) : rec ? '' : 'השיא שלך: ' + best;
  wallet += S.coins; LS.set('wallet', wallet); walletLine();
  const canBuy = CHARS.some((c) => !OWN.has(c.id) && c.p <= wallet);
  $('overWallet').innerHTML = 'בארנק: ' + coinHtml(wallet) + (canBuy ? '<br>' + ICON('medal') + ' יש לך מספיק לדמות חדשה!' : '');
  show('over');
  const su = SHAL && typeof SHAL.shalU === 'function' ? SHAL.shalU() : '';
  const row = { s: score, c: S.coins, m: Math.floor(S.dist), t: S.turns, n: myName() };
  if (su) row.su = su;
  if (dDay) (dRec && score > 0 && !LOCAL ? fbPost(DTOPIC + dDay, row) : Promise.resolve()).then(() => dayPlace(dDay));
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
      fx.burst(c.p, 5, { c: [0xffe88a, 0xffc02a, 0xffffff], v: 1.7, up: 2.4, s: 0.13, t: 0.4, g: 5 });
    }
  }
  for (const p of POWS) {
    if (p.got) continue;
    const dx = p.p.x - P.x, dz = p.p.z - P.z;
    if (dx * dx + dz * dz < 0.8 && S.y < 1.6) {
      p.got = true; p.g.visible = false; fx.burst(p.g.position, 20, { c: [0x9be8ff, 0xffffff, 0xffe14a], v: 3, up: 3.4, s: 0.2, t: 0.7, g: 5 }); S.pw[p.type] = POWER[p.type].t; SFX.power(); toast(POWER[p.type].n + '!');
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
  loadModel('chute', 'webp').then(async () => { const q = new THREE.Group(); q.add(thingMesh('chute')); await ready(q); g.clear(); g.add(shade(thingMesh('chute'))); }).catch(() => {});
  g.visible = false;
  world.add(g);   // beside the hero, in the turning world
  return g;
})();
let alarmK = '';
function placeMan(m, seg, d, x, y, rot, gnd) {
  gnd = gnd || 0;
  pt(seg, d, x, m.root.position); m.root.position.y = y;
  m.root.rotation.y = -seg.h + (rot || 0);
  m.shadow.position.set(m.root.position.x, gnd + 0.03, m.root.position.z);
  const s = clamp(1 - (y - gnd) * 0.25, 0.4, 1); m.shadow.scale.set(s, s, s);
}
// dust from the feet, a puff on landing, sparks from a slide, a splash or stars when it ends
const FXS = { air: false, step: 0, st: '' }, fv = new THREE.Vector3();
function feet(dt, gnd) {
  if (!dt) return;
  const p = fv.copy(hero.root.position), th = THEMES[S.zone], dust = th.gt === 'sand' ? 0xe8b27a : th.lamps ? 0x8a94b8 : 0xcfc6b2;
  p.y = gnd + 0.05;
  if (S.state === 'play') {
    if (FXS.air && !S.air && gnd > -1) fx.burst(p, 9, { c: dust, v: 1.9, up: 0.9, s: 0.28, gr: 0.9, t: 0.42, a: 0.5, g: 1 });
    if (!S.air) {
      const h = Math.floor(hero.ph / Math.PI);
      if (S.slide > 0) fx.burst(p, 1, { c: [0xffd27a, 0xffb040], v: 1.6, up: 2.2, s: 0.1, t: 0.3, g: 9, y: 0.05 });
      if (h !== FXS.step) { FXS.step = h; fx.burst(p, S.slide > 0 ? 3 : 2, { c: dust, v: 0.6, up: 0.7, s: 0.16, gr: 0.75, t: 0.42, a: 0.38 }); }
    }
  }
  if (S.state === 'caught' && FXS.st === 'play') {
    if (hitKind === 'sea') fx.burst(p, 26, { c: [0xffffff, 0x9fdcf4, 0x5fb8e0], v: 2.4, up: 6, s: 0.22, gr: 0.2, t: 0.9, g: 13, y: 0.1 });
    else { fx.burst(p, 14, { c: dust, v: 2.6, up: 1.6, s: 0.4, gr: 1.1, t: 0.7, a: 0.55 }); fx.burst(p, 8, { c: [0xffe14a, 0xffffff], v: 2.6, up: 3.4, s: 0.18, t: 0.8, g: 7, y: 1.3 }); }
  }
  FXS.air = S.air; FXS.st = S.state;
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
  placeSun(damp(3, dt));
  ground.position.set(anchor.x, -0.05, anchor.z);
  { const m = ground.material.map, k = m.repeat.x / 400, sea = m === TX.sea ? tt * 0.02 : 0; m.offset.set((anchor.x * k + sea) % 1, (-anchor.z * k + sea * 0.6) % 1); }
  sky.mesh.rotation.y = S.viewH; sky.u.uT.value = tt;
  fx.tick(dt);
  const fl = Math.floor(tt * 7) % 2;
  sirenR.color.setHex(fl ? 0xff2222 : 0x3a0808); sirenB.color.setHex(fl ? 0x0c1438 : 0x2a6cff);
  glowR.opacity = fl ? 0.85 : 0.04; glowB.opacity = fl ? 0.04 : 0.95;
  for (const p of POWS) { p.g.position.y = 1.0 + Math.sin(tt * 3) * 0.15; p.g.userData.in3.rotation.y = -p.g.rotation.y + Math.sin(tt * 1.6) * 0.75; p.g.userData.in3.rotation.x = -0.3; }
  let n = 0;
  for (const cn of COINS) {
    if (cn.got || n >= MAXC || cn.d > S.dist + 200) continue;
    tmpQ.setFromEuler(tmpE.set(0, tt * 3 + cn.d * 0.16, 0));   // a wave of turning along the row
    tmpM.compose(cn.p, tmpQ, tmpS); coinMesh.setMatrixAt(n++, tmpM);
  }
  coinMesh.count = n;
  coinMesh.instanceMatrix.needsUpdate = true;
  // hero: leans into a turn he has swiped for; turns round with hands up when caught
  const rate = 7 + S.spd * 0.42;
  if (S.state === 'menu' || S.state === 'icon') pose(hero, 'run', dt, 6.5);
  else if (S.state === 'caught' || S.state === 'over') pose(hero, S.caughtT > 0.35 || S.state === 'over' ? 'hands' : 'run', dt, rate);
  else pose(hero, S.air ? 'jump' : S.slide > 0 ? 'slide' : 'run', dt, rate);
  S.lean += ((S.turnOK ? -S.seg.turn * 0.55 : 0) - S.lean) * damp(10, dt);
  S.heroTurn += ((S.state === 'caught' || S.state === 'over' ? 0.35 : 0) - S.heroTurn) * damp(5, dt);   // hands up, facing the camera
  const shadowG = groundAt(S.seg, S.dist, S.x, S.y + 0.01, 0);
  placeMan(hero, S.seg, S.dist, S.x, S.y, S.lean + S.heroTurn, shadowG);
  feet(dt, shadowG);
  { const deep = S.pitFall && S.y < 0.1 && PITK !== 'sea' ? PIT_ORDER : 0; if (hero.deep !== deep) { hero.deep = deep; hero.root.traverse((m) => { m.renderOrder = deep; }); } }   // falling into a pit: seen inside it
  chuteG.visible = !!S.chuteOn;
  if (S.chuteOn) { chuteG.position.copy(hero.root.position); chuteG.position.y += 3.3; chuteG.rotation.y = hero.root.rotation.y; }
  const camT = S.high ? Math.max(shadowG, Math.min(S.y, 7.5)) : shadowG;   // up with the planes: stay at plane height, not the road between them
  S.camY += (camT - S.camY) * damp(5, dt);
  if (S.inv > 0 && S.state === 'play') hero.root.visible = Math.floor(tt * 14) % 2 === 0; else hero.root.visible = !!heroId;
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
    const q = clamp(S.caughtT / 1.2, 0, 1), e = S.state === 'over' ? 1 : q * q * (3 - 2 * q), wall = hitKind === 'wall', a = (wall ? (S.x > 0 ? -1.2 : 1.2) : 2.66) * e, r = 6.6 - 1.4 * e;   // at a corner wall: from the side, the wall is where the front would be; otherwise round me to the front: the arrest, above the end panel
    wantPos.set(S.x + Math.sin(a) * r, 4.4 - 2.3 * e, Math.cos(a) * r); wantLook.set(S.x, 0.9 - 1.95 * e, 0.6 * e);
  } else {
    const up = Math.max(0, S.camY - 4);   // high up: a bit higher still, to see the next plane
    wantPos.set(S.x * 0.6, 5.2 + S.camY * 0.9 + up * 0.35 + (S.y - S.camY) * 0.3, 6.6); wantLook.set(S.x * 0.7, 0.1 + S.camY * 0.85 + up * 0.2 + (S.y - S.camY) * 0.35, -9);
  }
  const k = damp(S.state === 'play' ? 7 : S.state === 'caught' || S.state === 'over' ? 9 : 2.5, dt);
  camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
  camera.position.copy(camPos);
  if (S.shake > 0) { S.shake -= dt; camera.position.x += (rnd() - 0.5) * S.shake * 0.8; camera.position.y += (rnd() - 0.5) * S.shake * 0.8; }
  camera.lookAt(camLook);
  const fov = baseFov + (S.state === 'play' ? 7 * clamp((S.spd - 13) / 29, 0, 1) : 0);   // speed opens the view a little
  if (Math.abs(camera.fov - fov) > 0.02) { camera.fov += (fov - camera.fov) * damp(2, dt || 0.016); camera.updateProjectionMatrix(); }
  sky.mesh.position.copy(camera.position);
  fx.mesh.material.uniforms.uH.value = renderer.domElement.height * 0.5;
  // the police are close: red and blue at the edges (two still layers, only their opacity changes)
  const al = S.state === 'caught' || (S.state === 'play' && !S.paused && S.t > 3 && S.t < S.chaseUntil) ? (fl ? 'r' : 'b') : '';
  if (al !== alarmK) { alarmK = al; const [r, b] = $('alarm').children; r.style.opacity = al === 'r' ? 0.85 : 0; b.style.opacity = al === 'b' ? 0.95 : 0; }
  renderer.render(scene, camera);
}

// on the menu, a little every few frames: build two of everything and send the pictures to the graphics chip, so a run never stops to do it
const WARM = [];
const shaders = () => { if (renderer.compileAsync) renderer.compileAsync(scene, camera).catch(() => {}); };
WARM.push(() => {   // first of all one hidden sample of every kind of material: the browser prepares the shaders off to the side while the menu shows
  const g = new THREE.Group(); g.visible = false; world.add(g);
  for (const m of [VMAT, M_WIN, M_VERGE, M_PAVE, M_TUFT, M_BEAM, M_POOL, mat(0xffffff), sirenR, lam(TX.camo, { side: THREE.DoubleSide }), lam(TX.tread, { flatShading: true }), new THREE.MeshBasicMaterial({ map: TX.mp }), new THREE.MeshBasicMaterial({ map: TX.iaf, transparent: true })]) { const x = add(g, m.vertexColors ? tuftsG('dry', 0) : boxG(1, 1, 1), m); x.receiveShadow = !!m.isMeshLambertMaterial; }
  g.add(new THREE.Sprite(glowR));
  shaders();
});
for (const t of Object.values(TX)) WARM.push(() => renderer.initTexture(t));
for (const t of [...signTex, ...arrowTex, teeTex, ...winTexes, ...THEMES.map((th) => th.gateTex).filter(Boolean)]) WARM.push(() => renderer.initTexture(t));
for (let r = 0; r < 2; r++) for (const [set, name] of [[OB, 'ob'], [PROP, 'prop']]) for (const k of Object.keys(set)) if (k !== 'road' && k !== 'mpcar' && k !== 'truck' && k !== 'cont' && !THINGS[k]) WARM.push(() => { if ((POOL[k] || []).length > r) return; const g = bake(name === 'ob' ? OB[k].build() : PROP[k]()); world.add(g); give(k, g); });
for (const k of ['grass', 'flowers', 'dry']) for (let i = 0; i < 4; i++) WARM.push(() => tuftsG(k, i));
let warmN = 0;
WARM.push(shaders);
function warmUp() {
  settleQual();
  if (WARM.length && S.state === 'menu' && ++warmN % 3 === 0) { const t = performance.now(); while (WARM.length && performance.now() - t < 4) WARM.shift()(); } }

// ---------- main loop ----------
let last = performance.now(), acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (S.state === 'play' && !S.paused) watchPace(dt);
  if (dt > 1.2 && S.state === 'play' && !S.paused && S.t < 2 && !document.hidden) dt = 0;   // the very first run: the phone is still getting ready
  else if (dt > 1.2 && S.state === 'play' && !S.paused) { pause(); dt = 0; }   // the tab or frame was away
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
  warmUp();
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
const DTOPIC = 'srund-';   // + the date: the daily run's table, one row for every new best of a player that day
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
const escH = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function boardLoad(topic) {   // the newest 1500 scores, kept a minute
  if (!topic && BD.cache && Date.now() - BD.at < 60000) return BD.cache;
  try {
    await fbTok();
    const r = await fbCall('/t/' + (topic || TOPIC) + '.json?orderBy=%22%24key%22&limitToLast=1500');
    if (!r.ok) return null;
    const j = (await r.json()) || {}, L = [];
    for (const k of Object.keys(j)) { try { const o = JSON.parse(j[k].m); if (o && +o.s >= 0 && +o.s < 1e8) L.push({ u: j[k].u, t: +j[k].t || 0, s: +o.s, n: String(o.n || 'חייל').slice(0, 12), su: typeof o.su === 'string' ? o.su.slice(0, 40) : '' }); } catch (e) { /* skip */ } }
    if (!topic) { BD.cache = L; BD.at = Date.now(); }
    return L;
  } catch (e) { return null; }
}
async function recCheck(score, prev, name) {   // passing another Shalishoot player's #1 = a message to them (Shalishoot's inbox)
  const L = await boardLoad(); BD.cache = null;
  if (!L || !SHAL || typeof SHAL.recSend !== 'function') return;
  let top = null; for (const x of L) if (x.u !== FBS.u && (!top || x.s > top.s)) top = x;
  if (top && top.su && top.su !== SHAL.shalU() && top.s > prev && score > top.s) SHAL.recSend(top.su, '🏃 בורחים מהמצ', score, top.s, name);
}
function bestOf(L) { const m = new Map(); for (const x of L) { const b = m.get(x.u); if (!b || x.s > b.s) m.set(x.u, x); } return [...m.values()].sort((a, b) => b.s - a.s); }
async function dayPlace(day) {   // after a daily run: my place in today's table
  const L = await boardLoad(DTOPIC + day); if (!L || S.state !== 'over' || DAILY !== day) return;
  const R = bestOf(L), i = R.findIndex((x) => x.u === FBS.u);
  if (i >= 0) $('overBest').textContent = (i ? '' : '🥇 ') + 'המקום שלך היום: ' + (i + 1) + ' מתוך ' + R.length + ' · השיא היומי שלך: ' + R[i].s;
}
async function boardRender() {
  $('bTabRun').classList.toggle('on', BD.tab === 'run');
  $('bTabDay').classList.toggle('on', BD.tab === 'day'); $('bTabAll').classList.toggle('on', BD.tab === 'all');
  $('bList').innerHTML = '<li>טוענים...</li>'; $('bNote').textContent = '';
  const tab = BD.tab, L = await boardLoad(tab === 'run' ? DTOPIC + ilDay(Date.now() + SRV.off) : '');
  if (tab !== BD.tab) return;
  if (!L) { $('bList').innerHTML = '<li>אין חיבור לאינטרנט</li>'; return; }
  const today = ilDay(Date.now() + SRV.off), best = new Map();
  for (const x of L) { if (tab === 'day' && ilDay(x.t) !== today) continue; const b = best.get(x.u); if (!b || x.s > b.s) best.set(x.u, x); }
  const rows = [...best.values()].sort((a, b) => b.s - a.s), meI = rows.findIndex((x) => x.u === FBS.u), MED = ['🥇', '🥈', '🥉'];
  const li = (x, i) => `<li class="${x.u === FBS.u ? 'me' : ''}"><b>${MED[i] || i + 1}</b><span>${escH(x.n)}${x.u === FBS.u ? ' (את/ה)' : ''}</span><em>${x.s}</em></li>`;
  $('bList').innerHTML = rows.slice(0, 50).map(li).join('') + (meI >= 50 ? '<li>...</li>' + li(rows[meI], meI) : '') || '<li>עוד אין תוצאות - היו הראשונים!</li>';
  $('bNote').textContent = (tab === 'run' ? 'אותו מסלול לכולם, מסלול חדש כל יום' : tab === 'day' ? 'השיא של כל שחקן היום' : 'השיא של כל שחקן מכל הזמנים') + (meI >= 0 ? ` · המקום שלך: ${meI + 1} מתוך ${rows.length}` : '');
}
let boardFrom = 'menu';
function boardOpen(from) { boardFrom = from; show('ranks'); boardRender(); }
$('boardBtn').onclick = () => boardOpen('menu');
$('overBoardBtn').onclick = () => { BD.tab = DAILY ? 'run' : BD.tab === 'run' ? 'day' : BD.tab; boardOpen('over'); };
$('bTabRun').onclick = () => { BD.tab = 'run'; boardRender(); };
$('bTabDay').onclick = () => { BD.tab = 'day'; boardRender(); };
$('bTabAll').onclick = () => { BD.tab = 'all'; boardRender(); };
$('bBack').onclick = () => { if (boardFrom === 'over') show('over'); else toMenu(); };

// for tests
function warp(d) {   // tests: jump to metre d on a fresh straight stretch
  resetWorld(true);
  SEGS[0].end = d + 200;
  Object.assign(S, { dist: d, roadD: d - 40, propD: [d - 30, d - 30], fenceD: d - 36, lampD: d - 48, gateD: (Math.floor(d / ZONE_LEN) + 1) * ZONE_LEN, genD: d + 30, lastEnd: d, zone: zoneOf(d) });
}
window.SR = { progs: () => renderer.info.programs.map((p) => p.name + "|" + p.cacheKey + "|" + p.usedTimes), things: () => Object.keys(THINGS).filter((k) => !(OB[k] ? OB[k].build : PROP[k]).toString().includes('make(g)')), give: spawnObs, prop: (k, d, x, rot) => { const g = take(k, PROP[k]); place(g, segAt(d), d, x, rot || 0); PROPS.push({ kind: k, g, d }); return g; }, rows: () => OBS.map((o) => [o.kind, o.lane, Math.round(o.d0 * 10) / 10]), daily: () => DAILY, segs: () => SEGS, zord: () => ZORD, warm: () => WARM.length, qual: setQual, info: () => ({ q: QUAL, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }), S, act, start, warp, MODELS, pow: spawnPow, caught, hero: () => hero, zones: (a) => { ZORD = a.slice(); ZBAG = []; }, zoneOf, sea: seaCrossing, sky: skyRoute, spawn: spawnObs, tee: addTee, CHARS, setHero, wallet: (n) => { if (n !== undefined) { wallet = n; walletLine(); } return wallet; }, OBS: () => OBS, COINS: () => COINS, SEGS: () => SEGS, step, frameOnce: () => { spawnProps(); while (S.genD < S.dist + 190) if (genRow() === false) break; recycle(); } };
