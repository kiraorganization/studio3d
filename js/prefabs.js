import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';

export const PALETTE = ['#8b5cf6','#a855f7','#c084fc','#6d28d9','#22d3ee','#f472b6','#fbbf24','#34d399','#e2e8f0','#64748b'];

/* ---------- primitive geometries ---------- */
const GEOMS = {
  box:      p => new THREE.BoxGeometry(p.w, p.h, p.d, 1, 1, 1),
  sphere:   p => new THREE.SphereGeometry(p.r, 32, 20),
  cylinder: p => new THREE.CylinderGeometry(p.rt, p.rb, p.h, 28, 1),
  cone:     p => new THREE.ConeGeometry(p.r, p.h, 28, 1),
  plane:    p => new THREE.PlaneGeometry(p.w, p.h, 1, 1),
  torus:    p => new THREE.TorusGeometry(p.r, p.t, 16, 40)
};

export function makeGeometry(desc) {
  if (desc.kind === 'prefabPart') return partGeometry(desc.prefab, desc.part);
  const fn = GEOMS[desc.kind];
  return fn ? fn(desc.params || {}) : new THREE.BoxGeometry(1, 1, 1);
}

/* deterministic pseudo random so prefabs look the same every time */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const mat4 = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z),
  new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
  new THREE.Vector3(1, 1, 1));

function merge(parts) {
  const geos = parts.map(p => {
    const g = p.geo.clone();
    g.applyMatrix4(p.m || new THREE.Matrix4());
    return g;
  });
  const merged = mergeGeometries(geos, false);
  geos.forEach(g => g.dispose());
  return merged;
}

/* ---------- prefab part geometry factories ---------- */
const PART_GEO = {
  /* city */
  'city:base': () => new THREE.BoxGeometry(9.4, 0.5, 9.4),
  'city:roads': () => merge([
    { geo: new THREE.BoxGeometry(9.0, 0.06, 0.55), m: mat4(0, 0.28, -1.6) },
    { geo: new THREE.BoxGeometry(0.55, 0.06, 9.0), m: mat4(1.6, 0.28, 0) },
    { geo: new THREE.BoxGeometry(9.0, 0.06, 0.4),  m: mat4(0, 0.28, 3.0) }
  ]),
  'city:buildings': () => {
    const r = rng(20261225);
    const parts = [];
    const spots = [];
    for (let ix = -3; ix <= 3; ix++) {
      for (let iz = -3; iz <= 3; iz++) {
        if (Math.abs(ix) < 1 && Math.abs(iz) < 1) continue;
        if (ix === 1 || iz === -1) continue; // road gaps
        spots.push([ix * 1.22, iz * 1.22]);
      }
    }
    spots.forEach(([x, z]) => {
      const h = 0.7 + r() * 2.6;
      const w = 0.55 + r() * 0.35;
      const d = 0.55 + r() * 0.35;
      parts.push({ geo: new THREE.BoxGeometry(w, h, d), m: mat4(x, 0.25 + h / 2, z) });
      if (r() > 0.62) {
        const h2 = h * (0.25 + r() * 0.3);
        parts.push({ geo: new THREE.BoxGeometry(w * 0.55, h2, d * 0.55), m: mat4(x, 0.25 + h + h2 / 2, z) });
      }
    });
    return merge(parts);
  },
  'city:neon': () => {
    const r = rng(771);
    const parts = [];
    for (let i = 0; i < 26; i++) {
      const x = (r() - 0.5) * 8.2, z = (r() - 0.5) * 8.2, y = 0.6 + r() * 2.4;
      parts.push({ geo: new THREE.BoxGeometry(0.5 + r() * 0.5, 0.045, 0.045), m: mat4(x, y, z) });
    }
    return merge(parts);
  },
  /* tower */
  'tower:body': () => {
    const parts = [];
    let y = 0, r0 = 1.15;
    for (let i = 0; i < 6; i++) {
      const h = 0.62, r1 = r0 * 0.88;
      parts.push({ geo: new THREE.CylinderGeometry(r1, r0, h, 26), m: mat4(0, y + h / 2, 0) });
      y += h; r0 = r1;
    }
    parts.push({ geo: new THREE.ConeGeometry(r0 * 1.35, 0.9, 26), m: mat4(0, y + 0.45, 0) });
    return merge(parts);
  },
  'tower:rings': () => {
    const parts = [];
    for (let i = 0; i < 4; i++) {
      const rr = 1.16 * Math.pow(0.88, i * 1.5) + 0.03;
      parts.push({ geo: new THREE.TorusGeometry(rr, 0.035, 8, 34), m: mat4(0, 0.34 + i * 0.9, 0, Math.PI / 2, 0, 0) });
    }
    return merge(parts);
  },
  'tower:antenna': () => merge([
    { geo: new THREE.CylinderGeometry(0.045, 0.055, 1.5, 10), m: mat4(0, 4.6, 0) },
    { geo: new THREE.SphereGeometry(0.11, 14, 10), m: mat4(0, 5.4, 0) }
  ]),
  /* gate */
  'gate:base': () => merge([
    { geo: new THREE.BoxGeometry(4.6, 0.34, 2.2), m: mat4(0, 0.17, 0) }
  ]),
  'gate:pillars': () => merge([
    { geo: new THREE.BoxGeometry(0.72, 3.2, 0.72), m: mat4(-1.55, 1.6 + 0.34, 0) },
    { geo: new THREE.BoxGeometry(0.72, 3.2, 0.72), m: mat4(1.55, 1.6 + 0.34, 0) },
    { geo: new THREE.BoxGeometry(1.05, 0.3, 1.05), m: mat4(-1.55, 0.34 + 3.35, 0) },
    { geo: new THREE.BoxGeometry(1.05, 0.3, 1.05), m: mat4(1.55, 0.34 + 3.35, 0) }
  ]),
  'gate:arch': () => merge([
    { geo: new THREE.TorusGeometry(1.55, 0.26, 12, 26, Math.PI), m: mat4(0, 3.69, 0) }
  ])
};

