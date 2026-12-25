import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { TransformControls } from '../vendor/TransformControls.js';
import { buildAsset, makeGeometry, baseMaterial, ASSET_MAP } from './prefabs.js';

const bus = new EventTarget();
export const on = (t, fn) => bus.addEventListener(t, e => fn(e.detail));
export const emit = (t, d) => bus.dispatchEvent(new CustomEvent(t, { detail: d }));

let uid = 1;
const nextId = () => 'o' + (uid++).toString(36);

export const app = {
  scene: null, camera: null, renderer: null, controls: null, transform: null,
  world: null, grid: null, ground: null, boxHelper: null,
  selection: null, mode: 'select', playing: false, muted: false, sim: true,
  history: [], future: [], dirty: false, cameraSpeed: 1.5
};

/* ---------------- setup ---------------- */
export function initEngine(canvas, viewportEl) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;
  app.renderer = renderer;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x07060b, 26, 78);
  app.scene = scene;

  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 500);
  camera.position.set(7.2, 5.6, 9.4);
  app.camera = camera;

  const hemi = new THREE.HemisphereLight(0xc9b5ff, 0x191325, 1.35);
  scene.add(new THREE.AmbientLight(0x6d5aa8, 0.35));
  scene.add(hemi);
  const dir = new THREE.DirectionalLight(0xfff4ff, 2.6);
  dir.position.set(7, 12, 7);
  dir.castShadow = true;
  dir.shadow.mapSize.set(1024, 1024);
  dir.shadow.camera.left = -14; dir.shadow.camera.right = 14;
  dir.shadow.camera.top = 14; dir.shadow.camera.bottom = -14;
  dir.shadow.camera.far = 45;
  dir.shadow.bias = -0.0008;
  scene.add(dir);
  app.sun = dir;
  const rim = new THREE.PointLight(0x8b5cf6, 70, 45, 2);
  rim.position.set(-7, 5, -7);
  scene.add(rim);
  const rim2 = new THREE.PointLight(0x22d3ee, 26, 34, 2);
  rim2.position.set(8, 3, -6);
  scene.add(rim2);

  const world = new THREE.Group();
  world.name = 'العالم';
  scene.add(world);
  app.world = world;

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(26, 64),
    new THREE.MeshStandardMaterial({ color: 0x14101f, roughness: 0.9, metalness: 0.2 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.002;
  ground.receiveShadow = true;
  ground.name = 'أرضية';
  scene.add(ground);
  app.ground = ground;

  const grid = new THREE.GridHelper(40, 40, 0x7c3aed, 0x2a2145);
  grid.material.opacity = 0.5;
  grid.material.transparent = true;
  grid.position.y = 0.001;
  scene.add(grid);
  app.grid = grid;

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 1.2;
  controls.maxDistance = 60;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.target.set(0, 0.8, 0);
  app.controls = controls;

  const transform = new TransformControls(camera, renderer.domElement);
  transform.setSize(0.85);
  transform.addEventListener('dragging-changed', e => {
    controls.enabled = !e.value;
    if (!e.value) { commit(); emit('transform-end'); }
  });
  transform.addEventListener('objectChange', () => { updateHelper(); emit('transform'); });
  scene.add(transform);
  app.transform = transform;

  const boxHelper = new THREE.BoxHelper(new THREE.Object3D(), 0xa855f7);
  boxHelper.visible = false;
  boxHelper.material.depthTest = false;
  boxHelper.material.transparent = true;
  boxHelper.material.opacity = 0.9;
  scene.add(boxHelper);
  app.boxHelper = boxHelper;

  bindPointer(renderer.domElement);
  resize();
  new ResizeObserver(resize).observe(viewportEl);
  window.addEventListener('resize', resize);

  let last = performance.now(), frames = 0, acc = 0;
  const loop = () => {
    const now = performance.now();
    const dt = now - last; last = now;
    acc += dt; frames++;
    if (acc > 500) { app.fps = Math.round(frames * 1000 / acc); frames = 0; acc = 0; emit('fps', app.fps); }
    if (app.sim) {
      const t = now * 0.001;
      app.sun.position.x = Math.cos(t * 0.22) * 9;
      app.sun.position.z = Math.sin(t * 0.22) * 9;
      app.world.rotation.y = 0;
    }
    controls.update();
    if (app.boxHelper.visible && app.selection) app.boxHelper.setFromObject(app.selection);
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return app;
}

export function resize() {
  const el = app.renderer.domElement.parentElement;
  if (!el) return;
  const w = el.clientWidth, h = el.clientHeight;
  if (!w || !h) return;
  app.renderer.setSize(w, h, false);
  app.camera.aspect = w / h;
  app.camera.updateProjectionMatrix();
}

/* ---------------- picking ---------------- */
function bindPointer(dom) {
  let down = null;
  dom.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
  dom.addEventListener('pointerup', e => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 5) return;
    if (app.transform && app.transform.dragging) return;
    if (e.button !== 0) return;
    const hit = pick(e);
    select(hit);
  });
}

