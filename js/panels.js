import * as THREE from 'three';
import { ASSETS, ASSET_MAP, buildAsset } from './prefabs.js';
import {
  app, on, emit, select, addAsset, removeObject, duplicateObject, setParent,
  focusObject, serialize, deserialize, clearScene, screenshot, stats, commit,
  uniqueName, isDescendant
} from './engine.js';

const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
const icon = (id, cls = 'ic') => `<svg class="${cls}"><use href="#${id}"/></svg>`;

/* ================= console log ================= */
export function log(text, cls = '') {
  const out = $('#consoleOut');
  if (!out) return;
  const line = el('div', 'ln ' + cls);
  const t = new Date().toLocaleTimeString('en-GB', { hour12: false });
  line.textContent = `[${t}] ${text}`;
  out.appendChild(line);
  while (out.children.length > 400) out.removeChild(out.firstChild);
  out.scrollTop = out.scrollHeight;
}

/* ================= thumbnails ================= */
let thumbRenderer = null;
function thumbCanvas() {
  if (!thumbRenderer) {
    thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    thumbRenderer.setSize(148, 92, false);
    thumbRenderer.setPixelRatio(1);
  }
  return thumbRenderer;
}
const thumbCache = new Map();
export function assetThumb(id) {
  if (thumbCache.has(id)) return thumbCache.get(id);
  const r = thumbCanvas();
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xc4b5fd, 0x0a0812, 1.4));
  const d = new THREE.DirectionalLight(0xffffff, 2.4);
  d.position.set(3, 5, 4); scene.add(d);
  const obj = buildAsset(id);
  scene.add(obj);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const cam = new THREE.PerspectiveCamera(34, 148 / 92, 0.1, 100);
  const dist = Math.max(size.x, size.y, size.z) * 1.9 + 1.1;
  cam.position.set(center.x + dist * 0.75, center.y + dist * 0.55, center.z + dist * 0.9);
  cam.lookAt(center);
  r.render(scene, cam);
  const url = r.domElement.toDataURL('image/png');
  obj.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  thumbCache.set(id, url);
  return url;
}

/* ================= hierarchy ================= */
const collapsed = new Set();
let dragId = null;