export function partGeometry(prefab, part) {
  const key = prefab + ':' + part;
  const fn = PART_GEO[key];
  if (!fn) return new THREE.BoxGeometry(0.4, 0.4, 0.4);
  const g = fn();
  g.computeVertexNormals();
  return g;
}

/* ---------- materials ---------- */
export function baseMaterial(color = '#8b5cf6', extra = {}) {
  return new THREE.MeshStandardMaterial(Object.assign({
    color, metalness: 0.28, roughness: 0.42, flatShading: false,
    transparent: false, opacity: 1
  }, extra));
}

function partMesh(prefab, part, name, matOpts) {
  const geo = partGeometry(prefab, part);
  const mesh = new THREE.Mesh(geo, baseMaterial(matOpts.color, matOpts.extra || {}));
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { prefab, part, geoDesc: { kind: 'prefabPart', prefab, part } };
  return mesh;
}

function group(name, asset, children) {
  const g = new THREE.Group();
  g.name = name;
  g.userData = { asset };
  children.forEach(c => g.add(c));
  return g;
}

/* ---------- asset library ---------- */
export const ASSETS = [
  { id: 'box', name: 'مكعب', badge: 'أساسي', cat: 'primitive',
    geo: { kind: 'box', params: { w: 1, h: 1, d: 1 } }, color: '#8b5cf6' },
  { id: 'sphere', name: 'كرة', badge: 'أساسي', cat: 'primitive',
    geo: { kind: 'sphere', params: { r: 0.6 } }, color: '#a855f7' },
  { id: 'cylinder', name: 'أسطوانة', badge: 'أساسي', cat: 'primitive',
    geo: { kind: 'cylinder', params: { rt: 0.5, rb: 0.5, h: 1.2 } }, color: '#c084fc' },
  { id: 'cone', name: 'مخروط', badge: 'أساسي', cat: 'primitive',
    geo: { kind: 'cone', params: { r: 0.6, h: 1.2 } }, color: '#6d28d9' },
  { id: 'plane', name: 'مستوى', badge: 'أساسي', cat: 'primitive',
    geo: { kind: 'plane', params: { w: 2.4, h: 2.4 } }, color: '#475569', rot: [-Math.PI / 2, 0, 0] },
  { id: 'torus', name: 'طارة', badge: 'أساسي', cat: 'primitive',
    geo: { kind: 'torus', params: { r: 0.55, t: 0.18 } }, color: '#f472b6' },

  { id: 'city', name: 'مدينة صغيرة', badge: 'مركّب', cat: 'prefab',
    parts: [
      ['base', 'القاعدة', { color: '#241d3a' }],
      ['roads', 'الشوارع', { color: '#3a3158' }],
      ['buildings', 'المباني', { color: '#3d3163', extra: { metalness: 0.35, roughness: 0.45 } }],
      ['neon', 'النيون', { color: '#a855f7', extra: { emissive: new THREE.Color('#a855f7'), emissiveIntensity: 1.6, metalness: 0.1, roughness: 0.5 } }]
    ] },
  { id: 'tower', name: 'برج', badge: 'مركّب', cat: 'prefab',
    parts: [
      ['body', 'الجسم', { color: '#463a72', extra: { metalness: 0.45, roughness: 0.35 } }],
      ['rings', 'الحلقات', { color: '#c084fc', extra: { emissive: new THREE.Color('#7c3aed'), emissiveIntensity: 1.3 } }],
      ['antenna', 'الهوائي', { color: '#e9d5ff', extra: { metalness: 0.9, roughness: 0.2 } }]
    ] },
  { id: 'gate', name: 'بوابة', badge: 'مركّب', cat: 'prefab',
    parts: [
      ['base', 'القاعدة', { color: '#241d3a' }],
      ['pillars', 'العمودان', { color: '#3a2f5e', extra: { metalness: 0.3, roughness: 0.5 } }],
      ['arch', 'القوس', { color: '#8b5cf6', extra: { emissive: new THREE.Color('#6d28d9'), emissiveIntensity: 1.1 } }]
    ] }
];

export const ASSET_MAP = Object.fromEntries(ASSETS.map(a => [a.id, a]));

export function buildAsset(id, nameOverride) {
  const a = ASSET_MAP[id];
  if (!a) return null;
  if (a.cat === 'primitive') {
    const geo = makeGeometry(a.geo);
    const mesh = new THREE.Mesh(geo, baseMaterial(a.color));
    mesh.name = nameOverride || a.name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { asset: id, geoDesc: a.geo };
    if (a.rot) mesh.rotation.set(a.rot[0], a.rot[1], a.rot[2]);
    return mesh;
  }
  const children = a.parts.map(([key, label, opts]) => partMesh(id, key, label, opts));
  const g = group(nameOverride || a.name, id, children);
  return g;
}
