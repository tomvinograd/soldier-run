// The look of the game: the bend of the world, the sky, merged and shaded shapes, soft people, trees, particles.
// Nothing here knows the rules of the game.
import * as THREE from './lib/three.module.min.js';

const rnd = Math.random;
export const BEND = 0.00028;   // the road drops away: metres down = BEND * distance^2

// ---------- the bend: every built-in material (and sprites) sinks with the distance from the camera ----------
const BEND_GL = `
  if (projectionMatrix[3][3] == 0.0) {   // the camera, not the sun's shadow map
    mvPosition.xyz -= viewMatrix[1].xyz * (${BEND.toFixed(6)} * mvPosition.z * mvPosition.z);
    gl_Position = projectionMatrix * mvPosition;
  }
`;
THREE.ShaderChunk.project_vertex += BEND_GL;
THREE.ShaderLib.sprite.vertexShader = THREE.ShaderLib.sprite.vertexShader.replace(/gl_Position = projectionMatrix \* mvPosition;/, (m) => m + BEND_GL);

// ---------- shapes ----------
const GEO = new Map();
const cached = (k, make) => { if (!GEO.has(k)) GEO.set(k, make()); return GEO.get(k); };
// a box with round edges and soft corners
export function rboxG(w, h, d, r, seg = 2) {
  return cached(['r', w, h, d, r, seg].join(), () => {
    r = Math.min(r, w / 2, h / 2, d / 2);
    const g = new THREE.BoxGeometry(1, 1, 1, seg * 2 + 1, seg * 2 + 1, seg * 2 + 1), p = g.attributes.position, n = g.attributes.normal;
    const v = new THREE.Vector3(), hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const sx = Math.sign(v.x), sy = Math.sign(v.y), sz = Math.sign(v.z);
      v.normalize();
      n.setXYZ(i, v.x, v.y, v.z);
      p.setXYZ(i, hx * sx + v.x * r, hy * sy + v.y * r, hz * sz + v.z * r);
    }
    return g;
  });
}
export const ballG = (r, a = 16, b = 12) => cached(['b', r, a, b].join(), () => new THREE.SphereGeometry(r, a, b));
export const domeG = (r) => cached('d' + r, () => new THREE.SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2));
export const cylG = (a, b, h, n = 14) => cached(['c', a, b, h, n].join(), () => new THREE.CylinderGeometry(a, b, h, n));
export const capsG = (r, l) => cached(['k', r, l].join(), () => new THREE.CapsuleGeometry(r, l, 4, 12));
// a lump of leaves: a bumpy ball, light on top and dark below (soft normals)
export function leafG(seed) {
  return cached('leaf' + seed, () => {
    const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, n = g.attributes.normal, c = new Float32Array(p.count * 3), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const b = Math.sin(v.x * 5 + seed) * Math.sin(v.y * 6 + seed * 2) * Math.sin(v.z * 5.5 - seed);
      n.setXYZ(i, v.x, v.y, v.z);
      v.multiplyScalar(1 + b * 0.2);
      p.setXYZ(i, v.x, v.y, v.z);
      const s = 0.66 + 0.5 * (v.y * 0.5 + 0.5) + b * 0.25;
      c[i * 3] = s; c[i * 3 + 1] = s; c[i * 3 + 2] = s * 0.94;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  });
}
// a palm leaf: a folded strip that bends down toward its tip (along +x)
export const frondG = () => cached('frond', () => {
  const N = 7, pos = [], idx = [], col = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, x = t * 2.9, y = 0.55 * Math.sin(t * 2.2) - t * t * 1.75, w = 0.42 * Math.sin(Math.PI * (0.12 + t * 0.86));
    pos.push(x, y - w * 0.45, -w, x, y, 0, x, y - w * 0.45, w);
    for (const s of [0.8, 1.12, 0.8]) col.push(s * (0.8 + t * 0.35), s * (0.85 + t * 0.25), s * 0.8);
    if (i < N) { const a = i * 3; idx.push(a, a + 1, a + 4, a, a + 4, a + 3, a + 1, a + 2, a + 5, a + 1, a + 5, a + 4); }
  }
  const back = idx.slice();   // both sides
  for (let i = 0; i < idx.length; i += 3) back.push(idx[i], idx[i + 2], idx[i + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals(); g.setIndex(back);
  return g;
});
// little plants beside 10 m of road (both sides), as one shape. kind: grass / flowers / dry
export function tuftsG(kind, seed) {
  return cached(['t', kind, seed].join(), () => {
    const pos = [], col = [], nor = [], cc = new THREE.Color();
    const tri = (a, b, c, ca, cb) => { pos.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) nor.push(0, 1, 0); col.push(ca.r, ca.g, ca.b, ca.r, ca.g, ca.b, cb.r, cb.g, cb.b); };
    const low = new THREE.Color(kind === 'dry' ? 0x8a6a38 : 0x4d6e2a), tops = (kind === 'dry' ? [0xc9a25a, 0xb58a48, 0x98984e] : [0x8fb44a, 0x7aa53f, 0xa9bd5a]).map((h) => new THREE.Color(h));
    const pet = [0xe23b3b, 0xffd84a, 0xf6f2ff, 0xe23b3b].map((h) => new THREE.Color(h));
    for (const s of [-1, 1]) for (let k = 0; k < 15; k++) {
      const near = k < 8, x = s * (near ? 5.0 + rnd() * 1.6 : 6.4 + rnd() * 9), z = -rnd() * 10, big = kind === 'dry' ? 0.55 + rnd() * 0.5 : 0.35 + rnd() * 0.45, top = tops[k % 3];
      for (let b = 0; b < 7; b++) {
        const a = rnd() * 6.28, l = big * (0.7 + rnd() * 0.5), dx = Math.cos(a), dz = Math.sin(a), r = 0.05 + rnd() * 0.12, ox = x + dx * r, oz = z + dz * r, sp = 0.18 + rnd() * 0.3;
        const px = -dz * 0.05, pz = dx * 0.05;
        const A = [ox - px, 0, oz - pz], B = [ox + px, 0, oz + pz], C = [ox + dx * sp * l, l, oz + dz * sp * l];
        tri(A, B, C, low, top); tri(B, A, C, low, top);
      }
      if (kind === 'flowers' && k % 2 === 0) for (let f = 0; f < 3; f++) {   // anemones and daisies
        cc.copy(pet[(k + f) % 4]);
        const fx = x + (rnd() - 0.5) * 0.9, fz = z + (rnd() - 0.5) * 0.9, y = 0.26 + rnd() * 0.16, r = 0.1;
        for (let q = 0; q < 5; q++) { const a = q * 1.2566, b = a + 1.05; tri([fx, y, fz], [fx + Math.cos(b) * r, y + 0.03, fz + Math.sin(b) * r], [fx + Math.cos(a) * r, y + 0.03, fz + Math.sin(a) * r], cc, cc); tri([fx, y, fz], [fx + Math.cos(a) * r, y + 0.03, fz + Math.sin(a) * r], [fx + Math.cos(b) * r, y + 0.03, fz + Math.sin(b) * r], cc, cc); }
        tri([fx - 0.012, 0, fz], [fx + 0.012, 0, fz], [fx, y, fz], low, low);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
  });
}

// ---------- materials ----------
export const VMAT = new THREE.MeshLambertMaterial({ vertexColors: true });
// a soft bright edge, so people stand out from the road
export function rim(m, power) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>',
      `float rimF = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.6);
       outgoingLight += diffuseColor.rgb * rimF * ${power.toFixed(2)};
       #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'rim' + power;
  return m;
}
export const MANMAT = rim(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.9);

// ---------- merging: a prop of 20 small meshes becomes one, with soft dark shading near the ground ----------
const isPlain = (m) => m.isMeshLambertMaterial && !m.map && !m.transparent && !m.vertexColors && !m.userData.keep;
const FACETED = { IcosahedronGeometry: 1, DodecahedronGeometry: 1, ExtrudeGeometry: 1 };
const nM = new THREE.Matrix3(), bv = new THREE.Vector3(), bn = new THREE.Vector3();
function mergeInto(parent, list, material, o) {
  let nv = 0, ni = 0;
  const parts = list.map((m) => {
    let g = m.geometry;
    const pr = g.parameters || {};
    if (!g.attributes.color && (FACETED[g.type] || (pr.radialSegments && pr.radialSegments <= 4 && g.type !== 'TorusGeometry'))) { g = g.index ? g.toNonIndexed() : g.clone(); g.computeVertexNormals(); }
    nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count;
    return { m, g };
  });
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = o.color ? new Float32Array(nv * 3) : null, uv = o.uv ? new Float32Array(nv * 2) : null;
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v0 = 0, i0 = 0;
  for (const { m, g } of parts) {
    const P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, U = g.attributes.uv, mx = o.deep ? m.matrixWorld : m.matrix, c = m.material.color;
    nM.getNormalMatrix(mx);
    const tone = o.ao ? 0.96 + rnd() * 0.08 : 1;
    for (let i = 0; i < P.count; i++) {
      const k = (v0 + i) * 3;
      bv.fromBufferAttribute(P, i).applyMatrix4(mx); bn.fromBufferAttribute(N, i).applyMatrix3(nM).normalize();
      pos[k] = bv.x; pos[k + 1] = bv.y; pos[k + 2] = bv.z; nor[k] = bn.x; nor[k + 1] = bn.y; nor[k + 2] = bn.z;
      if (col) {
        let s = tone;
        if (o.ao) { const t = Math.min(1, Math.max(0, bv.y / 1.8)); s *= bn.y > 0.7 ? 0.94 + 0.1 * t : bn.y < -0.5 ? 0.6 : 0.66 + 0.36 * t * (2 - t); }
        col[k] = c.r * s * (C ? C.getX(i) : 1); col[k + 1] = c.g * s * (C ? C.getY(i) : 1); col[k + 2] = c.b * s * (C ? C.getZ(i) : 1);
      }
      if (uv && U) { uv[(v0 + i) * 2] = U.getX(i); uv[(v0 + i) * 2 + 1] = U.getY(i); }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[i0 + i] = v0 + g.index.getX(i); else for (let i = 0; i < P.count; i++) idx[i0 + i] = v0 + i;
    v0 += P.count; i0 += g.index ? g.index.count : P.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  for (const { m } of parts) m.removeFromParent();
  const mesh = new THREE.Mesh(g, material);
  parent.add(mesh);
  return mesh;
}
// a whole built thing (at the origin, not in the scene yet): plain colours -> one mesh, the rest -> one mesh per material
export function bake(g) {
  g.updateMatrixWorld(true);
  const kept = new Set(Object.values(g.userData).flat().filter((x) => x && x.isObject3D));
  const plain = [], byMat = new Map();
  g.traverse((m) => {
    if (!m.isMesh || m.isSkinnedMesh || m.isInstancedMesh || kept.has(m) || m.userData.keep || Array.isArray(m.material) || !m.visible) return;
    if (isPlain(m.material)) plain.push(m);
    else if (!m.material.vertexColors) { if (!byMat.has(m.material)) byMat.set(m.material, []); byMat.get(m.material).push(m); }
  });
  if (plain.length) mergeInto(g, plain, VMAT, { color: true, ao: true, deep: true });
  for (const [mt, l] of byMat) if (l.length > 1) mergeInto(g, l, mt, { uv: true, deep: true });
  shade(g);
  return g;
}
export function shade(g) {   // solid things throw and catch shadows
  g.traverse((m) => {
    if (!m.isMesh) return;
    const mt = Array.isArray(m.material) ? m.material[0] : m.material;
    const solid = mt.isMeshLambertMaterial && !mt.transparent;
    m.castShadow = solid && !m.userData.flat && !g.userData.flat; m.receiveShadow = solid;
  });
  return g;
}
const bakeLimb = (l) => { l.traverse((m) => m.updateMatrix()); mergeInto(l, l.children.filter((m) => m.isMesh), MANMAT, { color: true, deep: false }).castShadow = true; };

// ---------- people: round, friendly, the same build as the 3D recruit ----------
const PM = new Map();
const pm = (c) => { if (!PM.has(c)) PM.set(c, new THREE.MeshLambertMaterial({ color: c })); return PM.get(c); };
const dark = (c, k) => new THREE.Color(c).multiplyScalar(k).getHex();
export function softMan(o) {
  const root = new THREE.Group(), body = new THREE.Group(), legs = [], arms = [];
  root.add(body);
  let head = false;
  const put = (p, g, c, x, y, z, sx = 1, sy = sx, sz = sx) => { const m = new THREE.Mesh(g, pm(c)); m.userData.head = head; m.position.set(x, y, z); m.scale.set(sx, sy, sz); p.add(m); return m; };
  const skinD = dark(o.skin, 0.86);
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(0.125 * s, 0.76, 0); body.add(hip); legs.push(hip);
    put(hip, cylG(0.135, 0.105, 0.52, 12), o.pants, 0, -0.24, 0);
    put(hip, rboxG(0.1, 0.16, 0.17, 0.035), dark(o.pants, 0.86), 0.115 * s, -0.24, 0);   // trouser pocket
    put(hip, cylG(0.122, 0.112, 0.2, 12), o.boot, 0, -0.56, 0);
    put(hip, cylG(0.13, 0.13, 0.045, 12), dark(o.boot, 0.8), 0, -0.47, 0);
    put(hip, rboxG(0.21, 0.15, 0.35, 0.07), o.boot, 0, -0.67, -0.055);
    put(hip, rboxG(0.225, 0.04, 0.37, 0.018), dark(o.boot, 0.55), 0, -0.735, -0.055);
    const sh = new THREE.Group(); sh.position.set(0.305 * s, 1.27, 0); body.add(sh); arms.push(sh);
    put(sh, ballG(0.115), o.shirt, 0, -0.02, 0);
    const up = put(sh, cylG(0.105, 0.088, 0.3, 12), o.shirt, 0.035 * s, -0.16, 0); up.rotation.z = 0.12 * s;
    put(sh, cylG(0.098, 0.098, 0.05, 12), dark(o.shirt, 0.82), 0.055 * s, -0.31, 0);   // rolled sleeve
    put(sh, capsG(0.066, 0.17), o.skin, 0.06 * s, -0.42, -0.01);
    put(sh, ballG(0.085), o.skin, 0.062 * s, -0.57, -0.02, 0.9, 1.05, 1);
    put(sh, capsG(0.028, 0.05), o.skin, 0.02 * s, -0.56, -0.08);   // thumb
  }
  // torso, collar, belt
  put(body, rboxG(0.49, 0.58, 0.33, 0.15), o.shirt, 0, 1.07, 0);
  put(body, rboxG(0.46, 0.2, 0.32, 0.1), o.pants, 0, 0.8, 0);
  put(body, rboxG(0.5, 0.085, 0.35, 0.035), o.belt, 0, 0.875, 0);
  put(body, rboxG(0.1, 0.075, 0.03, 0.012), 0xc9a94a, 0, 0.875, -0.178);
  if (!o.apron) {
    for (const s of [-1, 1]) { put(body, rboxG(0.15, 0.13, 0.03, 0.014), dark(o.shirt, 0.87), 0.125 * s, 1.17, -0.172); put(body, rboxG(0.155, 0.04, 0.035, 0.014), dark(o.shirt, 0.76), 0.125 * s, 1.23, -0.174); }
    put(body, rboxG(0.028, 0.42, 0.02, 0.008), dark(o.shirt, 0.78), 0, 1.1, -0.17);
  }
  for (const s of [-1, 1]) { const c = put(body, rboxG(0.13, 0.05, 0.11, 0.022), dark(o.shirt, 0.86), 0.07 * s, 1.385, -0.1); c.rotation.z = 0.5 * s; }
  put(body, cylG(0.085, 0.1, 0.12, 12), skinD, 0, 1.4, 0);
  // the head and a face: big eyes, brows, a smile (forward is -z)
  const Y = 1.62;
  head = true;
  put(body, ballG(0.245, 22, 16), o.skin, 0, Y, 0, 0.97, 1.0, 0.96);
  put(body, ballG(0.17, 18, 12), o.skin, 0, Y - 0.115, -0.035, 1.06, 0.78, 1);   // jaw
  for (const s of [-1, 1]) {
    put(body, ballG(0.055, 10, 8), o.skin, 0.236 * s, Y - 0.02, 0.01, 0.6, 1.1, 0.9);
    if (!o.glasses) {
      put(body, ballG(0.05, 14, 10), 0xffffff, 0.088 * s, Y + 0.0, -0.205, 0.95, 1.22, 0.55);
      put(body, ballG(0.031, 12, 8), o.eye || 0x3a2414, 0.084 * s, Y - 0.002, -0.226, 1, 1.25, 0.5);
      put(body, ballG(0.011, 8, 6), 0xffffff, 0.084 * s - 0.012, Y + 0.016, -0.243, 1, 1, 0.6);
    }
    const br = put(body, capsG(0.014, 0.062), o.hairTop || 0x2a1d14, 0.09 * s, Y + 0.084, -0.222, 1, 1, 0.8); br.rotation.z = Math.PI / 2 - 0.16 * s; br.rotation.y = 0.35 * s;
    put(body, ballG(0.03, 10, 8), new THREE.Color(o.skin).lerp(new THREE.Color(0xe0604a), 0.35).getHex(), 0.135 * s, Y - 0.075, -0.172, 1.2, 0.75, 0.5);   // cheeks
  }
  put(body, ballG(0.03, 10, 8), skinD, 0, Y - 0.045, -0.236, 1, 0.9, 1);
  for (let i = -3; i <= 3; i++) put(body, ballG(0.0135, 8, 6), 0x7a3026, i * 0.0185, Y - 0.133 + i * i * 0.0021, -0.2 + i * i * 0.0011, 1.05, 0.8, 0.6);
  if (o.lashes) for (const s of [-1, 1]) { const l = put(body, capsG(0.009, 0.075), 0x1c110a, 0.09 * s, Y + 0.055, -0.226); l.rotation.z = Math.PI / 2 - 0.3 * s; l.rotation.y = 0.35 * s; }
  if (o.glasses) {
    if (o.glasses === 0x202020) for (const s of [-1, 1]) {   // reading glasses: the eyes show
      put(body, ballG(0.05, 14, 10), 0xffffff, 0.088 * s, Y, -0.205, 0.95, 1.22, 0.55); put(body, ballG(0.03, 12, 8), 0x2f4a2a, 0.084 * s, Y - 0.002, -0.226, 1, 1.25, 0.5);
      put(body, cached('spec', () => new THREE.TorusGeometry(0.073, 0.013, 8, 20)), 0x1a1a1a, 0.09 * s, Y, -0.236).rotation.y = 0.3 * s;
    } else for (const s of [-1, 1]) { const l = put(body, rboxG(0.155, 0.105, 0.04, 0.02), o.glasses, 0.086 * s, Y + 0.005, -0.222); l.rotation.y = 0.32 * s; put(body, rboxG(0.05, 0.018, 0.012, 0.005), 0x8fb0c8, 0.07 * s, Y + 0.03, -0.25).rotation.z = 0.5; }
    put(body, rboxG(0.05, 0.02, 0.02, 0.008), 0x111111, 0, Y + 0.015, -0.243);
    for (const s of [-1, 1]) put(body, rboxG(0.016, 0.02, 0.22, 0.007), 0x111111, 0.226 * s, Y + 0.012, -0.1);
  }
  // hair and hats
  const hc = o.hairTop || 0x2a1d14, hat = o.hat || 'helmet';
  if (hat !== 'helmet' && hat !== 'beanie') { const h = put(body, domeG(0.256), hc, 0, Y + 0.0, 0.022, 0.99, 1.0, 0.97); h.rotation.x = 0.42; put(body, ballG(0.2, 16, 10), hc, 0, Y - 0.03, 0.075, 1.02, 0.9, 0.92); }
  if (hat === 'hair') {
    for (const [x, z, r] of [[-0.11, -0.15, 0.09], [0.0, -0.18, 0.1], [0.11, -0.14, 0.085], [-0.05, -0.04, 0.13], [0.08, 0.0, 0.12]]) put(body, ballG(0.1, 12, 8), hc, x, Y + 0.2, z, r * 10.5, r * 7, r * 10.5);
  } else if (hat === 'helmet') {
    put(body, domeG(0.29), o.helmet, 0, Y + 0.03, 0.01, 1, 0.95, 1.08);
    put(body, cylG(0.31, 0.325, 0.05, 20), dark(o.helmet, 0.85), 0, Y + 0.035, 0.0, 1, 1, 1.08);
    for (const s of [-1, 1]) put(body, rboxG(0.022, 0.26, 0.03, 0.01), 0x2b241a, 0.225 * s, Y - 0.1, -0.06);
  } else if (hat === 'beret') {
    put(body, cylG(0.238, 0.243, 0.055, 22), dark(o.beret, 0.6), 0, Y + 0.115, -0.005);
    const b = put(body, ballG(0.29, 22, 12), o.beret, -0.045, Y + 0.17, 0.02, 1.02, 0.34, 1.02); b.rotation.z = 0.24;
    put(body, ballG(0.15, 14, 8), o.beret, -0.2, Y + 0.1, 0.03, 0.9, 0.5, 1.2).rotation.z = 0.7;
    put(body, rboxG(0.07, 0.085, 0.025, 0.012), 0xe6c24a, 0.1, Y + 0.165, -0.232);
    put(body, ballG(0.02, 8, 6), 0xfff0a8, 0.1, Y + 0.17, -0.247);
  } else if (hat === 'chef') {
    put(body, cylG(0.225, 0.215, 0.17, 20), 0xf4f4f0, 0, Y + 0.2, 0);
    for (let i = 0; i < 7; i++) { const a = i * 0.8976; put(body, ballG(0.12, 12, 8), i % 2 ? 0xffffff : 0xf0f0ec, Math.cos(a) * 0.15, Y + 0.35, Math.sin(a) * 0.15); }
    put(body, ballG(0.17, 14, 10), 0xffffff, 0, Y + 0.42, 0, 1, 0.75, 1);
  } else if (hat === 'cap') {
    put(body, cylG(0.247, 0.243, 0.085, 22), dark(o.capC, 0.8), 0, Y + 0.135, 0);
    put(body, cylG(0.25, 0.25, 0.028, 22), 0xe6c24a, 0, Y + 0.11, 0);
    put(body, ballG(0.325, 24, 10), o.capC, 0, Y + 0.215, -0.01, 1, 0.24, 1);
    put(body, cylG(0.21, 0.23, 0.022, 20), 0x15150f, 0, Y + 0.092, -0.13, 1, 1, 0.95).rotation.x = -0.2;
    put(body, rboxG(0.075, 0.09, 0.025, 0.012), 0xffd75a, 0, Y + 0.185, -0.268);
  } else if (hat === 'beanie') {
    put(body, domeG(0.262), o.beanie, 0, Y + 0.04, 0.008, 1, 1.02, 1);
    put(body, cylG(0.262, 0.264, 0.075, 22), dark(o.beanie, 1.7), 0, Y + 0.07, 0.006);
  }
  if (o.hair) {   // a ponytail
    put(body, ballG(0.045, 10, 8), 0xd84a8a, 0, Y + 0.04, 0.262);
    for (let i = 0; i < 5; i++) put(body, ballG(0.08, 12, 8), o.hair, 0, Y + 0.02 - i * 0.075, 0.31 + Math.sin(i * 0.8) * 0.045, 1 - i * 0.13, 1.15, 1 - i * 0.13);
  }
  head = false;
  if (o.apron) {
    put(body, rboxG(0.4, 0.62, 0.03, 0.014), 0xffffff, 0, 0.98, -0.176); put(body, rboxG(0.24, 0.13, 0.03, 0.014), 0xe2e4e0, 0, 0.88, -0.19);
    put(body, rboxG(0.27, 0.06, 0.24, 0.03), 0xd8392f, 0, 1.385, -0.04);
  }
  if (o.stars) for (const s of [-1, 1]) { put(body, rboxG(0.14, 0.03, 0.13, 0.014), dark(o.shirt, 0.6), s * 0.215, 1.375, 0); for (const z of [-0.035, 0, 0.035]) put(body, ballG(0.018, 8, 6), 0xffd75a, s * 0.215, 1.395, z); }
  if (o.stars) for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) put(body, rboxG(0.042, 0.028, 0.015, 0.005), [0xd8392f, 0x3a6fd8, 0xf0c83a, 0x3aa05a, 0xf4f4f4, 0x8a4ac0][i + j * 3], 0.085 + i * 0.045, 1.26 + j * 0.031, -0.18);
  if (o.hold === 'mug') {
    put(arms[1], cylG(0.062, 0.056, 0.13, 14), 0xf6f6f2, 0.06, -0.57, -0.13); put(arms[1], cylG(0.05, 0.05, 0.01, 14), 0x4a2a14, 0.06, -0.505, -0.13);
    put(arms[1], cached('ear', () => new THREE.TorusGeometry(0.034, 0.011, 6, 14)), 0xf6f6f2, 0.13, -0.57, -0.13);
  } else if (o.hold === 'ladle') {
    const l = put(arms[1], cylG(0.015, 0.015, 0.52, 8), 0xc9ced2, 0.06, -0.62, -0.17); l.rotation.x = -0.75;
    put(arms[1], ballG(0.085, 14, 10), 0xb4babf, 0.06, -0.8, -0.38, 1, 0.75, 1);
  }
  if (o.pack) {
    put(body, rboxG(0.42, 0.48, 0.22, 0.08), o.pack, 0, 1.13, 0.27); put(body, rboxG(0.4, 0.15, 0.24, 0.07), o.packTop, 0, 1.39, 0.26);
    put(body, rboxG(0.24, 0.2, 0.08, 0.035), dark(o.pack, 0.88), 0, 1.03, 0.39);
    put(body, cylG(0.07, 0.07, 0.44, 12), 0x8a7a52, 0, 1.5, 0.28).rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) { put(body, rboxG(0.06, 0.5, 0.03, 0.012), dark(o.pack, 0.8), s * 0.17, 1.14, -0.172); }
  }
  for (const m of body.children) if (m.isMesh && m.userData.head) { m.position.y = 1.4 + (m.position.y - 1.4) * 1.16; m.position.x *= 1.16; m.position.z *= 1.16; m.scale.multiplyScalar(1.16); }
  bakeLimb(body); legs.forEach(bakeLimb); arms.forEach(bakeLimb);
  return { root, body, legs, arms };
}

// ---------- the sky: gradient, a sun or moon, clouds, stars, far hills or a city ----------
function cloudTex() {
  const W = 1024, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const puff = (x, y, r, v, a) => { for (const ox of [-W, 0, W]) { if (x + ox < -r || x + ox > W + r) continue; const q = g.createRadialGradient(x + ox, y, r * 0.35, x + ox, y, r); q.addColorStop(0, `rgba(${v},${v},${v},${a})`); q.addColorStop(1, `rgba(${v},${v},${v},0)`); g.fillStyle = q; g.beginPath(); g.arc(x + ox, y, r, 0, 7); g.fill(); } };
  const rows = [[H * 0.9, 9, 0.42], [H * 0.72, 6, 0.75], [H * 0.46, 4, 0.95], [H * 0.2, 3, 1.05]];
  for (const [y0, n, k] of rows) for (let i = 0; i < n; i++) {
    const x = ((i + rnd() * 0.7) / n) * W, y = y0 + (rnd() - 0.5) * 40 * k, w = (70 + rnd() * 70) * k, m = 9;
    const L = [];
    for (let j = 0; j < m; j++) { const t = (j / (m - 1)) * 2 - 1; L.push([x + t * w, y - (1 - t * t) * 26 * k * (0.6 + rnd() * 0.7), (16 + (1 - t * t) * 24 * (0.7 + rnd() * 0.5)) * k]); }
    for (const [a, b, r] of L) puff(a, b + r * 0.28, r * 1.05, 198, 0.75);
    for (const [a, b, r] of L) puff(a, b - r * 0.12, r * 0.95, 255, 0.9);
    g.globalCompositeOperation = 'destination-out';   // flat bottoms
    const q = g.createLinearGradient(0, y + 6 * k, 0, y + 24 * k); q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(1, 'rgba(0,0,0,1)');
    g.fillStyle = q; for (const ox of [-W, 0, W]) g.fillRect(x - w * 1.5 + ox, y + 6 * k, w * 3, 46 * k);
    g.globalCompositeOperation = 'source-over';
  }
  const t = new THREE.CanvasTexture(cv);
  t.premultiplyAlpha = true; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping;
  return t;
}
export function makeSky() {
  const u = {
    uTop: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uHill: { value: new THREE.Color() }, uSun: { value: new THREE.Color() }, uCloud: { value: new THREE.Color(0xffffff) },
    uSunP: { value: new THREE.Vector3(0.2, 0.2, 0.05) },   // azimuth, elevation, size (radians)
    uK: { value: new THREE.Vector4(1, 0, 1, 0) },   // clouds, stars, hill height, city
    uGlow: { value: 1 }, uT: { value: 0 }, uTex: { value: cloudTex() },
  };
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.ShaderMaterial({
    uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vD;
      void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * mat3(modelMatrix) * position, 1.0); gl_Position = vec4(p.xy, p.w * 0.99999, p.w); }`,
    fragmentShader: `precision highp float;
      varying vec3 vD; uniform vec3 uTop, uFog, uHill, uSun, uCloud, uSunP; uniform vec4 uK; uniform float uGlow, uT; uniform sampler2D uTex;
      float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vD);
        float y = asin(clamp(d.y, -1.0, 1.0)), az = atan(d.x, -d.z);
        vec3 c = mix(uFog, uTop, 1.0 - exp(-max(y + 0.02, 0.0) * 3.4));
        // the sun stands at the same place of every quarter, so each stretch of road has it in view
        float q = mod(az - uSunP.x + 0.7853982, 1.5707963) - 0.7853982;
        float r = length(vec2(q * cos(y), y - uSunP.y));
        if (uK.y > 0.01) {
          vec2 gr = vec2(az * 28.0, y * 28.0), id = floor(gr);
          float s = h2(id); vec2 o = vec2(h2(id + 7.0), h2(id + 13.0)) * 0.7 + 0.15;
          c += uK.y * step(0.62, s) * smoothstep(0.09 * s, 0.0, length(fract(gr) - o)) * (0.65 + 0.35 * sin(uT * 2.0 + s * 90.0)) * smoothstep(0.03, 0.3, y);
        }
        c += uSun * uGlow * (0.42 * exp(-r * 5.0) + 0.3 * exp(-r * 16.0));
        float disc = smoothstep(uSunP.z, uSunP.z - 0.004, r);
        float spots = uK.y * 0.16 * (smoothstep(0.013, 0.009, length(vec2(q - 0.010, y - uSunP.y - 0.008))) + smoothstep(0.009, 0.005, length(vec2(q + 0.013, y - uSunP.y + 0.010))));
        c = mix(c, min(uSun * 1.25 + 0.12, 1.0) * (1.0 - spots), disc);
        if (y > 0.0 && uK.x > 0.01) {
          vec4 t = texture2D(uTex, vec2(az / 6.2831853 * 2.0 + uT * 0.0016, clamp(y * 1.05, 0.0, 0.995)));
          float k = uK.x * smoothstep(0.02, 0.1, y);
          c = c * (1.0 - t.a * k) + (uCloud * t.rgb + uSun * 0.25 * exp(-r * 4.0) * t.a) * k;
        }
        // far things on the horizon: two rows of hills, or a city
        float a1 = 0.012 + 0.02 * sin(az * 5.0) * sin(az * 3.0 + 1.0) + 0.012 * sin(az * 13.0 + 2.0) + 0.004 * sin(az * 41.0);
        float a2 = -0.022 + 0.014 * sin(az * 7.0 + 4.0) + 0.009 * sin(az * 17.0) + 0.003 * sin(az * 53.0);
        float b1 = floor(az * 27.0), b2 = floor(az * 19.0 + 0.5);
        float e1 = mix(a1 * uK.z + 0.018 * uK.z, 0.02 + 0.11 * h1(b1) * h1(b1 + 5.0), uK.w), e2 = mix(a2 * uK.z, -0.01 + 0.06 * h1(b2 + 40.0), uK.w);
        vec3 far1 = mix(uFog, uHill, 0.34), far2 = mix(uFog, uHill, 0.62);
        c = mix(c, mix(uFog, far1, smoothstep(-0.05, 0.05, y)), smoothstep(e1 + 0.0012, e1 - 0.0012, y));
        c = mix(c, mix(uFog, far2, smoothstep(-0.075, 0.0, y)), smoothstep(e2 + 0.0012, e2 - 0.0012, y));
        if (uK.y > 0.01 && y < e2) { vec2 id = floor(vec2(az * 190.0, y * 190.0)); c += uK.y * vec3(1.0, 0.72, 0.35) * step(0.965, h2(id)) * 0.7 * smoothstep(-0.06, -0.03, y); }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false; m.renderOrder = 5;   // after the solid things: only what they leave open is drawn
  return { mesh: m, u };
}

// ---------- particles: dust, coin sparks, splashes ----------
export function makeFx(n = 180) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), col = new Float32Array(n * 4), size = new Float32Array(n), P = [];
  for (let i = 0; i < n; i++) P.push({ l: 0, t: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 0, gr: 0, g: 0, a: 1, on: false });
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aC', new THREE.BufferAttribute(col, 4)); g.setAttribute('aS', new THREE.BufferAttribute(size, 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uH: { value: 800 } },
    vertexShader: `attribute vec4 aC; attribute float aS; varying vec4 vC; uniform float uH;
      void main() { vC = aC; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); mvPosition.xyz -= viewMatrix[1].xyz * (${BEND.toFixed(6)} * mvPosition.z * mvPosition.z); gl_Position = projectionMatrix * mvPosition; gl_PointSize = aS * uH * projectionMatrix[1][1] / max(0.5, -mvPosition.z); vC.a *= smoothstep(3.0, 6.0, -mvPosition.z); }`,
    fragmentShader: `varying vec4 vC;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float a = vC.a * smoothstep(1.0, 0.35, r); if (a < 0.01) discard; gl_FragColor = vec4(vC.rgb, a);
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false; m.renderOrder = 8;
  let k = 0;
  const cc = new THREE.Color();
  const one = (x, y, z, vx, vy, vz, o) => {
    const i = k; k = (k + 1) % n;
    const p = P[i]; Object.assign(p, { l: o.t, t: o.t, x, y, z, vx, vy, vz, s: o.s, gr: o.gr || 0, g: o.g || 0, a: o.a || 1, on: true });
    cc.set(o.c); col[i * 4] = cc.r; col[i * 4 + 1] = cc.g; col[i * 4 + 2] = cc.b;
  };
  return {
    mesh: m, one,
    burst(p, num, o) { for (let i = 0; i < num; i++) { const a = rnd() * 6.28, v = o.v * (0.5 + rnd() * 0.7); one(p.x, p.y + (o.y || 0), p.z, Math.cos(a) * v, o.up * (0.5 + rnd() * 0.8), Math.sin(a) * v, Object.assign({}, o, { c: Array.isArray(o.c) ? o.c[i % o.c.length] : o.c })); } },
    clear() { for (const p of P) p.l = 0; },
    tick(dt) {
      for (let i = 0; i < n; i++) {
        const p = P[i];
        if (!p.on) continue;
        p.l -= dt;
        if (p.l <= 0) { p.on = false; col[i * 4 + 3] = 0; size[i] = 0; continue; }
        p.vy -= p.g * dt; p.x += p.vx * dt; p.y = Math.max(0.03, p.y + p.vy * dt); p.z += p.vz * dt; p.s += p.gr * dt;
        const f = p.l / p.t;
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z; col[i * 4 + 3] = p.a * Math.min(1, f * 1.8); size[i] = p.s;
      }
      g.attributes.position.needsUpdate = g.attributes.aC.needsUpdate = g.attributes.aS.needsUpdate = true;
    },
  };
}
