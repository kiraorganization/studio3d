import * as THREE from 'three';
import { ASSETS, ASSET_MAP } from './prefabs.js';
import {
  app, on, emit, select, addAsset, removeObject, duplicateObject, setMode, setSpace,
  focusObject, resetCamera, setPlaying, screenshot, serialize, deserialize, undo, redo,
  commit, clearScene, setCameraSpeed, stats
} from './engine.js';
import {
  log, renderHierarchy, renderInspector, renderLibrary, renderMaint, setLibCat,
  applySurface, findById, setLastAction
} from './panels.js';

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const STORE_KEY = 'kira.studio3d.scene.v1';
const PREFS_KEY = 'kira.studio3d.prefs.v1';

/* ================= toast ================= */
let toastTimer = null;
export function toast(text, ms = 2600) {
  const t = $('#toast');
  $('#toastText').textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

/* ================= sound ================= */
let ac = null;
export function blip(freq = 520, dur = 0.05) {
  if (app.muted) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.value = 0.028;
    o.connect(g); g.connect(ac.destination);
    o.start(); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    o.stop(ac.currentTime + dur + 0.01);
  } catch (e) { /* ignore */ }
}

/* ================= menus ================= */
const layer = () => $('#menuLayer');
export function closeMenu() { layer().classList.remove('show'); layer().innerHTML = ''; }

export function openMenu(anchor, items) {
  closeMenu();
  const menu = document.createElement('div');
  menu.className = 'menu';
  items.forEach(it => {
    if (it === '-') { const s = document.createElement('div'); s.className = 'sep'; menu.appendChild(s); return; }
    if (it.hint) { const h = document.createElement('div'); h.className = 'hint'; h.textContent = it.hint; menu.appendChild(h); return; }
    const b = document.createElement('button');
    b.innerHTML = `<svg class="ic"><use href="#${it.icon || 'i-cube'}"/></svg><span>${it.label}</span>`;
    b.onclick = () => { closeMenu(); it.action(); };
    menu.appendChild(b);
  });
  layer().appendChild(menu);
  layer().classList.add('show');
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.min(r.left, window.innerWidth - mw - 8) + 'px';
  menu.style.top = Math.min(r.bottom + 4, window.innerHeight - mh - 8) + 'px';
}
layer().addEventListener('click', e => { if (e.target === layer()) closeMenu(); });

/* ================= modal ================= */
export function modal(html) {
  const ml = $('#modalLayer');
  ml.innerHTML = `<div class="modal">${html}<div class="close-row"><button class="btn-sm pri" id="modalClose">تمام</button></div></div>`;
  ml.classList.add('show');
  $('#modalClose').onclick = () => ml.classList.remove('show');
  ml.onclick = e => { if (e.target === ml) ml.classList.remove('show'); };
}

/* ================= storage ================= */
let saveTimer = null;
export function markDirty() {
  const dot = $('#saveDot');
  dot.classList.add('dirty');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveLocal, 700);
}

export function saveLocal(silent = true) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(serialize()));
    $('#saveDot').classList.remove('dirty');
    if (!silent) { toast('تم حفظ المشهد في المتصفح'); log('حفظت المشهد في المتصفح', 'ok'); }
    setLastAction('محفوظ');
    return true;
  } catch (e) {
    log('فشل الحفظ: ' + e.message, 'err');
    return false;
  }
}

export function loadLocal(quiet = false) {
  const raw = localStorage.getItem(STORE_KEY);
  if (!raw) return false;
  try {
    deserialize(raw);
    renderHierarchy(); renderInspector(); renderMaint();
    if (!quiet) { toast('تم استعادة المشهد المحفوظ'); log('استعدت المشهد المحفوظ', 'ok'); }
    return true;
  } catch (e) {
    log('ملف المشهد تالف: ' + e.message, 'err');
    return false;
  }
}