export function renderHierarchy() {
  const tree = $('#tree');
  const q = ($('#hierSearch').value || '').trim().toLowerCase();
  tree.innerHTML = '';
  const roots = app.world.children;
  if (!roots.length) {
    tree.appendChild(el('div', 'row', `<span class="row-name" style="color:#6f6889;padding-left:10px">لا يوجد عناصر بعد</span>`));
    return;
  }
  const walk = (obj, depth) => {
    const kids = obj.children.filter(c => c.isMesh || c.isGroup);
    const match = !q || obj.name.toLowerCase().includes(q) || kids.some(k => k.name.toLowerCase().includes(q));
    if (!match && q) {
      // still recurse to find deep matches
      kids.forEach(k => walk(k, depth + 1));
      return;
    }
    const row = el('div', 'row');
    row.style.paddingLeft = (6 + depth * 13) + 'px';
    row.dataset.id = obj.userData.id || '';
    if (obj === app.selection) row.classList.add('sel');
    if (obj.userData.locked) row.classList.add('locked');
    if (!obj.visible) row.classList.add('hidden-obj');
    if (depth === 0) row.classList.add('root');
    const hasKids = kids.length > 0;
    const isOpen = !collapsed.has(obj.userData.id);
    row.innerHTML =
      `<span class="row-caret ${hasKids ? '' : 'empty'}">${hasKids ? icon(isOpen ? 'i-caret' : 'i-tri-right') : ''}</span>` +
      `<span class="row-eye" title="إظهار/إخفاء">${icon(obj.visible ? 'i-eye' : 'i-eye-off')}</span>` +
      `<span class="row-ico">${icon(obj.isGroup ? 'i-folder' : 'i-cube')}</span>` +
      `<span class="row-name">${escapeHtml(obj.name)}</span>` +
      `<span class="row-lock" title="قفل">${icon(obj.userData.locked ? 'i-lock' : 'i-unlock')}</span>`;
    row.draggable = true;
    row.addEventListener('click', e => {
      if (e.target.closest('.row-eye') || e.target.closest('.row-lock') || e.target.closest('.row-caret')) return;
      select(obj);
      app.transform.setMode(app.mode === 'select' ? 'select' : app.mode);
    });
    row.querySelector('.row-caret').addEventListener('click', e => {
      e.stopPropagation();
      if (!hasKids) return;
      const id = obj.userData.id;
      if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id);
      renderHierarchy();
    });
    row.querySelector('.row-eye').addEventListener('click', e => {
      e.stopPropagation();
      obj.visible = !obj.visible;
      commit(); renderHierarchy();
    });
    row.querySelector('.row-lock').addEventListener('click', e => {
      e.stopPropagation();
      obj.userData.locked = !obj.userData.locked;
      if (obj.userData.locked && app.selection === obj) app.transform.detach();
      else if (app.selection === obj && app.mode !== 'select') app.transform.attach(obj);
      commit(); renderHierarchy();
    });
    row.querySelector('.row-name').addEventListener('dblclick', e => {
      e.stopPropagation();
      startRename(row.querySelector('.row-name'), obj);
    });
    row.addEventListener('dragstart', e => { dragId = obj.userData.id; e.dataTransfer.effectAllowed = 'move'; });
    row.addEventListener('dragover', e => { e.preventDefault(); row.classList.add('drop'); });
    row.addEventListener('dragleave', () => row.classList.remove('drop'));
    row.addEventListener('drop', e => {
      e.preventDefault(); row.classList.remove('drop');
      const src = findById(dragId);
      if (!src || src === obj) return;
      if (!setParent(src, obj)) log('مش ممكن أنقل العنصر جوّه نفسه', 'err');
      else { renderHierarchy(); log(`تم نقل «${src.name}» داخل «${obj.name}»`, 'ok'); }
      dragId = null;
    });
    tree.appendChild(row);
    if (hasKids && isOpen) kids.forEach(k => walk(k, depth + 1));
  };
  roots.forEach(r => walk(r, 0));
}

function startRename(nameEl, obj) {
  const input = el('input');
  input.value = obj.name;
  nameEl.innerHTML = '';
  nameEl.appendChild(input);
  input.focus(); input.select();
  const finish = ok => {
    if (ok && input.value.trim()) obj.name = input.value.trim();
    commit(); renderHierarchy();
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
    e.stopPropagation();
  });
  input.addEventListener('blur', () => finish(true));
}