function pick(e) {
  const rect = app.renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
  const ray = new THREE.Raycaster();
  ray.setFromCamera(ndc, app.camera);
  const hits = ray.intersectObjects(app.world.children, true);
  if (!hits.length) return null;
  let o = hits[0].object;
  while (o && o.parent !== app.world) o = o.parent;
  return o || null;
}

/* ---------------- selection ---------------- */
export function select(obj) {
  app.selection = obj || null;
  if (obj) {
    app.boxHelper.setFromObject(obj);
    app.boxHelper.visible = true;
    const locked = !!obj.userData.locked;
    if (app.mode !== 'select' && !locked && !app.playing) app.transform.attach(obj);
    else app.transform.detach();
    if (locked) emit('locked-select', obj);
  } else {
    app.boxHelper.visible = false;
    app.transform.detach();
  }
  emit('selection', obj || null);
}

export function setMode(mode) {
  app.mode = mode;
  if (mode === 'select') app.transform.detach();
  else if (app.selection && !app.selection.userData.locked) app.transform.attach(app.selection);
  if (mode !== 'select') app.transform.setMode(mode);
  emit('mode', mode);
}

export function setSpace(space) {
  app.transform.setSpace(space);
  emit('space', space);
}

export function updateHelper() {
  if (app.selection) app.boxHelper.setFromObject(app.selection);
}

/* ---------------- object ops ---------------- */
export function uniqueName(base) {
  const names = new Set();
  app.world.traverse(o => { if (o !== app.world) names.add(o.name); });
  if (!names.has(base)) return base;
  let i = 2;
  while (names.has(base + ' ' + i)) i++;
  return base + ' ' + i;
}

export function addAsset(assetId, opts = {}) {
  const obj = buildAsset(assetId);
  if (!obj) return null;
  obj.name = uniqueName(opts.name || obj.name);
  obj.userData.id = nextId();
  if (opts.position) obj.position.fromArray(opts.position);
  else {
    const t = app.controls.target;
    obj.position.set(Math.round(t.x * 2) / 2, 0, Math.round(t.z * 2) / 2);
  }
  (opts.parent || app.world).add(obj);
  commit();
  select(obj);
  emit('scene', { type: 'add', obj });
  return obj;
}

export function addObject(obj, opts = {}) {
  obj.userData.id = obj.userData.id || nextId();
  (opts.parent || app.world).add(obj);
  if (!opts.silent) { commit(); emit('scene', { type: 'add', obj }); }
  return obj;
}

export function removeObject(obj) {
  if (!obj || obj === app.world) return;
  const parent = obj.parent;
  if (app.selection === obj || (app.selection && isDescendant(app.selection, obj))) select(null);
  obj.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  parent.remove(obj);
  commit();
  emit('scene', { type: 'remove' });
}

export function duplicateObject(obj) {
  if (!obj) return null;
  const clone = cloneObject(obj);
  clone.name = uniqueName(obj.name + ' نسخة');
  clone.position.x += 0.9;
  obj.parent.add(clone);
  commit();
  select(clone);
  emit('scene', { type: 'add', obj: clone });
  return clone;
}

export function isDescendant(node, ancestor) {
  let p = node.parent;
  while (p) { if (p === ancestor) return true; p = p.parent; }
  return false;
}

export function setParent(child, parent) {
  if (!child || !parent || child === parent) return false;
  if (isDescendant(parent, child)) return false;
  const worldPos = new THREE.Vector3(), worldQuat = new THREE.Quaternion(), worldScale = new THREE.Vector3();
  child.updateWorldMatrix(true, false);
  child.matrixWorld.decompose(worldPos, worldQuat, worldScale);
  parent.add(child);
  parent.updateWorldMatrix(true, false);
  const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const local = new THREE.Matrix4().compose(worldPos, worldQuat, worldScale).premultiply(inv);
  local.decompose(child.position, child.quaternion, child.scale);
  commit();
  emit('scene', { type: 'reparent' });
  return true;
}

export function cloneObject(src) {
  const node = serializeNode(src);
  return deserializeNode(node);
}

/* ---------------- serialization ---------------- */
function serializeMaterial(m) {
  if (!m) return null;
  return {
    color: '#' + m.color.getHexString(),
    metalness: m.metalness, roughness: m.roughness,
    opacity: m.opacity, transparent: m.transparent,
    flatShading: m.flatShading, wireframe: m.wireframe,
    emissive: '#' + m.emissive.getHexString(),
    emissiveIntensity: m.emissiveIntensity,
    side: m.side, shadowSide: null
  };
}

function serializeNode(o) {
  const node = {
    id: o.userData.id || nextId(),
    name: o.name,
    type: o.type,
    visible: o.visible,
    locked: !!o.userData.locked,
    asset: o.userData.asset || null,
    geoDesc: o.userData.geoDesc || null,
    position: o.position.toArray(),
    rotation: [o.rotation.x, o.rotation.y, o.rotation.z],
    scale: o.scale.toArray(),
    material: o.material ? serializeMaterial(o.material) : null,
    children: []
  };
  if (o.type === 'Group') { node.position = o.position.toArray(); }
  o.children.forEach(c => {
    if (c.isMesh || c.isGroup) node.children.push(serializeNode(c));
  });
  return node;
}