export function exportScene() {
  const data = JSON.stringify(serialize(), null, 1);
  const blob = new Blob([data], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `kira-scene-${Date.now().toString(36)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('تم تصدير ملف المشهد');
  log('صدّرت المشهد كملف JSON', 'ok');
}

export function importScene() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    const fr = new FileReader();
    fr.onload = () => {
      try {
        deserialize(String(fr.result));
        renderHierarchy(); renderInspector(); renderMaint();
        commit(); saveLocal();
        toast('تم استيراد المشهد');
        log('استوردت مشهداً من ملف', 'ok');
      } catch (e) { toast('الملف مش صالح'); log('استيراد فاشل: ' + e.message, 'err'); }
    };
    fr.readAsText(f);
  };
  inp.click();
}

/* ================= prefs ================= */
export function savePrefs() {
  localStorage.setItem(PREFS_KEY, JSON.stringify({
    grid: app.grid.visible, shadows: app.renderer.shadowMap.enabled,
    muted: app.muted, cameraSpeed: app.cameraSpeed
  }));
}
export function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    if (typeof p.grid === 'boolean') app.grid.visible = p.grid;
    if (typeof p.shadows === 'boolean') app.renderer.shadowMap.enabled = p.shadows;
    if (typeof p.muted === 'boolean') { app.muted = p.muted; syncMute(); }
    if (p.cameraSpeed) setCameraSpeed(p.cameraSpeed);
  } catch (e) { /* ignore */ }
}

/* ================= command engine ================= */
const COLORS = {
  'بنفسجي': '#8b5cf6', 'موف': '#8b5cf6', 'أحمر': '#ef4444', 'احمر': '#ef4444', 'أزرق': '#3b82f6',
  'اخضر': '#22c55e', 'أخضر': '#22c55e', 'أصفر': '#eab308', 'اصفر': '#eab308', 'أبيض': '#f8fafc',
  'ابيض': '#f8fafc', 'أسود': '#141018', 'اسود': '#141018', 'برتقالي': '#f97316', 'وردي': '#f472b6',
  'سماوي': '#22d3ee', 'ذهبي': '#fbbf24', 'فضي': '#cbd5e1',
  purple: '#8b5cf6', red: '#ef4444', blue: '#3b82f6', green: '#22c55e', yellow: '#eab308',
  white: '#f8fafc', black: '#141018', orange: '#f97316', pink: '#f472b6', cyan: '#22d3ee'
};
const ALIASES = {
  'مكعب': 'box', cube: 'box', box: 'box', 'كرة': 'sphere', sphere: 'sphere', ball: 'sphere',
  'أسطوانة': 'cylinder', 'اسطوانه': 'cylinder', cylinder: 'cylinder', 'مخروط': 'cone', cone: 'cone',
  'مستوى': 'plane', plane: 'plane', 'طارة': 'torus', torus: 'torus', donut: 'torus',
  'برج': 'tower', tower: 'tower', 'مدينة': 'city', 'مدينه': 'city', city: 'city',
  'بوابة': 'gate', 'بوابه': 'gate', gate: 'gate'
};

export const commandMode = { act: true };

export function runCommand(raw) {
  const text = (raw || '').trim();
  if (!text) return null;
  const words = text.split(/\s+/);
  const head = words[0].toLowerCase().replace(/[أإآ]/g, 'ا');
  const rest = words.slice(1);
  const say = msg => { toast(msg); log('› ' + text + ' → ' + msg, 'acc'); setLastAction(msg); return msg; };
  const act = fn => commandMode.act ? fn() : 'الوضع «اسأل»: هعمل كده بس مش هنفّذ دلوقتي.';

  /* help */
  if (/^(help|مساعدة|مساعده|\?)$/.test(head)) {
    modal(`<h3>أوامر سريعة</h3>
      <p>اكتب الأمر في الصندوق تحت أو في تاب الطرفية:</p>
      <ul>
        <li><kbd>أضف مكعب</kbd> · <kbd>add tower</kbd> — يضيف أصل للمشهد</li>
        <li><kbd>لون بنفسجي</kbd> · <kbd>color #22d3ee</kbd> — يلوّن المحدد</li>
        <li><kbd>حجم 2</kbd> · <kbd>scale 2</kbd> — يكبّر المحدد</li>
        <li><kbd>كرر</kbd> · <kbd>duplicate</kbd> · <kbd>احذف</kbd> · <kbd>delete</kbd></li>
        <li><kbd>قرب</kbd> · <kbd>focus</kbd> — الكاميرا تجيب المحدد</li>
        <li><kbd>مشهد جاهز</kbd> · <kbd>demo</kbd> — يبني مشهد كامل</li>
        <li><kbd>احفظ</kbd> · <kbd>save</kbd> · <kbd>تصدير</kbd> · <kbd>export</kbd></li>
        <li><kbd>شغل</kbd> · <kbd>play</kbd> · <kbd>وقف</kbd> · <kbd>stop</kbd></li>
      </ul>`);
    return 'عرضت المساعدة';
  }

  /* add */
  if (/^(add|أضف|اضف|ضيف|اعمل|عمل|جيب|هات)$/.test(head)) {
    const alias = (rest[0] || '').toLowerCase().replace(/[أإآ]/g, 'ا');
    const id = ALIASES[alias] || ALIASES[rest[0]];
    if (!id) return say('مش فاهم الأصل. جرّب: مكعب، كرة، أسطوانة، مخروط، مستوى، طارة، برج، مدينة، بوابة.');
    return act(() => {
      const o = addAsset(id);
      renderHierarchy();
      return `أضفت «${o.name}»`;
    });
  }

  /* delete / duplicate / focus */
  if (/^(delete|remove|احذف|امسح|شيل|حذف)$/.test(head)) {
    return act(() => {
      if (!app.selection) return 'مفيش عنصر محدد';
      const n = app.selection.name; removeObject(app.selection); renderHierarchy();
      return `حذفت «${n}»`;
    });
  }
  if (/^(duplicate|copy|كرر|انسخ)$/.test(head)) {
    return act(() => {
      if (!app.selection) return 'مفيش عنصر محدد';
      const c = duplicateObject(app.selection); renderHierarchy();
      return `كررت «${c.name}»`;
    });
  }
  if (/^(focus|قرب|زوم|كلم)$/.test(head)) {
    return act(() => { focusObject(app.selection); return 'الكاميرا جابت المحدد'; });
  }

  /* color */
  if (/^(color|لون|صبغ|لوّن|لونّي)$/.test(head)) {
    const v = rest[0] || '';
    const hex = /^#?[0-9a-f]{6}$/i.test(v) ? (v.startsWith('#') ? v : '#' + v) : COLORS[v];
    if (!hex) return say('اللون مش معروف. جرّب: بنفسجي، أحمر، أزرق، أخضر، أو #a855f7.');
    return act(() => {
      if (!app.selection || !app.selection.material) return 'اختار مجسم الأول';
      app.selection.material.color.set(hex); commit(); renderInspector();
      return `لوّنت «${app.selection.name}» بـ ${hex}`;
    });
  }

  /* scale */
  if (/^(scale|حجم|كبر|كبّر)$/.test(head)) {
    const n = parseFloat(rest[0] || '1.5');
    return act(() => {
      if (!app.selection) return 'مفيش عنصر محدد';
      app.selection.scale.multiplyScalar(isFinite(n) ? n : 1.5); commit(); renderInspector();
      return `غيّرت حجم «${app.selection.name}»`;
    });
  }

  /* scene ops */
  if (/^(save|احفظ|حفظ)$/.test(head)) return act(() => { saveLocal(false); return 'تم الحفظ'; });
  if (/^(load|استعادة|حمل)$/.test(head)) return act(() => { loadLocal(); return 'تمت الاستعادة'; });
  if (/^(new|جديد|امسح-الكل)$/.test(head)) return act(() => { clearScene(); renderHierarchy(); return 'مشهد جديد'; });
  if (/^(export|تصدير)$/.test(head)) return act(() => { exportScene(); return 'تم التصدير'; });
  if (/^(import|استيراد)$/.test(head)) return act(() => { importScene(); return 'اختار الملف'; });
  if (/^(play|شغل|تشغيل)$/.test(head)) return act(() => { setPlaying(true); return 'وضع التشغيل'; });
  if (/^(stop|وقف|ايقاف|إيقاف)$/.test(head)) return act(() => { setPlaying(false); return 'رجعت للتحرير'; });
  if (/^(grid|شبكة|شبكه)$/.test(head)) return act(() => {
    app.grid.visible = !app.grid.visible; savePrefs(); return app.grid.visible ? 'الشبكة ظهرت' : 'الشبكة اختفت';
  });
  if (/^(demo|مشهد|جاهز)$/.test(head)) return act(() => { buildDemoScene(); return 'بنيت مشهد جاهز'; });

  return say('أمر مش مفهوم. اكتب «مساعدة» أشوفلك الأوامر.');
}

/* ================= demo scene ================= */
export function buildDemoScene() {
  clearScene();
  const city = addAsset('city', { position: [-4.2, 0, -1.2] });
  city.name = 'مدينة نيون';
  const tower = addAsset('tower', { position: [2.6, 0, -2.2] });
  tower.scale.setScalar(0.95);
  tower.name = 'البرج';
  const gate = addAsset('gate', { position: [0.4, 0, 2.6] });
  gate.name = 'البوابة';
  const sphere = addAsset('sphere', { position: [-2.2, 2.4, 1.4] });
  sphere.name = 'قمر';
  if (sphere.material) { sphere.material.emissive = new THREE.Color('#a855f7'); sphere.material.emissiveIntensity = 0.9; }
  const plane = addAsset('plane', { position: [0, 0.005, 0] });
  plane.scale.set(7.4, 7.4, 7.4);
  plane.name = 'أرضية العرض';
  plane.userData.locked = true;
  if (plane.material) { plane.material.color.set('#1a1528'); plane.material.roughness = 0.85; plane.material.metalness = 0.2; }
  select(tower);
  focusObject(city);
  app.controls.target.set(0, 1, 0);
  app.camera.position.set(9.5, 6.4, 11.5);
  app.controls.update();
  commit(); saveLocal();
  renderHierarchy(); renderInspector(); renderMaint();
  log('بنيت مشهد جاهز: مدينة + برج + بوابة + قمر', 'ok');
  toast('مشهد جاهز جاهز للتعديل');
}

/* ================= publish: standalone player ================= */
function b64(arr) {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s);
}

export function bakeScene() {
  const nodes = [];
  app.world.updateWorldMatrix(true, true);
  app.world.traverse(o => {
    if (!(o.isMesh || o.isGroup)) return;
    o.updateWorldMatrix(true, false);
    const node = {
      name: o.name, type: o.type, visible: o.visible,
      matrix: Array.from(o.matrixWorld.elements),
      mat: o.material && !Array.isArray(o.material) ? {
        color: '#' + o.material.color.getHexString(),
        metalness: o.material.metalness, roughness: o.material.roughness,
        opacity: o.material.opacity, transparent: o.material.transparent,
        flatShading: o.material.flatShading, wireframe: o.material.wireframe,
        emissive: '#' + o.material.emissive.getHexString(), emissiveIntensity: o.material.emissiveIntensity
      } : null
    };
    if (o.isMesh && o.geometry) {
      const g = o.geometry;
      node.geo = {
        pos: b64(g.attributes.position.array),
        norm: g.attributes.normal ? b64(g.attributes.normal.array) : null,
        uv: g.attributes.uv ? b64(g.attributes.uv.array) : null,
        idx: g.index ? b64(new Uint32Array(g.index.array)) : null
      };
    }
    nodes.push(node);
  });
  return { nodes, camera: { pos: app.camera.position.toArray(), target: app.controls.target.toArray() } };
}

export async function publishScene() {
  try {
    toast('بجهّز نسخة قابلة للنشر...');
    const threeSrc = await fetch('vendor/three.module.min.js').then(r => r.text());
    const baked = bakeScene();
    const html = buildPlayerHtml(threeSrc, baked);
    const blob = new Blob([html], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'kira-studio3d-scene.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    log('نشرت المشهد كملف HTML مستقل يفتح على أي جهاز', 'ok');
    modal(`<h3>المشهد اتصدّر للنشر</h3>
      <p>نزّلت ملف <b>kira-studio3d-scene.html</b> — ملف واحد مستقل فيه المشهد كامل، يفتح في أي متصفح من غير إنترنت ومن غير أي إعداد.</p>
      <p>تقدر تبعته لأي حد، أو تحطه على أي استضافة، أو تفتحه من الموبايل.</p>
      <p style="color:#8b85a3">حجم الملف تقريباً ${Math.round(html.length / 1024)} كيلوبايت.</p>`);
  } catch (e) {
    log('النشر فشل: ' + e.message, 'err');
    toast('النشر فشل — جرّب التصدير JSON');
  }
}

function buildPlayerHtml(threeSrc, baked) {
  const data = JSON.stringify(baked);
  return `<!DOCTYPE html><html lang="ar"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>KIRA Studio 3D — مشهد</title>
<style>html,body{margin:0;height:100%;background:radial-gradient(120% 100% at 50% 0%,#171129,#08060d 62%,#050409);overflow:hidden;font-family:system-ui,Tahoma,sans-serif}
canvas{display:block}#hud{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);color:#b9b3cd;font-size:12px;background:rgba(18,16,26,.85);border:1px solid #322a4a;border-radius:8px;padding:7px 12px;display:flex;gap:10px;align-items:center}
#hud b{color:#c084fc}#hud button{background:#7c3aed;color:#fff;border:0;border-radius:5px;padding:4px 10px;font:inherit;cursor:pointer}</style></head>
<body><canvas id="c"></canvas>
<div id="hud"><b>KIRA Studio 3D</b><span>اسحب للدوران · عجلة للتقريب</span><button id="rot">دوران تلقائي</button></div>
<script id="three" type="text/plain">${threeSrc}<\/script>
<script type="module">
const src=document.getElementById('three').textContent;
const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
const THREE=await import(url);
const data=${data};
const cv=document.getElementById('c');
const rn=new THREE.WebGLRenderer({canvas:cv,antialias:true,alpha:true});
rn.setPixelRatio(Math.min(devicePixelRatio||1,1.5));
rn.shadowMap.enabled=true;rn.toneMapping=THREE.ACESFilmicToneMapping;
const sc=new THREE.Scene();sc.fog=new THREE.Fog(0x07060b,26,78);
const cam=new THREE.PerspectiveCamera(52,1,0.1,500);
cam.position.fromArray(data.camera.pos);
const target=new THREE.Vector3().fromArray(data.camera.target);
cam.lookAt(target);
sc.add(new THREE.HemisphereLight(0xa78bfa,0x0a0812,0.85));
const dl=new THREE.DirectionalLight(0xffffff,2.1);dl.position.set(7,12,7);dl.castShadow=true;
dl.shadow.mapSize.set(1024,1024);dl.shadow.camera.left=-14;dl.shadow.camera.right=14;dl.shadow.camera.top=14;dl.shadow.camera.bottom=-14;sc.add(dl);
const pl=new THREE.PointLight(0x8b5cf6,42,40,2);pl.position.set(-7,5,-7);sc.add(pl);
const gr=new THREE.Mesh(new THREE.CircleGeometry(26,64),new THREE.MeshStandardMaterial({color:0x0d0a15,roughness:.92,metalness:.15}));
gr.rotation.x=-Math.PI/2;gr.receiveShadow=true;sc.add(gr);
const grid=new THREE.GridHelper(40,40,0x7c3aed,0x2a2145);grid.material.opacity=.5;grid.material.transparent=true;sc.add(grid);
const dec=s=>{const b=atob(s);const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u;};
const root=new THREE.Group();sc.add(root);
data.nodes.forEach(n=>{
  let o;
  if(n.type==='Group'){o=new THREE.Group();}
  else{const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(dec(n.geo.pos).buffer),3));
    if(n.geo.norm)g.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(dec(n.geo.norm).buffer),3));
    if(n.geo.uv)g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(dec(n.geo.uv).buffer),2));
    if(n.geo.idx)g.setIndex(new THREE.BufferAttribute(new Uint32Array(dec(n.geo.idx).buffer),1));
    const m=n.mat||{};
    o=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:new THREE.Color(m.color||'#8b5cf6'),metalness:m.metalness??.28,roughness:m.roughness??.42,opacity:m.opacity??1,transparent:!!m.transparent,flatShading:!!m.flatShading,wireframe:!!m.wireframe,emissive:new THREE.Color(m.emissive||'#000000'),emissiveIntensity:m.emissiveIntensity??1}));
    o.castShadow=true;o.receiveShadow=true;}
  o.name=n.name;o.visible=n.visible!==false;
  o.matrix.fromArray(n.matrix);o.matrixAutoUpdate=false;
  root.add(o);
});
let drag=false,px=0,py=0,spin=false;
const sph=new THREE.Spherical().setFromVector3(cam.position.clone().sub(target));
function apply(){cam.position.copy(new THREE.Vector3().setFromSpherical(sph).add(target));cam.lookAt(target);}
cv.addEventListener('pointerdown',e=>{drag=true;px=e.clientX;py=e.clientY;});
addEventListener('pointerup',()=>drag=false);
addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-px,dy=e.clientY-py;px=e.clientX;py=e.clientY;
sph.theta-=dx*0.005;sph.phi=Math.max(0.15,Math.min(Math.PI/2-0.03,sph.phi-dy*0.005));apply();});
cv.addEventListener('wheel',e=>{e.preventDefault();sph.radius=Math.max(2,Math.min(60,sph.radius*(1+Math.sign(e.deltaY)*0.1)));apply();},{passive:false});
document.getElementById('rot').onclick=()=>{spin=!spin;};
function resize(){const w=innerWidth,h=innerHeight;rn.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();}
addEventListener('resize',resize);resize();apply();
(function loop(){if(spin){sph.theta+=0.003;apply();}rn.render(sc,cam);requestAnimationFrame(loop);})();
<\/script></body></html>`;
}

/* ================= wiring ================= */
export function initUI() {
  /* toast */
  $('#toastClose').onclick = () => $('#toast').classList.remove('show');

  /* file / add / paint / scripts menus */
  $$('.tb-btn[data-menu]').forEach(btn => {
    btn.onclick = () => {
      const kind = btn.dataset.menu;
      if (kind === 'file') openMenu(btn, [
        { label: 'مشهد جديد', icon: 'i-plus', action: () => { clearScene(); renderHierarchy(); toast('مشهد جديد'); } },
        { label: 'حفظ الآن', icon: 'i-save', action: () => saveLocal(false) },
        { label: 'استعادة المحفوظ', icon: 'i-undo', action: () => loadLocal() },
        '-',
        { label: 'تصدير JSON', icon: 'i-save', action: exportScene },
        { label: 'استيراد JSON', icon: 'i-folder', action: importScene },
        '-',
        { label: 'مشهد جاهز', icon: 'i-sparkles', action: buildDemoScene }
      ]);
      if (kind === 'add') openMenu(btn, ASSETS.map(a => ({
        label: a.name, icon: a.cat === 'prefab' ? 'i-folder' : 'i-cube',
        action: () => { const o = addAsset(a.id); renderHierarchy(); toast('أضفت ' + o.name); }
      })));
      if (kind === 'paint') openMenu(btn, [
        { hint: 'لوّن العنصر المحدد' },
        ...['#8b5cf6', '#a855f7', '#22d3ee', '#f472b6', '#fbbf24', '#34d399', '#ef4444', '#e2e8f0'].map(c => ({
          label: c, icon: 'i-brush',
          action: () => {
            if (!app.selection || !app.selection.material) return toast('اختار مجسم الأول');
            app.selection.material.color.set(c); commit(); renderInspector(); toast('تم التلوين ' + c);
          }
        }))
      ]);
      if (kind === 'scripts') openMenu(btn, [
        { hint: 'أوامر جاهزة' },
        { label: 'مساعدة الأوامر', icon: 'i-question', action: () => runCommand('مساعدة') },
        { label: 'مشهد جاهز', icon: 'i-sparkles', action: buildDemoScene },
        { label: 'افتح الطرفية', icon: 'i-braces', action: () => switchTab('console') },
        { label: 'حذف المحدد', icon: 'i-trash', action: () => runCommand('احذف') }
      ]);
      if (kind === 'prefs') openMenu(btn, [
        { hint: 'إعدادات المشهد' },
        { label: (app.grid.visible ? '✓ ' : '') + 'الشبكة الأرضية', icon: 'i-hash', action: () => { app.grid.visible = !app.grid.visible; savePrefs(); toast(app.grid.visible ? 'الشبكة ظاهرة' : 'الشبكة مخفية'); } },
        { label: (app.renderer.shadowMap.enabled ? '✓ ' : '') + 'الظلال', icon: 'i-globe', action: () => { app.renderer.shadowMap.enabled = !app.renderer.shadowMap.enabled; savePrefs(); toast(app.renderer.shadowMap.enabled ? 'الظلال شغالة' : 'الظلال متوقفة'); } },
        '-',
        { label: 'سرعة الكاميرا 1.0', icon: 'i-move', action: () => { setCameraSpeed(1); toast('سرعة الكاميرا 1.0'); savePrefs(); } },
        { label: 'سرعة الكاميرا 1.5', icon: 'i-move', action: () => { setCameraSpeed(1.5); toast('سرعة الكاميرا 1.5'); savePrefs(); } },
        { label: 'سرعة الكاميرا 2.5', icon: 'i-move', action: () => { setCameraSpeed(2.5); toast('سرعة الكاميرا 2.5'); savePrefs(); } },
        '-',
        { label: 'إظهار/إخفاء اللوحات', icon: 'i-list', action: () => { $('#leftPanel').classList.toggle('collapsed'); $('#rightPanel').classList.toggle('collapsed'); } }
      ]);
      if (kind === 'more') openMenu(btn, [
        { label: 'اختصارات الكيبورد', icon: 'i-question', action: showShortcuts },
        { label: 'حول التطبيق', icon: 'i-globe', action: showAbout },
        { label: 'تصدير المشهد', icon: 'i-save', action: exportScene }
      ]);
    };
  });

  $('#btnMagic').onclick = () => { buildDemoScene(); blip(700); };
  $('#btnRefresh').onclick = () => { resetCamera(); toast('رجّعت الكاميرا'); };
  $('#btnUndo').onclick = () => { if (!undo()) toast('مفيش حاجة أتراجع عنها'); else { renderHierarchy(); renderInspector(); } };
  $('#btnSim').onclick = () => {
    app.sim = !app.sim;
    $('#btnSim').classList.toggle('off', !app.sim);
    toast(app.sim ? 'محاكاة العالم شغالة' : 'محاكاة العالم متوقفة');
    blip(app.sim ? 660 : 420);
  };
  $('#btnMute').onclick = () => { app.muted = !app.muted; syncMute(); savePrefs(); };
  $('#btnImmersive').onclick = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  };
  $('#btnPublish').onclick = () => publishScene();
  $('#btnPlay').onclick = () => { setPlaying(true); blip(720); };
  $('#btnStop').onclick = () => { setPlaying(false); blip(380); };
  $('#playExit').onclick = () => setPlaying(false);
  $('#playShot').onclick = () => { screenshot(); toast('تم تنزيل اللقطة'); };

  /* window chrome */
  $('#winMin').onclick = () => { $('#leftPanel').classList.toggle('collapsed'); $('#rightPanel').classList.toggle('collapsed'); };
  $('#winMax').onclick = () => $('#btnImmersive').click();
  $('#winClose').onclick = () => modal(`<h3>تقفل الجلسة؟</h3><p>المشهد محفوظ تلقائياً في المتصفح. تقدر ترجع له في أي وقت من «استعادة المحفوظ».</p>`);

  /* viewport toolbar */
  $$('.vt[data-mode]').forEach(b => {
    b.onclick = () => {
      $$('.vt[data-mode]').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      setMode(b.dataset.mode);
    };
  });
  const spaceMenu = btn => openMenu(btn, [
    { label: 'محلي', icon: 'i-move', action: () => { setSpace('local'); $('#spaceLabel').textContent = 'محلي'; } },
    { label: 'عالمي', icon: 'i-globe', action: () => { setSpace('world'); $('#spaceLabel').textContent = 'عالمي'; } }
  ]);
  $$('.vsel[data-select]').forEach(btn => {
    const kind = btn.dataset.select;
    btn.onclick = () => {
      if (kind === 'space') return spaceMenu(btn);
      if (kind === 'pivot') return openMenu(btn, [
        { label: 'مركز المشهد', icon: 'i-focus', action: () => { app.controls.target.set(0, 0.8, 0); app.controls.update(); toast('المحور في مركز المشهد'); } },
        { label: 'مركز العنصر المحدد', icon: 'i-cube', action: () => { if (app.selection) focusObject(app.selection); } }
      ]);
      if (kind === 'relative') return openMenu(btn, [
        { label: 'نسبي (حجم ثابت)', icon: 'i-scale', action: () => { app.transform.setSize(0.85); $('#relLabel').textContent = 'نسبي'; } },
        { label: 'مطلق (حجم أكبر)', icon: 'i-scale', action: () => { app.transform.setSize(1.5); $('#relLabel').textContent = 'مطلق'; } }
      ]);
      if (kind === 'sort') return openMenu(btn, [
        { label: 'الأحدث', icon: 'i-sort', action: () => { $('#sortLabel').textContent = 'الأحدث'; libSort = 1; renderLibrary(); } },
        { label: 'الأقدم', icon: 'i-sort', action: () => { $('#sortLabel').textContent = 'الأقدم'; libSort = -1; renderLibrary(); } }
      ]);
      if (kind === 'kind') return openMenu(btn, [
        { label: 'الكل', icon: 'i-cube', action: () => { $('#kindLabel').textContent = 'الكل'; libKind = 'all'; renderLibrary(); } },
        { label: 'أساسي', icon: 'i-cube', action: () => { $('#kindLabel').textContent = 'أساسي'; libKind = 'primitive'; renderLibrary(); } },
        { label: 'مركّب', icon: 'i-folder', action: () => { $('#kindLabel').textContent = 'مركّب'; libKind = 'prefab'; renderLibrary(); } }
      ]);
      if (kind === 'author') return openMenu(btn, [
        { label: 'كل المنشئين', icon: 'i-globe', action: () => { $('#authorLabel').textContent = 'الكل'; renderLibrary(); } },
        { label: 'KIRA', icon: 'i-cube', action: () => { $('#authorLabel').textContent = 'KIRA'; renderLibrary(); } }
      ]);
      if (kind === 'mode') return openMenu(btn, [
        { label: 'نفّذ وأعدّل', icon: 'i-sparkles', action: () => { commandMode.act = true; $('#modeLabel').textContent = 'نفّذ وأعدّل'; } },
        { label: 'اسأل فقط', icon: 'i-question', action: () => { commandMode.act = false; $('#modeLabel').textContent = 'اسأل فقط'; } }
      ]);
    };
  });
  ['#snapMove', '#snapRot', '#snapScale'].forEach(sel => {
    const inp = $(sel);
    inp.addEventListener('change', applySnaps);
    inp.addEventListener('blur', applySnaps);
  });
  applySnaps();

  /* tabs */
  $$('.tab[data-tab]').forEach(t => { t.onclick = () => switchTab(t.dataset.tab); });
  $('#bottomCollapse').onclick = () => {
    const b = $('#bottomPanel');
    const h = b.style.height;
    b.style.height = h === '38px' ? '190px' : '38px';
  };

  /* searches + library */
  $('#hierSearch').oninput = () => renderHierarchy();
  $('#assetSearch').oninput = () => renderLibrary();
  $('#hierFilter').onclick = e => { e.currentTarget.classList.toggle('active'); renderHierarchy(); };
  $('#assetFilter').onclick = e => e.currentTarget.classList.toggle('active');
  $$('.side-item[data-cat]').forEach(b => b.onclick = () => {
    $$('.side-item[data-cat]').forEach(x => x.classList.remove('active'));
    b.classList.add('active'); setLibCat(b.dataset.cat);
  });

  /* right panel quick row + command bar */
  $$('.qbtn[data-quick]').forEach(b => b.onclick = () => {
    $$('.qbtn[data-quick]').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    const q = b.dataset.quick;
    if (q === 'add') { const ids = ['box', 'sphere', 'cylinder', 'cone', 'torus']; const id = ids[Math.floor(Math.random() * ids.length)]; const o = addAsset(id); renderHierarchy(); toast('أضفت ' + o.name); }
    if (q === 'paint') { const c = ['#8b5cf6', '#22d3ee', '#f472b6', '#fbbf24', '#34d399'][Math.floor(Math.random() * 5)]; if (app.selection && app.selection.material) { app.selection.material.color.set(c); commit(); renderInspector(); toast('لون ' + c); } else toast('اختار مجسم الأول'); }
    if (q === 'duplicate') { if (app.selection) { duplicateObject(app.selection); renderHierarchy(); toast('تم التكرار'); } else toast('اختار مجسم الأول'); }
    if (q === 'focus') { focusObject(app.selection); toast('الكاميرا جابت المحدد'); }
    if (q === 'save') saveLocal(false);
    if (q === 'shot') { screenshot(); toast('تم تنزيل اللقطة'); }
    if (q === 'play') setPlaying(true);
  });
  const sendCmd = () => {
    const v = $('#cmdInput').value;
    if (!v.trim()) return;
    runCommand(v);
    $('#cmdInput').value = '';
  };
  $('#btnGenerate').onclick = sendCmd;
  $('#cmdInput').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendCmd(); }
    e.stopPropagation();
  });
  $('#genMore').onclick = e => openMenu(e.currentTarget, [
    { label: 'مساعدة الأوامر', icon: 'i-question', action: () => runCommand('مساعدة') },
    { label: 'مشهد جاهز', icon: 'i-sparkles', action: buildDemoScene },
    { label: 'نشر المشهد', icon: 'i-globe', action: publishScene }
  ]);
  $('#aiHelp').onclick = () => runCommand('مساعدة');
  $('#ctxInfo').onclick = () => toast('لما تكون شغالة، أوامر المشهد بتشمل أسماء العناصر المحددة.');
  $('#learnMore').onclick = e => { e.preventDefault(); showAbout(); };
  $('#aiList').onclick = () => { renderInspector(); toast('خصائص العنصر المحدد'); };
  $('#aiExpand').onclick = () => $('#rightPanel').classList.toggle('collapsed');
  $('#closeRight').onclick = () => $('#rightPanel').classList.add('collapsed');
  $('#expandRight').onclick = () => $('#rightPanel').classList.toggle('collapsed');

  /* console */
  $('#consoleInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') { const v = e.currentTarget.value; e.currentTarget.value = ''; log('› ' + v, 'acc'); runCommand(v); }
    e.stopPropagation();
  });

  /* keyboard */
  window.addEventListener('keydown', e => {
    const typing = /input|textarea/i.test(document.activeElement.tagName);
    if (typing) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { if (app.selection) { removeObject(app.selection); renderHierarchy(); } }
    if (e.key === 'Escape') { if (app.playing) setPlaying(false); else { select(null); renderHierarchy(); } }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (undo()) { renderHierarchy(); renderInspector(); } }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); if (redo()) { renderHierarchy(); renderInspector(); } }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveLocal(false); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); if (app.selection) { duplicateObject(app.selection); renderHierarchy(); } }
    if (e.key.toLowerCase() === 'f') focusObject(app.selection);
    if (e.key.toLowerCase() === 'g') setMode('translate');
    if (e.key.toLowerCase() === 'r') setMode('rotate');
    if (e.key.toLowerCase() === 's') setMode('scale');
    if (e.key === ' ') { e.preventDefault(); setPlaying(!app.playing); }
    if (['1', '2', '3', '4'].includes(e.key)) setMode(['select', 'translate', 'rotate', 'scale'][Number(e.key) - 1]);
  });

  /* engine events */
  on('changed', () => markDirty());
  on('scene', () => { renderHierarchy(); renderMaint(); if ($('.side-item[data-cat="scene"]').classList.contains('active')) renderLibrary(); });
  on('selection', () => { renderHierarchy(); renderInspector(); });
  on('fps', () => { const s = stats(); $('#hudCalls').textContent = s.calls; $('#hudTris').textContent = s.triangles.toLocaleString('en-US'); });
  on('playing', on => { $('#btnPlay').classList.toggle('on', on); });
  on('locked-select', () => toast('العنصر مقفول — افتح القفل من الشجرة عشان تحرّكه'));
  on('export-scene', exportScene);
  on('transform', () => { if (Math.random() < 0.06) renderInspector(); });

  /* empty-state */
  const syncEmpty = () => $('#vpEmpty').classList.toggle('show', app.world.children.length === 0);
  on('scene', syncEmpty); syncEmpty();

  log('KIRA Studio 3D جاهز — three.js يعمل محلياً بدون أي API مدفوع', 'ok');
  log('اختصارات: G تحريك · R تدوير · S تحجيم · F تقريب · Del حذف · Ctrl+Z تراجع · مسافة تشغيل', 'dim');
}

let libSort = 1, libKind = 'all';
export function switchTab(name) {
  $$('.tab[data-tab]').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  $$('.tab-pane').forEach(p => p.classList.toggle('active', p.dataset.pane === name));
  if (name === 'maint') renderMaint();
}

function applySnaps() {
  const num = v => parseFloat(String(v).replace(/[^\d.\-]/g, '')) || 0;
  const mv = num($('#snapMove').value);
  const rot = num($('#snapRot').value);
  const sc = num($('#snapScale').value);
  app.transform.translationSnap = mv > 0 ? mv : null;
  app.transform.rotationSnap = rot > 0 ? THREE.MathUtils.degToRad(rot) : null;
  app.transform.scaleSnap = sc > 0 ? sc / 100 : null;
  const el = document.getElementById('snapRot'); if (el && !/°/.test(el.value)) el.value = rot + '°';
  const es = document.getElementById('snapScale'); if (es && !/%/.test(es.value)) es.value = sc + '%';
}

function syncMute() {
  const b = $('#btnMute');
  b.innerHTML = `<svg class="ic"><use href="#${app.muted ? 'i-muted' : 'i-sound'}"/></svg>`;
}

function showShortcuts() {
  modal(`<h3>اختصارات الكيبورد</h3>
    <ul>
      <li><kbd>1</kbd> تحديد · <kbd>2</kbd> تحريك · <kbd>3</kbd> تدوير · <kbd>4</kbd> تحجيم</li>
      <li><kbd>G</kbd> تحريك · <kbd>R</kbd> تدوير · <kbd>S</kbd> تحجيم · <kbd>F</kbd> تقريب على المحدد</li>
      <li><kbd>Del</kbd> حذف · <kbd>Ctrl+D</kbd> تكرار · <kbd>Ctrl+Z</kbd> تراجع · <kbd>Ctrl+Y</kbd> إعادة</li>
      <li><kbd>Ctrl+S</kbd> حفظ · <kbd>Space</kbd> تشغيل/إيقاف · <kbd>Esc</kbd> إلغاء التحديد</li>
    </ul>`);
}

function showAbout() {
  modal(`<h3>KIRA Studio 3D</h3>
    <p>محرر عوالم ثلاثية الأبعاد يشتغل بالكامل في المتصفح على three.js — من غير حسابات، من غير سيرفر، ومن غير أي API مدفوع.</p>
    <p>كل حاجة بتتحفظ في المتصفح تلقائياً، وتقدر تصدّر المشهد JSON أو تنشره كملف HTML مستقل.</p>
    <p style="color:#8b85a3">صنع لكيرا · الإصدار 1.0</p>`);
}