export function findById(id) {
  let found = null;
  app.world.traverse(o => { if (o.userData.id === id) found = o; });
  return found;
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

/* ================= inspector ================= */
let lastAction = 'جاهز';

export function setLastAction(t) { lastAction = t; renderInspector(); }

export function renderInspector() {
  const box = $('#inspector');
  if (!box) return;
  const scrollTop = box.scrollTop;
  box.innerHTML = '';
  const obj = app.selection;

  if (!obj) {
    box.appendChild(el('div', 'msg sys', 'اختر عنصراً من التسلسل الهرمي أو بضغطة على المشهد، وأنا أوريك خصائصه هنا: التحويل، الخامات، والعلاقات.')); 
    const s = stats();
    box.appendChild(el('div', 'msg sys', `المشهد فيه <b>${s.objects}</b> عنصر · <b>${s.calls}</b> نداء رسم · <b>${s.fps}</b> إطار/ث.`));
    box.appendChild(el('div', 'msg', 'تقدر تكتب أمر تحت زي «أضف برج» أو «لون بنفسجي» وأنا أنفذه على المشهد.'));
    box.appendChild(doneLine(lastAction));
    box.scrollTop = scrollTop;
    return;
  }

  /* --- object card --- */
  const c1 = el('div', 'msg');
  c1.appendChild(el('h4', null, `${icon(obj.isGroup ? 'i-folder' : 'i-cube')} ${escapeHtml(obj.name)}`));
  const nameRow = el('div', 'prop-row');
  nameRow.innerHTML = `<label>الاسم</label>`;
  const nameIn = el('input', 'numin'); nameIn.value = obj.name;
  nameIn.addEventListener('change', () => { obj.name = nameIn.value.trim() || obj.name; commit(); renderHierarchy(); renderInspector(); });
  nameRow.appendChild(nameIn);
  c1.appendChild(nameRow);

  const visRow = el('div', 'prop-row');
  visRow.innerHTML = `<label>الظهور</label>`;
  const seg = el('div', 'seg');
  const bShow = el('button', obj.visible ? 'on' : '', 'ظاهر');
  const bHide = el('button', obj.visible ? '' : 'on', 'مخفي');
  bShow.onclick = () => { obj.visible = true; commit(); renderHierarchy(); renderInspector(); };
  bHide.onclick = () => { obj.visible = false; commit(); renderHierarchy(); renderInspector(); };
  seg.append(bShow, bHide);
  visRow.appendChild(seg);
  const lockBtn = el('button', 'btn-sm', obj.userData.locked ? 'مقفول' : 'قفل');
  lockBtn.onclick = () => {
    obj.userData.locked = !obj.userData.locked;
    if (obj.userData.locked) app.transform.detach(); else if (app.mode !== 'select') app.transform.attach(obj);
    commit(); renderHierarchy(); renderInspector();
  };
  visRow.appendChild(lockBtn);
  c1.appendChild(visRow);

  const parentRow = el('div', 'prop-row');
  parentRow.innerHTML = `<label>الأب</label><span style="font-size:11px;color:#a49dbe">${obj.parent === app.world ? 'العالم' : escapeHtml(obj.parent.name)}</span>`;
  if (obj.parent !== app.world) {
    const up = el('button', 'btn-sm', 'فك الارتباط');
    up.style.marginLeft = 'auto';
    up.onclick = () => { setParent(obj, app.world); renderHierarchy(); renderInspector(); };
    parentRow.appendChild(up);
  }
  c1.appendChild(parentRow);
  box.appendChild(c1);

  /* --- transform card --- */
  const c2 = el('div', 'msg');
  c2.appendChild(el('h4', null, `${icon('i-move')} التحويل`));
  c2.appendChild(vecGrid('الموضع', obj.position.toArray(), v => { obj.position.set(v[0], v[1], v[2]); commit(); }));
  c2.appendChild(vecGrid('الدوران', [obj.rotation.x, obj.rotation.y, obj.rotation.z], v => {
    obj.rotation.set(v[0], v[1], v[2]); commit();
  }, true));
  c2.appendChild(vecGrid('التحجيم', obj.scale.toArray(), v => { obj.scale.set(v[0] || 0.001, v[1] || 0.001, v[2] || 0.001); commit(); }));
  const tBtns = el('div', 'prop-row');
  const bReset = el('button', 'btn-sm', 'تصفير');
  bReset.onclick = () => { obj.position.set(0, 0, 0); obj.rotation.set(0, 0, 0); obj.scale.set(1, 1, 1); commit(); renderInspector(); };
  const bDup = el('button', 'btn-sm', 'تكرار');
  bDup.onclick = () => duplicateObject(obj);
  const bDel = el('button', 'btn-sm', 'حذف');
  bDel.onclick = () => removeObject(obj);
  tBtns.append(bReset, bDup, bDel);
  c2.appendChild(tBtns);
  box.appendChild(c2);

  /* --- material card --- */
  if (obj.material && !Array.isArray(obj.material)) {
    const m = obj.material;
    const c3 = el('div', 'msg');
    c3.appendChild(el('h4', null, `${icon('i-brush')} الخامات`));
    const colorRow = el('div', 'prop-row');
    colorRow.innerHTML = `<label>اللون</label>`;
    const ci = el('input'); ci.type = 'color'; ci.value = '#' + m.color.getHexString();
    const hex = el('input', 'numin hex'); hex.value = ci.value;
    ci.oninput = () => { m.color.set(ci.value); hex.value = ci.value; commit(); };
    hex.onchange = () => { if (/^#[0-9a-f]{6}$/i.test(hex.value)) { m.color.set(hex.value); ci.value = hex.value; commit(); } };
    const wrap = el('div', 'color-row'); wrap.append(ci, hex);
    colorRow.appendChild(wrap);
    c3.appendChild(colorRow);
    c3.appendChild(slider('لمعان', 0, 1, m.metalness, v => { m.metalness = v; commit(); }));
    c3.appendChild(slider('خشونة', 0, 1, m.roughness, v => { m.roughness = v; commit(); }));
    c3.appendChild(slider('شفافية', 0, 1, m.opacity, v => { m.opacity = v; m.transparent = v < 1; commit(); }));
    const surf = el('div', 'prop-row');
    surf.innerHTML = `<label>السطح</label>`;
    const sg = el('div', 'seg');
    const presets = [['قياسي', 'std'], ['مسطح', 'flat'], ['شبكي', 'wire'], ['زجاجي', 'glass'], ['مضيء', 'glow']];
    presets.forEach(([label, key]) => {
      const b = el('button', '', label);
      b.onclick = () => { applySurface(obj, key); renderInspector(); };
      sg.appendChild(b);
    });
    surf.appendChild(sg);
    c3.appendChild(surf);
    box.appendChild(c3);
  } else if (obj.isGroup) {
    const c3 = el('div', 'msg sys', 'المجموعة دي فيها أكتر من خامة. اختار جزء من الشجرة (زي «المباني» أو «النيون») عشان تعدّل خامته.');
    box.appendChild(c3);
  }

  box.appendChild(doneLine(lastAction));
  box.scrollTop = scrollTop;
}

function doneLine(text) {
  const d = el('div', 'done-line', `${icon('i-check')}<span>${escapeHtml(text)}</span>`);
  return d;
}

function vecGrid(label, vec, setter, degrees) {
  const wrap = el('div', 'prop-row');
  wrap.innerHTML = `<label>${label}</label>`;
  const grid = el('div', 'prop-grid');
  const axes = ['x', 'y', 'z'];
  const inputs = [];
  axes.forEach((ax, i) => {
    const cell = el('div', 'axis');
    cell.innerHTML = `<i>${ax.toUpperCase()}</i>`;
    const inp = el('input', 'numin');
    inp.type = 'number'; inp.step = '0.1';
    inp.value = fmt(degrees ? THREE.MathUtils.radToDeg(vec[i]) : vec[i]);
    inp.addEventListener('change', () => {
      const arr = inputs.map(n => degrees ? THREE.MathUtils.degToRad(parseFloat(n.value) || 0) : (parseFloat(n.value) || 0));
      setter(arr);
    });
    inputs.push(inp);
    cell.appendChild(inp);
    grid.appendChild(cell);
  });
  wrap.appendChild(grid);
  return wrap;
}
const fmt = n => (Math.round(n * 1000) / 1000).toString();

function slider(label, min, max, value, onInput) {
  const row = el('div', 'prop-row');
  row.innerHTML = `<label>${label}</label>`;
  const s = el('div', 'slider');
  const r = el('input'); r.type = 'range'; r.min = min; r.max = max; r.step = 0.01; r.value = value;
  const out = el('output', null, (Math.round(value * 100) / 100).toString());
  r.oninput = () => { out.textContent = (Math.round(r.value * 100) / 100).toString(); onInput(parseFloat(r.value)); };
  s.append(r, out);
  row.appendChild(s);
  return row;
}

export function applySurface(obj, key) {
  const m = obj.material;
  if (!m) return;
  if (key === 'std') { m.flatShading = false; m.wireframe = false; m.transparent = false; m.opacity = 1; m.emissiveIntensity = 0; m.needsUpdate = true; }
  if (key === 'flat') { m.flatShading = true; m.wireframe = false; m.transparent = false; m.opacity = 1; m.needsUpdate = true; }
  if (key === 'wire') { m.wireframe = true; m.needsUpdate = true; }
  if (key === 'glass') { m.transparent = true; m.opacity = 0.4; m.roughness = 0.06; m.metalness = 0.15; m.flatShading = false; m.wireframe = false; m.needsUpdate = true; }
  if (key === 'glow') { m.emissive = m.color.clone(); m.emissiveIntensity = 1.4; m.flatShading = false; m.wireframe = false; m.needsUpdate = true; }
  commit();
  log(`سطح «${obj.name}» أصبح ${({ std: 'قياسي', flat: 'مسطح', wire: 'شبكي', glass: 'زجاجي', glow: 'مضيء' })[key]}`, 'ok');
}

/* ================= asset library ================= */
let libCat = 'public';

export function renderLibrary() {
  const cards = $('#cards');
  if (!cards) return;
  cards.innerHTML = '';
  const q = ($('#assetSearch').value || '').trim().toLowerCase();
  if (libCat === 'scene') {
    const items = [];
    app.world.traverse(o => { if (o !== app.world && (o.isMesh || o.isGroup)) items.push(o); });
    items.filter(o => !q || o.name.toLowerCase().includes(q)).forEach(o => {
      const card = el('div', 'card');
      card.innerHTML = `<div class="card-thumb"><span class="badge">${o.isGroup ? 'مجموعة' : 'مجسم'}</span></div>
        <div class="card-name">${escapeHtml(o.name)}</div>`;
      const dot = el('div');
      dot.style.cssText = 'height:52px;display:grid;place-items:center;color:#8f7fc4';
      dot.innerHTML = icon(o.isGroup ? 'i-folder' : 'i-cube');
      dot.firstChild.style.width = '26px'; dot.firstChild.style.height = '26px';
      card.querySelector('.card-thumb').appendChild(dot);
      card.onclick = () => { select(o); focusObject(o); };
      cards.appendChild(card);
    });
    return;
  }
  ASSETS.filter(a => !q || a.name.toLowerCase().includes(q) || a.id.includes(q)).forEach(a => {
    const card = el('div', 'card');
    card.dataset.asset = a.id;
    card.innerHTML = `<div class="card-thumb"><img alt="${a.name}" src="${assetThumb(a.id)}"><span class="badge">${a.badge}</span></div>
      <div class="card-name">${a.name}</div><span class="card-add">${icon('i-plus')}</span>`;
    card.onclick = () => {
      const obj = addAsset(a.id);
      log(`أضفت «${obj.name}» من مكتبة الأصول`, 'ok');
      setLastAction('تمت الإضافة');
      renderHierarchy();
    };
    cards.appendChild(card);
  });
}

export function setLibCat(cat) { libCat = cat; renderLibrary(); }

/* ================= maintenance ================= */
export function renderMaint() {
  const out = $('#maintOut');
  if (!out) return;
  const s = stats();
  const cells = [
    ['نداءات الرسم', s.calls], ['المثلثات', s.triangles.toLocaleString('en-US')],
    ['الأجسام', s.objects], ['المجسمات', s.meshes],
    ['هندسات', s.geometries], ['خامات محمّلة', s.textures],
    ['إطار/ث', s.fps], ['حجم المشهد', (JSON.stringify(serialize()).length / 1024).toFixed(1) + ' KB']
  ];
  out.innerHTML = cells.map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
  const actions = el('div', 'maint-actions');
  const b1 = el('button', 'btn-sm', 'تحديث القياسات'); b1.onclick = () => renderMaint();
  const b2 = el('button', 'btn-sm', 'تنظيف الهندسات'); b2.onclick = () => { app.renderer.info.reset(); log('تم تصفير عدادات النداءات', 'ok'); renderMaint(); };
  const b3 = el('button', 'btn-sm pri', 'تصدير المشهد JSON'); b3.onclick = () => emit('export-scene');
  const b4 = el('button', 'btn-sm', 'حذف كل العناصر'); b4.onclick = () => { clearScene(); log('تم مسح المشهد', 'ok'); renderHierarchy(); renderMaint(); };
  actions.append(b1, b2, b3, b4);
  out.appendChild(actions);
}