export function serialize() {
  return {
    app: 'kira-studio-3d', version: 1,
    sceneId: app.sceneId || '85304797885261',
    camera: { pos: app.camera.position.toArray(), target: app.controls.target.toArray() },
    objects: app.world.children.map(serializeNode)
  };
}

export function deserializeNode(node) {
  let o;
  if (node.type === 'Group' || (node.children && node.children.length && !node.material)) {
    o = new THREE.Group();
  } else {
    const geo = node.geoDesc ? makeGeometry(node.geoDesc) : new THREE.BoxGeometry(1, 1, 1);
    const m = node.material || {};
    o = new THREE.Mesh(geo, baseMaterial(m.color || '#8b5cf6', {
      metalness: m.metalness ?? 0.28, roughness: m.roughness ?? 0.42,
      transparent: !!m.transparent, opacity: m.opacity ?? 1,
      flatShading: !!m.flatShading, wireframe: !!m.wireframe,
      emissive: new THREE.Color(m.emissive || '#000000'),
      emissiveIntensity: m.emissiveIntensity ?? 1
    }));
    o.castShadow = true; o.receiveShadow = true;
  }
  o.name = node.name || 'عنصر';
  o.userData = { id: node.id || nextId(), locked: !!node.locked, asset: node.asset, geoDesc: node.geoDesc };
  o.position.fromArray(node.position || [0, 0, 0]);
  o.rotation.set(...(node.rotation || [0, 0, 0]));
  o.scale.fromArray(node.scale || [1, 1, 1]);
  o.visible = node.visible !== false;
  (node.children || []).forEach(c => o.add(deserializeNode(c)));
  return o;
}

export function deserialize(json) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  select(null);
  while (app.world.children.length) {
    const c = app.world.children.pop();
    c.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }
  (data.objects || []).forEach(n => app.world.add(deserializeNode(n)));
  if (data.camera) {
    app.camera.position.fromArray(data.camera.pos);
    app.controls.target.fromArray(data.camera.target);
  }
  emit('scene', { type: 'load' });
  emit('selection', null);
}

/* ---------------- history ---------------- */
export function commit() {
  const snap = JSON.stringify(serialize());
  if (app.history[app.history.length - 1] !== snap) {
    app.history.push(snap);
    if (app.history.length > 40) app.history.shift();
  }
  app.future.length = 0;
  app.dirty = true;
  emit('history');
  emit('changed');
}

export function undo() {
  if (app.history.length < 2) return false;
  const cur = app.history.pop();
  app.future.push(cur);
  const prev = app.history[app.history.length - 1];
  deserialize(prev);
  emit('history'); emit('changed');
  return true;
}

export function redo() {
  if (!app.future.length) return false;
  const next = app.future.pop();
  app.history.push(next);
  deserialize(next);
  emit('history'); emit('changed');
  return true;
}

export function snapshotNow() {
  const snap = JSON.stringify(serialize());
  if (!app.history.length) app.history.push(snap);
}

/* ---------------- view helpers ---------------- */
export function focusObject(obj) {
  const target = obj || app.world;
  const box = new THREE.Box3().setFromObject(target);
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  const dist = Math.max(2.2, size * 1.25);
  const dirV = new THREE.Vector3().subVectors(app.camera.position, app.controls.target).normalize();
  app.controls.target.copy(center);
  app.camera.position.copy(center).addScaledVector(dirV, dist);
  app.controls.update();
}

export function resetCamera() {
  app.camera.position.set(7.2, 5.6, 9.4);
  app.controls.target.set(0, 0.8, 0);
  app.controls.update();
}

export function setCameraSpeed(v) {
  app.cameraSpeed = v;
  app.controls.zoomSpeed = v;
  app.controls.rotateSpeed = 0.9 * v;
  app.controls.panSpeed = 0.9 * v;
}

export function setPlaying(on) {
  app.playing = !!on;
  document.body.classList.toggle('playing', app.playing);
  if (app.playing) { app.transform.detach(); app.boxHelper.visible = false; }
  else {
    if (app.selection && app.mode !== 'select') app.transform.attach(app.selection);
    if (app.selection) { app.boxHelper.setFromObject(app.selection); app.boxHelper.visible = true; }
  }
  setTimeout(resize, 60);
  emit('playing', app.playing);
}

export function screenshot(name = 'kira-scene.png') {
  const r = app.renderer;
  r.render(app.scene, app.camera);
  const url = r.domElement.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  return url;
}

export function stats() {
  const i = app.renderer.info;
  let objects = 0, meshes = 0;
  app.world.traverse(o => { if (o !== app.world) objects++; if (o.isMesh) meshes++; });
  return {
    calls: i.render.calls, triangles: i.render.triangles,
    geometries: i.memory.geometries, textures: i.memory.textures,
    objects, meshes, fps: app.fps || 0
  };
}

export function clearScene() {
  select(null);
  while (app.world.children.length) {
    const c = app.world.children.pop();
    c.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }
  commit();
  emit('scene', { type: 'clear' });
}
