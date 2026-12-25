import { initEngine, app, select, addAsset, stats } from './engine.js';
import { initUI, loadLocal, loadPrefs, buildDemoScene, saveLocal, runCommand } from './ui.js';
import { renderHierarchy, renderInspector, renderLibrary, renderMaint, log } from './panels.js';

const canvas = document.getElementById('gl');
const viewport = document.getElementById('viewport');

initEngine(canvas, viewport);
initUI();
loadPrefs();

const restored = loadLocal(true);
if (!restored) buildDemoScene();
renderHierarchy(); renderInspector(); renderLibrary(); renderMaint();
app.sceneId = (localStorage.getItem('kira.studio3d.sceneid') || (85304797885261 + Math.floor(Math.random() * 90000000)).toString());
localStorage.setItem('kira.studio3d.sceneid', app.sceneId);
document.getElementById('sceneId').textContent = app.sceneId;

/* small public surface for debugging and automated checks */
window.KIRA = {
  app, select, addAsset, stats, runCommand, saveLocal, buildDemoScene,
  render: () => { renderHierarchy(); renderInspector(); renderLibrary(); renderMaint(); },
  log
};
log('العناصر: ' + app.world.children.length + ' · ثلاثة يعمل · الواجهة جاهزة', 'dim');
