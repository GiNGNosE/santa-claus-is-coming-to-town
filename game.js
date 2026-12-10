// Santa Claus is Coming to Town ― a small original arcade game: steal cars, deliver presents before dawn.
import * as THREE from 'three';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';
import { EffectComposer } from './vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './vendor/jsm/postprocessing/OutputPass.js';
import { GLTFLoader } from './vendor/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from './vendor/jsm/loaders/OBJLoader.js';
import { clone as cloneSkinned } from './vendor/jsm/utils/SkeletonUtils.js';

// ---------- constants ----------
const N = 5, BLOCK = 40, ROAD = 14, PITCH = BLOCK + ROAD;
const HALF = (N * PITCH + ROAD) / 2;          // half size of the town
const START_TIME = 80, THROW_RANGE = 24;
const GOAL = 20;                       // the mission: this many presents before dawn
// what the player has chosen in the settings (kept between visits)
const SET = { master: 0.8, music: 0.7, voice: 1, sfx: 0.8, subs: true, cops: false, lite: false };      // cops: whether the police still come after the last present (off unless switched on in the menu)
try { Object.assign(SET, JSON.parse(localStorage.getItem('santaSet') || '{}')); } catch (e) {}
const mix = {};                        // the mixing desk: sfx, voice and radio each through their own fader, then the master
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const $ = (id) => document.getElementById(id);

// ---------- renderer / scene ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
const MOBILE = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && Math.min(innerWidth, innerHeight) < 600);      // a phone or tablet: touch controls, lighter picture
if (MOBILE) document.body.classList.add('mobile');
renderer.setPixelRatio(Math.min(devicePixelRatio, MOBILE ? 1.5 : 2));
const scene = new THREE.Scene();
const SKY = 0x0d1838;
scene.background = new THREE.Color(SKY);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
scene.fog = new THREE.Fog(SKY, 70, 290);
const camera = new THREE.PerspectiveCamera(58, 1, 0.5, 700);

const hemi = new THREE.HemisphereLight(0x9fb4ff, 0x4a5470, 1.45);
scene.add(hemi);
const moonLight = new THREE.DirectionalLight(0xcfdcff, 1.5);
moonLight.castShadow = true;       // the shadow box follows the player (see update)
moonLight.shadow.mapSize.set(2048, 2048);
Object.assign(moonLight.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 10, far: 260 });
moonLight.shadow.bias = -0.0006; moonLight.shadow.normalBias = 0.6;
scene.add(moonLight.target);
moonLight.position.set(-60, 100, 40);
scene.add(moonLight);

const headlight = new THREE.SpotLight(0xfff0c8, 0, 70, 0.55, 0.6, 1.2);
scene.add(headlight, headlight.target);

// ---------- helpers ----------
const BOX = new THREE.BoxGeometry(1, 1, 1);
const ROOF_HIP = new THREE.ConeGeometry(1, 1, 4).rotateY(Math.PI / 4);
// triangular prism: ridge along z, base at y=-0.5, apex at y=1, width 1.732
const ROOF_GABLE = new THREE.CylinderGeometry(1, 1, 1, 3).rotateX(-Math.PI / 2);
const CONE = new THREE.ConeGeometry(1, 1, 8);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
const BALL = new THREE.SphereGeometry(1, 12, 8);
const TORUS = new THREE.TorusGeometry(0.4, 0.13, 6, 14);

const mats = new Map();
function lam(color) {
  if (!mats.has(color)) mats.set(color, new THREE.MeshLambertMaterial({ color }));
  return mats.get(color);
}
function glow(color) {
  const k = 'g' + color;
  if (!mats.has(k)) { const m = new THREE.MeshBasicMaterial({ color }); m.color.multiplyScalar(1.3); mats.set(k, m); }   // brighter than white, so it blooms
  return mats.get(k);
}
function paint(color) {            // glossy car paint
  const k = 'p' + color;
  if (!mats.has(k)) mats.set(k, new THREE.MeshPhongMaterial({ color, specular: 0x7f8ea8, shininess: 80 }));
  return mats.get(k);
}
// ---------- procedural textures ----------
function canvasTex(size, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 8; }
  return t;
}
const speckle = (g, n, size, colors, max) => {
  for (let i = 0; i < n; i++) { g.fillStyle = pick(colors); g.globalAlpha = rand(0.05, max); g.fillRect(rand(0, size), rand(0, size), rand(1, 3), rand(1, 3)); }
  g.globalAlpha = 1;
};
const BLACK_BANDANA = /[?&]bandana=black\b/.test(location.search), INK_B = BLACK_BANDANA ? '232,232,240' : '70,78,96';      // try-out: ?bandana=black
const TEX = {
  asphalt: canvasTex(512, (g, n) => {          // wet tarmac with grit and streaks of slush
    g.fillStyle = '#c4c4c4'; g.fillRect(0, 0, n, n);
    speckle(g, 9000, n, ['#000', '#222', '#fff'], 0.35);
    for (let i = 0; i < 26; i++) { g.strokeStyle = '#fff'; g.globalAlpha = rand(0.04, 0.14); g.lineWidth = rand(2, 14); g.beginPath(); const y = rand(0, n); g.moveTo(0, y); g.bezierCurveTo(n / 3, y + rand(-30, 30), (2 * n) / 3, y + rand(-30, 30), n, y); g.stroke(); }
    g.globalAlpha = 1;
  }, 1),
  snow: canvasTex(512, (g, n) => {             // soft drifts and the odd sparkle
    g.fillStyle = '#fff'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < 60; i++) { const x = rand(0, n), y = rand(0, n), r = rand(30, 110), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(150,170,215,0.16)'); gr.addColorStop(1, 'rgba(150,170,215,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    speckle(g, 2500, n, ['#8fa6d0', '#ffffff'], 0.3);
  }, 90),
  siding: canvasTex(256, (g, n) => {           // weatherboard with grime near the ground
    g.fillStyle = '#fff'; g.fillRect(0, 0, n, n);
    for (let y = 0; y < n; y += n / 14) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, y, n, 2); g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, y + 2, n, 1); }
    const gr = g.createLinearGradient(0, n * 0.6, 0, n); gr.addColorStop(0, 'rgba(40,40,50,0)'); gr.addColorStop(1, 'rgba(40,40,50,0.3)'); g.fillStyle = gr; g.fillRect(0, 0, n, n);
    speckle(g, 1500, n, ['#000', '#fff'], 0.12);
  }, 0),
  roof: canvasTex(256, (g, n) => {             // rows of tiles
    g.fillStyle = '#fff'; g.fillRect(0, 0, n, n);
    for (let y = 0; y < n; y += n / 16) { g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, y, n, 2); for (let x = (y / (n / 16)) % 2 ? 0 : n / 24; x < n; x += n / 12) g.fillRect(x, y, 1, n / 16); }
  }, 0),
  brick: canvasTex(128, (g, n) => {            // courses of brick for the chimneys
    g.fillStyle = '#d8d0c8'; g.fillRect(0, 0, n, n);
    for (let r = 0; r < 8; r++) for (let c = -1; c < 4; c++) { g.fillStyle = pick(['#c06a52', '#b25c46', '#c9755c', '#a8523e']); g.fillRect(c * 32 + (r % 2 ? 16 : 0) + 1, r * 16 + 1, 30, 14); }
  }, 1),
  bandana: canvasTex(128, (g, n) => {          // cotton with a paisley print: white with grey, or (BLACK_BANDANA) black with white
    g.fillStyle = BLACK_BANDANA ? '#17171d' : '#f1efe9'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < 46; i++) {
      const x = rand(0, n), y = rand(0, n), r = rand(3, 7), a = rand(0, 6.28);
      g.save(); g.translate(x, y); g.rotate(a);
      g.strokeStyle = 'rgba(' + INK_B + ',' + rand(0.45, 0.8) + ')'; g.lineWidth = 1.1;
      g.beginPath(); g.moveTo(0, -r); g.bezierCurveTo(r * 1.1, -r, r * 1.1, r * 0.8, 0, r); g.bezierCurveTo(-r * 0.5, r * 0.5, -r * 0.3, -r * 0.3, 0, -r); g.stroke();
      g.fillStyle = 'rgba(' + INK_B + ',0.6)'; g.fillRect(-0.8, -0.8, 1.6, 1.6);
      g.restore();
    }
    speckle(g, 500, n, BLACK_BANDANA ? ['#000000', '#3a3a44'] : ['#5a6070', '#ffffff'], 0.18);
  }, 2),
  cloth: canvasTex(128, (g, n) => {            // coarse weave for the sack
    g.fillStyle = '#fff'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < n; i += 4) { g.fillStyle = 'rgba(0,0,0,' + rand(0.05, 0.22) + ')'; g.fillRect(i, 0, 2, n); g.fillStyle = 'rgba(0,0,0,' + rand(0.05, 0.2) + ')'; g.fillRect(0, i, n, 2); }
    speckle(g, 900, n, ['#000', '#fff'], 0.2);
  }, 3),
  dot: canvasTex(64, (g, n) => {               // soft round sprite for snowflakes, smoke and sparks
    const gr = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, n, n);
  }, 0),
  sky: canvasTex(256, (g, n) => {              // night sky, paler towards the horizon
    const gr = g.createLinearGradient(0, 0, 0, n); gr.addColorStop(0, '#040816'); gr.addColorStop(0.55, '#0e1a3c'); gr.addColorStop(1, '#27365e');
    g.fillStyle = gr; g.fillRect(0, 0, n, n);
  }, 0),
};
scene.background = TEX.sky;
scene.fog.color.set(0x1a274a);

function box(parent, w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(BOX, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
function mesh(parent, geo, mat, x, y, z) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
const SNOW = 0xf2f6ff;

// ---------- models (all CC0) ----------
// houses: Family House Collection by drummyfish · cars: PSX Style Cars by GGBot
// people: animated characters by Quaternius · trees and props: Kenney Holiday Kit
const CLIPS_ELK = {}, critters = [];      // the reindeer's clips, and the mixers of animals standing about
const MODELS = {}, MAT = {}, CLIPS = {}, CLIPS_F = {}, CLIPS_S = {}, CLIPS_M1 = {};      // CLIPS_M1: the bearded passer-by's own set (walk, run, idle, death...)
// realistic townspeople and police, all on the same kind of skeleton as the stout Santa (credits in assets/models/SOURCES.txt)
const PEOPLE_M = ['p_dude', 'p_gordon', 'p_daren', 'p_daniel', 'p_jamal', 'p_antony'], PEOPLE_F = ['p_jessica', 'p_clare', 'p_katrin', 'p_kelly', 'p_veronica'];      // eleven more townspeople ("LOD Man/Lady" characters by Egunoff, CC BY 4.0)
const MX = ['mx_man1', 'mx_man2', 'mx_woman1', 'mx_cop', 'mx_swat', ...PEOPLE_M, ...PEOPLE_F], MX_PEDS = ['mx_man1', 'mx_man2', 'mx_woman1', ...PEOPLE_M, ...PEOPLE_F];      // CLIPS_S: the stout Santa's own walk, run, wave and standing loop      // CLIPS_F: the same moves made for the women's skeleton, whose arms rest differently
const HUMANS = [];      // the earlier stylised townspeople are no longer loaded: everyone is one of the MX characters below
const CAR_MODELS = ['Car', 'Car2', 'Car3', 'Car4', 'Car5', 'Car5_Police', 'Car5_Taxi', 'Car8', 'Wheel'];
const texLoader = new THREE.TextureLoader();
function tex(url, pixelated) {
  const t = texLoader.load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  if (pixelated) t.magFilter = THREE.NearestFilter; else t.anisotropy = 8;
  return t;
}
// lets snow lie on every surface that faces upwards (roofs, bonnets), whatever the texture underneath
function snowify(mat, lo, hi) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvUp = normalize(mat3(modelMatrix) * objectNormal).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vUp;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 1.0), smoothstep(' + lo.toFixed(2) + ', ' + hi.toFixed(2) + ', vUp));');
  };
  mat.customProgramCacheKey = () => 'snow' + lo + '-' + hi;
  return mat;
}
{
  const holiday = ['tree-snow-a', 'tree-snow-b', 'tree-snow-c', 'tree-decorated-snow', 'snowman', 'snowman-hat', 'present-a-cube', 'present-a-rectangle',
    'present-b-cube', 'present-b-round', 'candy-cane-red', 'candy-cane-green', 'bench', 'snow-pile', 'lantern', 'nutcracker'];
  const gltf = new GLTFLoader(), obj = new OBJLoader();
  await Promise.all([
    ...holiday.map((n) => gltf.loadAsync('./assets/holiday/' + n + '.glb').then((g) => { MODELS[n] = g.scene; })),
    gltf.loadAsync('./assets/models/sleigh.glb').then((g) => { MODELS.sleigh = g.scene; }),
    gltf.loadAsync('./assets/models/elk.glb').then((g) => { MODELS.elk = g.scene; for (const c of g.animations) CLIPS_ELK[c.name] = c; }),
    gltf.loadAsync('./assets/humans/santa.glb').then((g) => { MODELS['h:santa'] = g.scene; for (const c of g.animations) CLIPS_S[c.name] = c; }),
    ...MX.map((n) => gltf.loadAsync('./assets/humans/' + n + '.glb').then((g) => {
      MODELS['h:' + n] = g.scene;
      if (n === 'mx_man1') for (const c of g.animations) CLIPS_M1[c.name] = c;
      g.scene.traverse((o) => { if (o.isMesh) for (const mt of Array.isArray(o.material) ? o.material : [o.material]) { mt.transparent = false; mt.alphaTest = 0.45; mt.depthWrite = true; } });      // hair and beards are cut-outs, not glass
    })),
    ...HUMANS.map((n) => gltf.loadAsync('./assets/humans/' + n + '.glb?v=2').then((g) => { MODELS['h:' + n] = g.scene; for (const c of g.animations) (n.startsWith('woman') ? CLIPS_F : CLIPS)[c.name] = c; })),
    ...[1, 2, 3, 4, 5, 6].map((i) => obj.loadAsync('./assets/houses/house' + i + '_baked.obj').then((g) => { MODELS['o:house' + i] = g; })),
    ...CAR_MODELS.map((n) => obj.loadAsync('./assets/psxcars/' + n + '.obj').then((g) => { MODELS['o:' + n] = g; })),
  ]);
  let holidayMat = null;
  for (const n of holiday) MODELS[n].traverse((o) => {
    if (!o.isMesh) return;
    holidayMat ??= new THREE.MeshStandardMaterial({ map: o.material.map, roughness: 0.85, metalness: 0 });
    o.material = holidayMat;
  });
  MAT.houses = ['a', 'b', 'c'].map((v) => {
    const mat = snowify(new THREE.MeshLambertMaterial({ emissive: 0x000000 }), 0.3, 0.7);
    mat.map = texLoader.load('./assets/houses/house_' + v + '_bake.jpg', (t) => {
      const n = 512, c = document.createElement('canvas');
      c.width = c.height = n;
      const g = c.getContext('2d');
      g.drawImage(t.image, 0, 0, n, n);
      const d = g.getImageData(0, 0, n, n), q = d.data;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const i = (y * n + x) * 4, inWindow = x > n * 0.765 && x < n * 0.995 && y > n * 0.008 && y < n * 0.482;      // where the atlas keeps its windows
        const e = inWindow ? Math.pow(1 - (q[i] + q[i + 1] + q[i + 2]) / 765, 1.4) : 0;                              // dark glass glows, pale frames do not
        q[i] = 255 * e; q[i + 1] = 196 * e; q[i + 2] = 110 * e;
      }
      g.putImageData(d, 0, 0);
      mat.emissiveMap = new THREE.CanvasTexture(c);
      mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      mat.emissive.set(0xffffff); mat.emissiveIntensity = 1.25;
      mat.needsUpdate = true;
    });
    mat.map.colorSpace = THREE.SRGBColorSpace; mat.map.anisotropy = 8;
    return mat;
  });
  MAT.housesDark = MAT.houses.map((lit) => { const d = snowify(new THREE.MeshLambertMaterial(), 0.3, 0.7); d.map = lit.map; return d; });      // nobody home
  MAT.wheel = new THREE.MeshLambertMaterial({ map: tex('./assets/psxcars/wheel.png', false) });
  MAT.cars = {};
}
// realistic guns, cars and decorations (Sketchfab, CC-BY - credits in assets/models/SOURCES.txt)
{
  const gl = new GLTFLoader();
  await Promise.all(['police', 'priora', 'vaz', 'revuelto', 'ak', 'uzi', 'shotgun', 'rpg', 'glock', 'house_a', 'house_b', 'house_c'].map(async (n) => {
    const sc = (await gl.loadAsync('./assets/models/' + n + '.glb?v=2')).scene;
    const junk = [];
    sc.traverse((o) => {
      if (!o.isMesh) return;
      if (n === 'vaz' && o.material.name === 'initialShadingGroup') { junk.push(o); return; }      // the square of road the car was photographed on
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = !o.isSkinnedMesh;
      if (n === 'rpg' && o.material.name === 'rocket') { junk.push(o); return; }        // a spare round that floats beside the launcher
      const m = o.material;
      if (n === 'revuelto') { o.receiveShadow = false; if (/Emission_Red/.test(m.name)) { m.emissive.set(0xff1a1a); m.emissiveIntensity = 1.6; } if (/HeadLights|Emitter/.test(m.name)) { m.emissive.set(0xfff0c8); m.emissiveIntensity = 1.4; } if (/car_paint|CarPaint/.test(m.name)) { m.metalness = 0.55; m.roughness = 0.22; } }
      if (m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = 0.55; m.color.set(0x1a2230); }      // plain tinted glass: no extra render pass
      if (n.startsWith('house') && !/glass/i.test(m.name) && !m.userData.snow) { m.userData.snow = true; snowify(m, 0.35, 0.75); }      // snow lies on the roofs
      let stripped = false;
      for (const k of ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (m[k] && m[k].channel > 0) { m[k] = null; stripped = true; }      // extra uv sets the renderer cannot address
      if (stripped) { m.metalness = 0.35; m.roughness = 0.5; if (m.emissive) m.emissive.set(0); }
    });
    for (const o of junk) o.parent.remove(o);
    MODELS['g:' + n] = sc;
  }));
}
// a downloaded model turned by `yaw` (and `roll`), scaled to `len` metres along z, centred, standing on y = 0
function fitModel(name, len, yaw = 0, roll = 0) {
  const m = cloneSkinned(MODELS['g:' + name]), pivot = new THREE.Group(), g = new THREE.Group();
  pivot.add(m); pivot.rotation.set(0, yaw, roll); g.add(pivot);
  g.updateMatrixWorld(true);
  let bb = new THREE.Box3().setFromObject(g);
  pivot.scale.setScalar(len / (bb.max.z - bb.min.z));
  g.updateMatrixWorld(true);
  bb = new THREE.Box3().setFromObject(g);
  pivot.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  g.updateMatrixWorld(true);
  return g;
}
function carMat(file) {
  return (MAT.cars[file] ??= snowify(new THREE.MeshStandardMaterial({ map: tex('./assets/psxcars/' + file, false), metalness: 0.5, roughness: 0.34 }), 0.82, 0.98));
}
// a copy of a model scaled so that it is `height` metres tall (or `length` metres long), standing on the ground
function prop(name, size, axis = 'y') {
  const m = MODELS[name].clone(true), bb = new THREE.Box3().setFromObject(m);
  const k = size / (bb.max[axis] - bb.min[axis]);
  m.scale.setScalar(k);
  m.position.y = -bb.min.y * k;
  const g = new THREE.Group();
  g.add(m);
  return g;
}

// Santa's landing spot in the park: the sleigh and the reindeer [x, z, heading, clip, start time]
const SLEIGH = { len: 3.5, axis: 'z', x: -4.1, z: 12.3, ry: 0.5, pitch: 0.1, roll: 0.24 };
const DEER = [[4.2, 12.4, 2.5, 'Stand_Eating_01', 0], [7.6, 12.8, -2.2, 'Stand_Breathing_01', 1.3], [2.6, 9.2, 0.9, 'Lying_Breathing_01', 0.6]];
// ---------- town ----------
const colliders = [];   // axis-aligned boxes {x0,x1,z0,z1}
const houses = [];
const bulbs = [];       // fairy lights, drawn as two instanced meshes
function addCollider(x, z, hw, hd) { colliders.push({ x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd }); }
const BULB_COLORS = [0xff4040, 0xffd45e, 0x4fd0ff, 0x6dff7a, 0xff7ae0];
const WARM = [0xffe2a0];
function bulb(x, y, z, c) { bulbs.push({ x, y, z, c }); }
function lightString(x0, y0, z0, x1, y1, z1, n, sag, palette) {
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    bulb(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - Math.sin(t * Math.PI) * sag, z0 + (z1 - z0) * t, palette[i % palette.length]);
  }
}

const town = new THREE.Group();   // static scenery, merged per material after it is built

// photographed surfaces and a night street for reflections (Poly Haven, CC0 - see assets/pbr/SOURCES.txt)
const photo = (file, srgb, repeat) => {
  const t = new THREE.TextureLoader().load('./assets/pbr/' + file);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.repeat.set(repeat, repeat);
  return t;
};
new THREE.TextureLoader().load('./assets/pbr/preller_drive.jpg', (t) => {
  t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromEquirectangular(t).texture;
  scene.environmentIntensity = 0.55;
  t.dispose(); pm.dispose();
});
TEX.asphalt = photo('asphalt_snow_diff.jpg', true);
{
  const nor = photo('asphalt_snow_nor_gl.jpg'), rough = photo('asphalt_snow_rough.jpg');
  for (const c of [0x454d61, 0x343b4c]) mats.set(c, new THREE.MeshStandardMaterial({ color: c === 0x454d61 ? 0x9aa2b4 : 0x848c9e, map: TEX.asphalt, normalMap: nor, roughnessMap: rough, roughness: 0.9, metalness: 0 }));
  const GROUND_TILES = (HALF * 2 + 600) / 7;
  TEX.snow = photo('snow_02_diff.jpg', true, GROUND_TILES);
  mats.set(0xe3ebf9, new THREE.MeshStandardMaterial({ color: 0xe9eefa, map: TEX.snow, normalMap: photo('snow_02_nor_gl.jpg', false, GROUND_TILES), normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.82, metalness: 0 }));
}
const ground = mesh(scene, new THREE.PlaneGeometry(HALF * 2 + 600, HALF * 2 + 600), lam(0xe3ebf9), 0, 0, 0);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
const roadC = (k) => -HALF + ROAD / 2 + k * PITCH;
const blockPos = (i) => -HALF + ROAD + BLOCK / 2 + i * PITCH;
// what stands on each block, rows north to south: h houses, p park, s shops, a flats, c church, g petrol station, l car park, y goods yard, S school (two blocks and the street between them)
const PLAN = ['hhhhc', 'hahSS', 'ghpsh', 'hlsah', 'hhhhy'];
const CLOSED = [{ k: 4, l: 1 }];      // streets taken out: the north-south street k, between cross streets l and l+1
const roadIdx = (v) => Math.round((v + HALF - ROAD / 2) / PITCH);
const edgeShut = (ax, az, bx, bz) => Math.abs(ax - bx) < 1 && CLOSED.some((c) => c.k === roadIdx(ax) && c.l === Math.min(roadIdx(az), roadIdx(bz)));
const shutAt = (x, z) => CLOSED.some((c) => Math.abs(x - roadC(c.k)) < ROAD / 2 + 1 && z > roadC(c.l) + ROAD / 2 - 1 && z < roadC(c.l + 1) - ROAD / 2 + 1);

for (let k = 0; k <= N; k++) {
  const c = roadC(k);
  box(town, HALF * 2, 0.04, ROAD, lam(0x454d61), 0, 0.02, c);
  box(town, ROAD, 0.04, HALF * 2, lam(0x454d61), c, 0.021, 0);
  for (const o of [-3.2, 3.2]) {      // tyre tracks through the slush
    box(town, HALF * 2, 0.04, 1.6, lam(0x343b4c), 0, 0.03, c + o);
    box(town, 1.6, 0.04, HALF * 2, lam(0x343b4c), c + o, 0.031, 0);
  }
}
// zebra crossings
for (let k = 0; k <= N; k++) for (let l = 0; l <= N; l++) {
  const cx = roadC(k), cz = roadC(l);
  for (let s = -2; s <= 2; s++) {
    if (k < N) box(town, 2.6, 0.04, 1.0, lam(0xaab3c6), cx + ROAD / 2 + 3, 0.045, cz + s * 2.3);
    if (l < N) box(town, 1.0, 0.04, 2.6, lam(0xaab3c6), cx + s * 2.3, 0.045, cz + ROAD / 2 + 3);
  }
}
for (const c of CLOSED) {      // the closed street is paved over and under snow like the blocks beside it
  const z = (roadC(c.l) + roadC(c.l + 1)) / 2;
  box(town, ROAD + 2.3, 0.16, BLOCK + 3, lam(0x8791a6), roadC(c.k), 0.08, z); box(town, ROAD + 3, 0.215, BLOCK + 2.3, lam(0xeaf0fb), roadC(c.k), 0.1075, z);
}
// town limits
addCollider(0, -HALF - 5, HALF + 10, 5); addCollider(0, HALF + 5, HALF + 10, 5);
addCollider(-HALF - 5, 0, 5, HALF + 10); addCollider(HALF + 5, 0, 5, HALF + 10);

const WALLS = [0xc9b79c, 0xa8b4c4, 0xd9c7b0, 0x9fb0a0, 0xc49a8a, 0xe0d8c8, 0x8f9fb8, 0xb7a58f];
const ROOFS = [0x4a5568, 0x6b4a3f, 0x3f5a52, 0x55506a];
for (const c of WALLS) lam(c).map = TEX.siding;
for (const c of ROOFS) lam(c).map = TEX.roof;
const SIGNS = [0x2fae8f, 0xe2553b, 0x3b7dd8, 0xf0a53a];

const HOUSE_S = 3.7;        // the house models are about 4 units wide
// windows: lamps on behind the glass where somebody is home, dark panes where nobody is
const GLASS_LIT = new THREE.MeshStandardMaterial({ color: 0x3a2a14, emissive: 0xffb45e, emissiveIntensity: 1.5, roughness: 0.5 });
const GLASS_DARK = new THREE.MeshStandardMaterial({ color: 0x0b1222, roughness: 0.12, metalness: 0.7 });
const HOUSE_FIT = [['house_a', 14.5], ['house_b', 12], ['house_c', 12]];      // [model, widest it may be on its plot]
let brickMat = null;
const _hray = new THREE.Raycaster();
function makeHouse(x, z, face) {
  const [name, maxW] = pick(HOUSE_FIT), home = Math.random() < 0.7, m = MODELS['g:' + name].clone(true);
  m.traverse((o) => { if (o.isMesh && /glass/i.test(o.material.name)) o.material = home ? GLASS_LIT : GLASS_DARK; });
  const bb = new THREE.Box3().setFromObject(m);
  m.scale.setScalar(Math.min(maxW / (bb.max.x - bb.min.x), 11.5 / (bb.max.z - bb.min.z), 1.1));
  m.rotation.y = face;
  m.updateMatrixWorld(true);
  bb.setFromObject(m);
  m.position.set(x - (bb.min.x + bb.max.x) / 2, 0.12 - bb.min.y, z - (bb.min.z + bb.max.z) / 2);       // centred on the plot, standing on the ground
  town.add(m);
  m.updateMatrixWorld(true);
  bb.setFromObject(m);
  const w = bb.max.x - bb.min.x, d = bb.max.z - bb.min.z, cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
  addCollider(cx, cz, w / 2 - 0.5, d / 2 - 0.5);
  const front = Math.cos(face);      // +1: the plot faces +z
  if (Math.random() < 0.8) {         // fairy lights strung along the street side
    const pal = Math.random() < 0.3 ? WARM : BULB_COLORS, zf = cz + front * (d / 2 + 0.1);
    lightString(bb.min.x + 0.8, 2.6, zf, bb.max.x - 0.8, 2.6, zf, Math.round(w / 1.1), 0.3, pal);
  }
  if (Math.random() < 0.4) {
    const cane = prop(pick(['candy-cane-red', 'candy-cane-green']), 1.6);
    cane.position.set(cx + pick([-1, 1]) * rand(1.5, 3), 0.2, cz + front * (d / 2 + 1.2));
    town.add(cane);
  }
  // a brick chimney where the roof is highest near the middle of the house
  let best = null;
  for (const ox of [0, -1.5, 1.5, -3, 3]) for (const oz of [0, -1.2, 1.2]) {
    _hray.set(new THREE.Vector3(cx + ox, 60, cz + oz), new THREE.Vector3(0, -1, 0));
    const hit = _hray.intersectObject(m, true)[0];
    if (hit && (!best || hit.point.y > best.y + 0.05)) best = hit.point.clone();
  }
  best ??= new THREE.Vector3(cx, bb.max.y, cz);
  brickMat ??= snowify(new THREE.MeshStandardMaterial({ color: 0x8a4a3a, map: TEX.brick, roughness: 0.9 }), 0.35, 0.75);
  box(town, 1.0, 2.0, 1.0, brickMat, best.x, best.y + 0.55, best.z);
  box(town, 0.7, 0.12, 0.7, lam(0x0c0c0e), best.x, best.y + 1.57, best.z);
  houses.push({ home, front, mesh: m, x: cx, z: cz, w, d, eave: bb.max.y * 0.5, chimney: new THREE.Vector3(best.x, best.y + 1.7, best.z), door: new THREE.Vector3(cx, 0, cz + front * (d / 2 + 1.8)), done: false });
}
function makeHouseOld(x, z, face) {
  const m = MODELS['o:house' + pick([1, 2, 3, 4, 5, 6])].clone(true), home = Math.random() < 0.7, mi = Math.floor(rand(0, 3)), mat = (home ? MAT.houses : MAT.housesDark)[mi];
  m.traverse((o) => { if (o.isMesh) o.material = mat; });
  m.scale.setScalar(HOUSE_S);
  m.rotation.y = face;
  m.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(m);
  m.position.set(x - (bb.min.x + bb.max.x) / 2, 0.15 - bb.min.y, z - (bb.min.z + bb.max.z) / 2);       // centred on the plot, standing on the ground
  town.add(m);
  m.updateMatrixWorld(true);
  bb.setFromObject(m);
  const w = bb.max.x - bb.min.x, d = bb.max.z - bb.min.z, cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
  addCollider(cx, cz, w / 2 - 0.5, d / 2 - 0.5);
  const front = Math.cos(face);      // +1: the plot faces +z
  if (Math.random() < 0.8) {         // fairy lights strung along the street side
    const pal = Math.random() < 0.3 ? WARM : BULB_COLORS, zf = cz + front * (d / 2 + 0.1);
    lightString(bb.min.x + 0.8, 2.9, zf, bb.max.x - 0.8, 2.9, zf, Math.round(w / 1.1), 0.3, pal);
  }
  if (Math.random() < 0.4) {
    const cane = prop(pick(['candy-cane-red', 'candy-cane-green']), 1.6);
    cane.position.set(cx + pick([-1, 1]) * rand(1.5, 3), 0.2, cz + front * (d / 2 + 1.2));
    town.add(cane);
  }
  // a warm glow in a couple of windows' worth of wall, so the street does not look abandoned
  houses.push({ home, front, mesh: m, x: cx, z: cz, w, d, eave: bb.max.y * 0.5, chimney: new THREE.Vector3(cx, bb.max.y + 0.3, cz), door: new THREE.Vector3(cx, 0, cz + front * (d / 2 + 1.8)), done: false });
}

function makeTree(x, z, s, lights) {
  const big = s > 2, h = big ? 17 : 6.2 * s;
  const g = prop(big ? 'tree-decorated-snow' : pick(['tree-snow-a', 'tree-snow-b', 'tree-snow-c']), h);
  g.position.set(x, 0.15, z);
  g.rotation.y = rand(0, 6.28);
  for (let k = 0; k < lights; k++) {
    const y = rand(0.25, 0.85) * h, r = (h - y) * 0.26, a = rand(0, 6.28);
    bulb(x + Math.cos(a) * r, y, z + Math.sin(a) * r, pick(BULB_COLORS));
  }
  town.add(g);
  addCollider(x, z, big ? 1.6 : 0.5 * s, big ? 1.6 : 0.5 * s);
  return g;
}

function makeSnowman(x, z) {
  const g = prop(pick(['snowman', 'snowman-hat']), 2.1);
  g.position.set(x, 0.2, z);
  g.rotation.y = rand(0, 6.28);
  town.add(g);
}

function pole(x, z, h) {
  mesh(town, CYL, lam(0x2a3040), x, h / 2, z).scale.set(0.12, h, 0.12);
  addCollider(x, z, 0.25, 0.25);
}

// ---------- the rest of the town: shops, flats, a church, a school, a petrol station, yards ----------
const WIN_LIT = GLASS_LIT.clone(), WIN_DARK = GLASS_DARK.clone();      // the house models' glass has no texture coordinates, so these boxes cannot share its material when the town is merged
const roofs = [];        // every roof Santa can stand on: the houses, and the flat tops of everything built below
const pumps = [], caches = [], lotCars = [];      // petrol pumps that go up, parcels left on high roofs, cars standing in yards [x, z, heading, type]
function wallTex(draw) {
  const c = document.createElement('canvas'); c.width = c.height = 512; draw(c.getContext('2d'), 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
const bricks = (g, n) => {
  g.fillStyle = '#a8a29a'; g.fillRect(0, 0, n, n);
  for (let r = 0; r < 64; r++) for (let c = -1; c < 32; c++) { const v = 168 + Math.floor(rand(0, 70)); g.fillStyle = 'rgb(' + v + ',' + (v - 6) + ',' + (v - 12) + ')'; g.fillRect(c * 16 + (r % 2 ? 8 : 0) + 1, r * 8 + 1, 14, 6); }
  const gr = g.createLinearGradient(0, 0, 0, n); gr.addColorStop(0, 'rgba(0,0,0,0.12)'); gr.addColorStop(0.3, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, n, n);
};
// a facade of 4 x 4 windows, one cell 3 m wide and one storey (3.2 m) high; some rooms are lit
const LIT = Array.from({ length: 16 }, () => Math.random() < 0.55);
const eachWindow = (f) => { for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) f(c * 128 + 34, r * 128 + 26, LIT[r * 4 + c]); };
const facadeMap = wallTex((g, n) => {
  bricks(g, n);
  eachWindow((x, y, on) => {
    g.fillStyle = '#f2ede4'; g.fillRect(x - 5, y - 5, 70, 82);
    if (on) { const gr = g.createLinearGradient(0, y, 0, y + 72); gr.addColorStop(0, '#ffe2a0'); gr.addColorStop(1, '#e8a04a'); g.fillStyle = gr; } else g.fillStyle = '#10182a';
    g.fillRect(x, y, 60, 72);
    if (on) { g.fillStyle = 'rgba(150,60,40,0.55)'; g.fillRect(x, y, 13, 72); g.fillRect(x + 47, y, 13, 72); }
    else { g.fillStyle = 'rgba(120,150,210,0.2)'; g.beginPath(); g.moveTo(x + 8, y + 72); g.lineTo(x + 40, y); g.lineTo(x + 54, y); g.lineTo(x + 22, y + 72); g.fill(); }
    g.fillStyle = '#f2ede4'; g.fillRect(x + 28, y, 4, 72); g.fillRect(x, y + 34, 60, 4);
    g.fillStyle = '#ffffff'; g.fillRect(x - 9, y + 76, 78, 7);
  });
});
const facadeGlow = wallTex((g, n) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, n, n);
  eachWindow((x, y, on) => {
    if (!on) return;
    g.fillStyle = '#ffb45e'; g.fillRect(x, y, 60, 72);
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(x, y, 13, 72); g.fillRect(x + 47, y, 13, 72);
    g.fillStyle = '#000'; g.fillRect(x + 28, y, 4, 72); g.fillRect(x, y + 34, 60, 4);
  });
});
const FACADES = [0xb8705a, 0xcbb08c, 0x9aa0aa, 0x9c5c4a, 0xd9cfbc].map((c) => new THREE.MeshStandardMaterial({ color: c, map: facadeMap, emissive: 0xffffff, emissiveMap: facadeGlow, emissiveIntensity: 1.15, roughness: 0.92 }));
const brickMap = wallTex(bricks);
const ribMap = wallTex((g, n) => {
  g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, n, n);
  for (let x = 0; x < n; x += 32) { g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x, 0, 6, n); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x + 6, 0, 4, n); }
  speckle(g, 2500, n, ['#000', '#fff'], 0.12);
});
const tiledMats = new Map();
// a wall material whose texture is laid out in world space when the town is merged (see the merge step)
function tiled(color, map = brickMap, tu = 12, tv = 12.8) {
  const k = color + map.uuid;
  if (!tiledMats.has(k)) { const m = new THREE.MeshStandardMaterial({ color, map, roughness: 0.9 }); m.userData.tile = [tu, tv]; tiledMats.set(k, m); }
  return tiledMats.get(k);
}
const shopGlass = [0, 1].map(() => {
  const t = wallTex((g, n) => {
    const gr = g.createLinearGradient(0, 0, 0, n); gr.addColorStop(0, '#fff0c0'); gr.addColorStop(1, '#f0a850'); g.fillStyle = gr; g.fillRect(0, 0, n, n);
    for (let s = 0; s < 3; s++) {
      g.fillStyle = 'rgba(70,40,20,0.8)'; g.fillRect(0, 150 + s * 120, n, 8);
      for (let x = 10; x < n; x += rand(28, 60)) { const h = rand(30, 80); g.fillStyle = pick(['rgba(160,40,40,0.75)', 'rgba(40,90,60,0.75)', 'rgba(60,60,120,0.7)', 'rgba(90,50,20,0.75)', 'rgba(230,230,240,0.6)']); g.fillRect(x, 150 + s * 120 - h, rand(14, 26), h); }
    }
    g.fillStyle = '#1f6a3a'; g.beginPath(); g.moveTo(80, 40); g.lineTo(130, 142); g.lineTo(30, 142); g.fill();
    for (let i = 0; i < 12; i++) { g.fillStyle = pick(['#ff4040', '#ffe060', '#60d0ff']); g.beginPath(); g.arc(80 + rand(-1, 1) * 30, rand(70, 138), 4, 0, 6.3); g.fill(); }
    g.fillStyle = '#2a2018'; for (let x = 0; x <= n; x += 170) g.fillRect(x - 4, 0, 8, n);
    g.fillRect(0, 0, n, 10); g.fillRect(0, n - 10, n, 10);
  });
  const m = new THREE.MeshBasicMaterial({ map: t }); m.color.multiplyScalar(1.1);
  return m;
});
const signMats = new Map();
function signMat(text, fg = '#ffffff', bg = '#c8202a') {
  const key = text + fg + bg;
  if (signMats.has(key)) return signMats.get(key);
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(9, 9, 494, 110);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let px = 84; g.font = '900 ' + px + 'px "Arial Black", Impact, "Helvetica Neue", sans-serif';
  const tw = g.measureText(text).width;
  if (tw > 440) { px = Math.floor(px * 440 / tw); g.font = '900 ' + px + 'px "Arial Black", Impact, "Helvetica Neue", sans-serif'; }
  g.fillText(text, 256, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.MeshBasicMaterial({ map: t }); m.color.multiplyScalar(1.15);
  signMats.set(key, m);
  return m;
}
// advertising: a picture from assets/ads on a self-lit panel
const adMats = new Map(), adSpots = [];      // adSpots: where the big hoardings stand (Santa remarks on the first one he sees)
function adMat(name) {
  if (!adMats.has(name)) { const t = texLoader.load('./assets/ads/' + name + '.jpg'); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const m = new THREE.MeshBasicMaterial({ map: t }); m.color.setScalar(0.92); adMats.set(name, m); }
  return adMats.get(name);
}
// a roadside hoarding on two steel legs, 2:1, readable from both sides; alongX: the panel runs east-west
function billboard(x, z, alongX, w, name, base = 4.2) {
  const h = w / 2, y = base + h / 2, T = 0.3;
  const put = (bw, bh, bd, mat, ox, oy, oz) => box(town, alongX ? bw : bd, bh, alongX ? bd : bw, mat, x + (alongX ? ox : oz), oy, z + (alongX ? oz : ox));
  adSpots.push(Object.assign(new THREE.Vector3(x, y, z), { alongX, w }));
  for (const a of [-w * 0.3, w * 0.3]) { put(0.45, base, 0.45, STEEL, a, base / 2 + 0.2, 0); addCollider(x + (alongX ? a : 0), z + (alongX ? 0 : a), 0.35, 0.35); }
  put(w + 0.5, h + 0.5, T - 0.08, TRIM, 0, y, 0);                       // the frame
  put(w, h, T, adMat(name), 0, y, 0);
  put(w + 0.5, 0.12, T + 0.5, SNOWTOP, 0, y + h / 2 + 0.31, 0);
  put(w + 0.3, 0.1, 1.5, TRIM, 0, base - 0.25, 0);                      // the catwalk under it
  for (let k = -2; k <= 2; k++) for (const s of [-1, 1]) put(0.5, 0.14, 0.14, glow(0xfff0c8), k * w / 5, base - 0.12, s * 0.68);      // the lamps that light it from below
}
function wallQuad(mat, w, h, x, y, z, ry, u0, v0, nu, nv) {
  const geo = new THREE.PlaneGeometry(w, h), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * nu, v0 + uv.getY(i) * nv);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.y = ry;
  town.add(m);
}
const TRIM = lam(0x2a2e38), SNOWTOP = lam(0xeaf0fb), TARMAC = lam(0x454d61), STEEL = lam(0x8a9099), WOOD = lam(0x7a5230);
const GROUNDS = [0x3a3f4c, 0x4a3a34, 0x2f4a44, 0x55506a, 0x5a4a3a].map((c) => lam(c));
const PLAINS = [0xb8705a, 0xcbb08c, 0x9c5c4a, 0xd9cfbc, 0xa9b0b8];
// a flat-roofed building; its roof is somewhere to stand
function building(x, z, w, d, h, o = {}) {
  const top = h + 0.1, base = o.shop ? 3.6 : 0;
  if (o.plain) box(town, w, h, d, o.plain, x, 0.1 + h / 2, z);
  else {
    const mat = o.mat || pick(FACADES), hh = h - base, nv = Math.max(1, Math.round(hh / 3.2)), v0 = Math.floor(rand(0, 4)) / 4;
    if (base) box(town, w, base, d, o.ground || pick(GROUNDS), x, 0.1 + base / 2, z);
    for (const [ry, ww, px, pz] of [[0, w, x, z + d / 2], [Math.PI, w, x, z - d / 2], [Math.PI / 2, d, x + w / 2, z], [-Math.PI / 2, d, x - w / 2, z]])
      wallQuad(mat, ww, hh, px, 0.1 + base + hh / 2, pz, ry, Math.floor(rand(0, 4)) / 4, v0, Math.max(1, Math.round(ww / 3)) / 4, nv / 4);
  }
  box(town, w + 0.3, 0.3, d + 0.3, TRIM, x, top + 0.05, z);          // cornice
  box(town, w - 0.5, 0.14, d - 0.5, SNOWTOP, x, top + 0.2, z);         // snow lying on the roof
  addCollider(x, z, w / 2, d / 2);
  const r = { x, z, w, d, eave: top + 0.27, flat: top + 0.27, home: false, bld: true };
  roofs.push(r);
  if (!o.bare) {
    for (let k = 0; k < 1 + Math.floor(w * d / 90); k++) {              // plant on the roof
      const ax = x + rand(-1, 1) * (w / 2 - 1.6), az = z + rand(-1, 1) * (d / 2 - 1.6);
      if (Math.random() < 0.6) box(town, 1.5, 0.9, 1.1, STEEL, ax, r.flat + 0.45, az);
      else { mesh(town, CYL, STEEL, ax, r.flat + 0.5, az).scale.set(0.28, 1, 0.28); mesh(town, CONE, TRIM, ax, r.flat + 1.15, az).scale.set(0.45, 0.3, 0.45); }
    }
    if (h > 9 && Math.random() < 0.7) {                                 // a wooden water tank
      const tx = x + pick([-1, 1]) * (w / 2 - 2.4), tz = z + pick([-1, 1]) * (d / 2 - 2.4);
      for (const a of [-0.8, 0.8]) for (const b of [-0.8, 0.8]) box(town, 0.16, 1.3, 0.16, TRIM, tx + a, r.flat + 0.65, tz + b);
      mesh(town, CYL, WOOD, tx, r.flat + 2.4, tz).scale.set(1.3, 2.2, 1.3);
      mesh(town, CONE, SNOWTOP, tx, r.flat + 3.9, tz).scale.set(1.5, 0.8, 1.5);
    }
  }
  return r;
}
const FACE = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
// a box against one face of a building: `along` metres along the wall from its middle, `out` metres proud of it
function onFace(b, face, wl, h, dp, mat, along, y, out) {
  const [fx, fz] = FACE[face];
  return box(town, fz ? wl : dp, h, fz ? dp : wl, mat, b.x + fx * (b.w / 2 + out) + (fz ? along : 0), y, b.z + fz * (b.d / 2 + out) + (fx ? along : 0));
}
const SHOPS = [['DINER', '#ffffff', '#c8202a'], ['LIQUOR', '#ffe14d', '#1b3a8c'], ['PAWN SHOP', '#111111', '#ffcf3a'], ['TOYS', '#ffffff', '#1f9d55'], ['PIZZA', '#ffffff', '#d2452a'],
  ['DONUTS', '#ffffff', '#d8408a'], ['HARDWARE', '#ffffff', '#3a4250'], ['BAR', '#ff7ae0', '#14141c'], ['BOOKS', '#f6e7c0', '#5a3a22'], ['CAFE', '#ffffff', '#7a4a2a'], ['BAKERY', '#5a2a10', '#f6d9a0'],
  ['RECORDS', '#ffe14d', '#22222a'], ['GUNS & AMMO', '#ffffff', '#5a1010'], ['FLOWERS', '#ffffff', '#b0407a'], ['CINEMA', '#ffe14d', '#7a1420'], ['BARBER', '#ffffff', '#23408c'], ['TATTOO', '#7af0c0', '#16161e']].sort(() => Math.random() - 0.5);
SHOPS.unshift(['FRIED CHICKEN', '#ffffff', '#c8102e']);      // always in town: at Christmas, in Japan, there is a queue outside
let chickenSpot = null;
let shopN = 0;
const AWNINGS = [0xb8262e, 0x1f6f4a, 0x23408c, 0xd89a20, 0x7a2a5a].map((c) => lam(c));
function shopfront(b, face, sign = SHOPS[shopN++ % SHOPS.length], roofSign = false) {
  const [fx, fz] = FACE[face], len = fz ? b.w : b.d;
  if (sign[0] === 'FRIED CHICKEN' && !chickenSpot) chickenSpot = { x: b.x + fx * (b.w / 2 + 2), z: b.z + fz * (b.d / 2 + 2) };
  onFace(b, face, len - 3.4, 2.1, 0.12, pick(shopGlass), -1.0, 1.5, 0.02);
  onFace(b, face, 1.3, 2.4, 0.14, lam(0x3a2a20), len / 2 - 1.2, 1.4, 0.02);
  onFace(b, face, 0.8, 1.0, 0.1, WIN_LIT, len / 2 - 1.2, 1.8, 0.08);
  const aw = onFace(b, face, len - 0.6, 0.12, 1.5, pick(AWNINGS), 0, 2.85, 0.72);
  if (fz) aw.rotation.x = fz * 0.22; else aw.rotation.z = -fx * 0.22;
  onFace(b, face, Math.min(len - 1, 6.4), 0.95, 0.16, signMat(...sign), 0, 3.58, 0.03);
  if (roofSign) {                                                       // big letters standing on the roof
    onFace(b, face, Math.min(len - 2, 7), 1.7, 0.2, signMat(...sign), 0, b.flat + 1.5, -0.5);
    for (const a of [-2, 2]) onFace(b, face, 0.14, 0.8, 0.14, TRIM, a, b.flat + 0.35, -0.5);
  }
  if (Math.random() < 0.7) {
    const e = len / 2 - 0.6, ox = b.x + fx * (b.w / 2 + 1.5), oz = b.z + fz * (b.d / 2 + 1.5);
    lightString(ox - (fz ? e : 0), 2.6, oz - (fx ? e : 0), ox + (fz ? e : 0), 2.6, oz + (fx ? e : 0), Math.round(len / 0.9), 0.15, Math.random() < 0.5 ? WARM : BULB_COLORS);
  }
}
function dumpster(x, z) { box(town, 2.1, 1.3, 1.1, lam(0x2f5a44), x, 0.85, z); box(town, 2.2, 0.12, 1.2, SNOWTOP, x, 1.56, z); addCollider(x, z, 1.05, 0.55); }
function crates(x, z, n = 3) { for (let k = 0; k < n; k++) { const s = rand(0.7, 1.1); box(town, s, s, s, WOOD, x + rand(-0.9, 0.9), 0.2 + s / 2 + (k === n - 1 && n > 2 ? 0.8 : 0), z + rand(-0.9, 0.9)).rotation.y = rand(0, 1); } addCollider(x, z, 1.1, 1.1); }
function lampPost(x, z, h = 6) { pole(x, z, h); box(town, 1.2, 0.12, 0.3, TRIM, x, h, z); mesh(town, BALL, glow(0xffe2a0), x + 0.5, h - 0.15, z).scale.setScalar(0.3); mesh(town, BALL, glow(0xffe2a0), x - 0.5, h - 0.15, z).scale.setScalar(0.3); }
// a parcel somebody left on a high roof: worth a few seconds to whoever gets up there
function makeCache(r, ox = 0, oz = 0) {
  const g = prop(pick(['present-a-cube', 'present-b-cube', 'present-b-round']), 1.0);
  mesh(g, BALL, glow(0xffd45e), 0, 1.5, 0).scale.setScalar(0.16);
  g.position.set(r.x + ox, r.flat, r.z + oz);
  scene.add(g);
  caches.push({ x: r.x + ox, z: r.z + oz, roof: r, g, wait: 0 });
}
// a stall of the Christmas market
function stall(x, z, turned = false) {
  const g = new THREE.Group(), col = pick([0xb8262e, 0x1f6f4a, 0x23408c]);
  box(g, 3.2, 1.0, 1.3, WOOD, 0, 0.5, 0);
  for (const a of [-1.5, 1.5]) for (const b of [-0.6, 0.6]) box(g, 0.12, 2.6, 0.12, WOOD, a, 1.3, b);
  for (let k = 0; k < 6; k++) { const m = box(g, 0.6, 0.08, 1.2, k % 2 ? lam(0xf0f0f0) : lam(col), -1.5 + k * 0.6, 2.75, 0.5); m.rotation.x = 0.35; const m2 = box(g, 0.6, 0.08, 1.2, k % 2 ? lam(0xf0f0f0) : lam(col), -1.5 + k * 0.6, 2.75, -0.5); m2.rotation.x = -0.35; }
  mesh(g, BALL, glow(0xffd890), 0, 2.2, 0.3).scale.setScalar(0.18);
  for (const a of [-0.9, 0, 0.9]) { const pr = prop(pick(['present-a-cube', 'present-b-round', 'candy-cane-red', 'present-a-rectangle']), 0.5); pr.position.set(a, 1.0, rand(-0.2, 0.3)); g.add(pr); }
  g.position.set(x, 0.2, z); if (turned) g.rotation.y = Math.PI / 2;
  town.add(g);
  addCollider(x, z, turned ? 0.7 : 1.6, turned ? 1.6 : 0.7);
  if (turned) lightString(x + 0.75, 2.55, z - 1.5, x + 0.75, 2.55, z + 1.5, 7, 0.12, BULB_COLORS); else lightString(x - 1.5, 2.55, z + 0.75, x + 1.5, 2.55, z + 0.75, 7, 0.12, BULB_COLORS);
}
// a bus shelter open towards +z (s = 1) or -z (s = -1)
let busAds = 0;
function busStop(x, z, s) {
  box(town, 3.6, 2.2, 0.1, WIN_DARK, x, 1.35, z - s * 0.7);
  box(town, 4.0, 0.12, 1.7, TRIM, x, 2.55, z); box(town, 3.8, 0.1, 1.5, SNOWTOP, x, 2.66, z);
  for (const a of [-1.85, 1.85]) box(town, 0.1, 2.4, 0.1, TRIM, x + a, 1.3, z + s * 0.7);
  for (const a of [-1.85, 1.85]) { box(town, 0.16, 1.82, 1.26, TRIM, x + a, 1.3, z); box(town, 0.2, 1.7, 1.14, adMat('bus' + (1 + busAds++ % 4)), x + a, 1.3, z); }      // a lit poster case at each end
  const b = prop('bench', 2.2, 'x'); b.position.set(x + 0.3, 0.2, z - s * 0.2); if (s < 0) b.rotation.y = Math.PI; town.add(b);
  pole(x + 2.8, z + s * 0.7, 3.0); box(town, 0.9, 0.5, 0.08, signMat('BUS', '#ffffff', '#23408c'), x + 2.8, 2.9, z + s * 0.7);
  addCollider(x, z - s * 0.7, 1.8, 0.15);
}
function shopBlock(bx, bz) {
  // two rows of shops back to back, an alley between them, and a footbridge across it
  const ws = [10, 8, 10, 8], rows = { '-1': [4.2, 6.8, 10, 6.8], 1: [6.8, 10, 6.8, 4.2] };
  for (const s of [-1, 1]) {
    let x = -18;
    rows[s].forEach((h, k) => {
      const b = building(bx + x + ws[k] / 2, bz + s * 11.5, ws[k], 13, h, h < 5 ? { plain: tiled(pick(PLAINS)) } : { shop: true });
      shopfront(b, s > 0 ? 's' : 'n');      // no letters standing on these roofs: from behind they hide whoever is up there
      if (h > 9) makeCache(b, rand(-2, 2), rand(-3, 3));
      x += ws[k];
    });
  }
  box(town, 3.2, 0.25, 10.6, TRIM, bx - 4, 7.05, bz);                 // footbridge between the roofs
  for (const a of [-1.55, 1.55]) { box(town, 0.08, 0.08, 10.6, STEEL, bx - 4 + a, 8.1, bz); for (let k = -2; k <= 2; k++) box(town, 0.08, 0.95, 0.08, STEEL, bx - 4 + a, 7.6, bz + k * 2.4); }
  roofs.push({ x: bx - 4, z: bz, w: 3.2, d: 10.6, eave: 7.17, flat: 7.17, home: false, bld: true });
  dumpster(bx - 14, bz - 4.3); dumpster(bx + 9, bz + 4.3); crates(bx + 15, bz - 3.6); crates(bx - 9, bz + 3.8, 2);
  lightString(bx - 18, 5.2, bz - 5, bx - 18, 5.2, bz + 5, 12, 0.7, WARM); lightString(bx + 18, 5.2, bz - 5, bx + 18, 5.2, bz + 5, 12, 0.7, WARM);
}
function flatsBlock(bx, bz, mx) {
  const B = (x0, x1, z0, z1, h, o) => building(bx + mx * (x0 + x1) / 2, bz + (z0 + z1) / 2, x1 - x0, z1 - z0, h, o);
  const fa = pick(FACADES), fb = pick(FACADES);
  const A = B(-18, -2, -18, -4, 13.2, { mat: fa }), Bb = B(1, 17, -18, -6, 10, { mat: fb }), a2 = B(5, 17, -6, 2, 6.8, { mat: fb }), a1 = B(9, 17, 2, 9, 4.2, { plain: tiled(pick(PLAINS)) });
  shopfront(a1, 's', ['LAUNDRY', '#ffffff', '#2a7fc8']);
  makeCache(A, mx * 3, 2);
  for (const b of [A, Bb]) {                                           // front doors under a little roof
    onFace(b, 's', 2.2, 2.6, 0.14, lam(0x2a1c16), 0, 1.5, 0.02);
    onFace(b, 's', 3.4, 0.16, 1.4, TRIM, 0, 3.0, 0.7);
    onFace(b, 's', 0.3, 0.3, 0.3, glow(0xffe2a0), 0, 2.75, 0.5);
  }
  for (let f = 1; f <= 3; f++) {                                       // fire escape down the front of the tall one
    onFace(A, 's', 4.2, 0.1, 1.1, TRIM, 4.6, 0.1 + f * 3.2, 0.55);
    onFace(A, 's', 4.2, 0.07, 0.07, TRIM, 4.6, 1.1 + f * 3.2, 1.05);
    const l = onFace(A, 's', 0.5, 3.4, 0.07, TRIM, 4.6 + (f % 2 ? 1.2 : -1.2), f * 3.2 - 1.5, 0.9); l.rotation.z = f % 2 ? 0.25 : -0.25;
  }
  box(town, 15, 0.05, 6.4, TARMAC, bx + mx * -9.5, 0.245, bz + 14.5);    // a few parking places for the tenants
  for (const a of [-14, -9.5, -5]) if (Math.random() < 0.75) lotCars.push([bx + mx * a, bz + 14.5, pick([0, Math.PI])]);
  makeTree(bx + mx * -11, bz + 4.5, 1.2, 14); makeSnowman(bx + mx * -5, bz + 6);
  dumpster(bx + mx * -0.5, bz - 11);
  busStop(bx + mx * 3.5, bz + 17.6, 1);
}
// the code on a small tag on the big tree in the park: it opens a page outside the game, and what is written there leads to a cheat the church does not list
const QR_ROWS = '111111100010001101110001001111111/100000100100010110111001101000001/101110101001000100011001001011101/101110100100101000110010001011101/101110100100111101110011101011101/100000100011111111111101101000001/111111101010101010101010101111111/000000001001010001111110100000000/111011111000111011011101111000100/011110001101100010000000111001001/010011101011110000100100011101011/001101000110110011100101000101010/101000101011010111000101101101001/000110010011000000001110111001101/100110110000001011000000110100011/100111001001010011010100111011010/110000110010110111011101111000011/000101010011111011001100011000101/001110111011100001000010111001011/010101010010110011111110001011010/110000100111010001111110111000011/001101001111000010000000111000101/101011101110000000000000000101011/011111001001011011100111100000010/101001111010110111000100111110000/000000001001100011101100100010011/111111101011100010000111101011011/100000101110110111011110100010011/101110101111001001000100111110001/101110100101000010001001000111110/101110101010010001000000010111111/100000101111000111110101100110010/111111101000100111101101101100011'.split('/');
const QR_SIZE = 0.5, QR_AT = [0, 1.45, 2.1];
let qrCanvas = null;
function qrMat() {
  const n = QR_ROWS.length, q = 4, k = 12, c = document.createElement('canvas'); c.width = c.height = (n + q * 2) * k;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (QR_ROWS[y][x] === '1') g.fillRect((x + q) * k, (y + q) * k, k, k);
  qrCanvas = c;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.anisotropy = 8;
  return new THREE.MeshBasicMaterial({ map: t, color: 0xb9b9b9, fog: false, toneMapped: false });      // dull, so it does not catch the eye from across the street
}
let churchDoor = null, qrSpot = null;      // where its door stands: stepping up to it takes Santa inside
function churchBlock(bx, bz) {
  const stone = tiled(0xb4b0aa), slate = snowify(new THREE.MeshStandardMaterial({ color: 0x3f4654, roughness: 0.9 }), 0.55, 0.9);
  box(town, 11, 7.5, 22, stone, bx + 4, 3.85, bz - 5); addCollider(bx + 4, bz - 5, 5.5, 11);
  mesh(town, ROOF_GABLE, slate, bx + 4, 9.2, bz - 5).scale.set(12.2 / 1.732, 3.2, 23);
  box(town, 6, 15, 6, stone, bx + 4, 7.6, bz + 9); addCollider(bx + 4, bz + 9, 3, 3);
  mesh(town, CONE, slate, bx + 4, 18.9, bz + 9).scale.set(4.3, 7.6, 4.3);
  box(town, 0.26, 2.6, 0.26, glow(0xfff0c0), bx + 4, 23.6, bz + 9); box(town, 1.5, 0.26, 0.26, glow(0xfff0c0), bx + 4, 24.1, bz + 9);
  for (const s of [-1, 1]) for (let k = 0; k < 5; k++) box(town, 0.12, 3.8, 1.3, glow(pick([0xffc060, 0x70a8ff, 0xff7a6a, 0x8ae0a0])), bx + 4 + s * 5.52, 4.3, bz - 13.5 + k * 4.1);
  for (const s of [-1, 1]) box(town, 1.2, 2.2, 0.12, glow(0xffd890), bx + 4 + s * 1.6, 12.2, bz + 12.02);      // the belfry
  const rose = mesh(town, CYL, glow(0xffb860), bx + 4, 8.2, bz + 12.02); rose.scale.set(1.3, 0.1, 1.3); rose.rotation.x = Math.PI / 2;
  box(town, 2.4, 3.4, 0.14, lam(0x3a2418), bx + 4, 1.9, bz + 12.03);
  churchDoor = { x: bx + 4, z: bz + 13.1 };

  box(town, 4.4, 0.3, 1.6, lam(0x8791a6), bx + 4, 0.3, bz + 12.9);
  box(town, 5.2, 1.0, 0.16, signMat('ST. NICHOLAS', '#f6e7c0', '#3a2418'), bx + 4, 1.5, bz + 17.5); for (const a of [-2.4, 2.4]) pole(bx + 4 + a, bz + 17.5, 2.0);
  for (const a of [-1.9, 1.9]) { const n = prop('lantern', 1.3); n.position.set(bx + 4 + a, 0.45, bz + 13.2); town.add(n); }
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) {            // the churchyard
    const x = bx - 16 + c * 3.4 + rand(-0.3, 0.3), z = bz - 13 + r * 5.2 + rand(-0.4, 0.4), cross = Math.random() < 0.3;
    if (cross) { box(town, 0.22, 1.5, 0.22, lam(0x868c96), x, 0.95, z); box(town, 0.9, 0.22, 0.22, lam(0x868c96), x, 1.3, z); }
    else { box(town, 0.8, 1.0, 0.2, lam(0x868c96), x, 0.7, z).rotation.z = rand(-0.08, 0.08); box(town, 0.84, 0.1, 0.26, SNOWTOP, x, 1.24, z); }
  }
  for (let k = 0; k < 9; k++) { box(town, 0.12, 1.5, 0.12, TRIM, bx - 18.5, 0.95, bz - 17 + k * 4.2); box(town, 0.12, 1.5, 0.12, TRIM, bx - 18.5 + k * 1.9, 0.95, bz - 18.5); }
  box(town, 0.06, 0.08, 34, TRIM, bx - 18.5, 1.5, bz - 0.2); box(town, 15.5, 0.08, 0.06, TRIM, bx - 10.9, 1.5, bz - 18.5);
  makeTree(bx - 6, bz + 8, 1.3, 0); makeTree(bx + 15, bz + 12, 1.1, 12); makeTree(bx - 14, bz + 13, 1.0, 0);
}
const PUMP_HP = 10;      // a pump takes a fair amount before it goes up: some nine pistol rounds, two shotgun blasts, or two hard rams
function makePump(x, z) {
  const g = new THREE.Group();
  box(g, 0.9, 1.7, 0.6, lam(0xe8e8ec), 0, 0.85, 0); box(g, 0.92, 0.45, 0.62, lam(0xd8262e), 0, 1.5, 0); box(g, 0.6, 0.3, 0.64, glow(0xbfe8ff), 0, 1.05, 0);
  g.position.set(x, 0.3, z); scene.add(g);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  addCollider(x, z, 0.6, 0.45);
  pumps.push({ x, z, g, dead: false, fuse: -1, hp: PUMP_HP, ram: 0 });
}
const canopies = [];
function gasBlock(bx, bz) {
  box(town, 38, 0.06, 38, TARMAC, bx, 0.235, bz);
  const shop = building(bx - 11, bz - 3, 12, 22, 4.2, { plain: tiled(0xd9cfbc) });
  shopfront(shop, 'e', ['24H MART', '#ffffff', '#1f9d55']);
  const cx = bx + 8, cz = bz - 3, CW = 13, CD = 19, CH = 5;
  for (const a of [-4.5, 4.5]) for (const b of [-7, 7]) { box(town, 0.5, CH, 0.5, lam(0xdfe4ec), cx + a, 0.25 + CH / 2, cz + b); addCollider(cx + a, cz + b, 0.35, 0.35); }
  const top = new THREE.Group(); scene.add(top);      // the canopy is kept apart from the rest of the town: it fades when he is under it, so it never hides the car
  box(top, CW, 0.75, CD, lam(0xd8262e), cx, CH + 0.6, cz); box(top, CW + 0.1, 0.2, CD + 0.1, lam(0xf0f0f0), cx, CH + 0.6, cz);
  box(top, CW - 0.5, 0.14, CD - 0.5, SNOWTOP, cx, CH + 1.03, cz);
  for (const a of [-3, 3]) box(top, 0.5, 0.06, CD - 3, glow(0xfff4d8), cx + a, CH + 0.2, cz);
  box(top, 0.12, 0.6, 4.4, signMat('GAS', '#ffffff', '#d8262e'), cx + CW / 2 + 0.03, CH + 0.6, cz); box(top, 4.4, 0.6, 0.12, signMat('GAS', '#ffffff', '#d8262e'), cx, CH + 0.6, cz + CD / 2 + 0.03);
  const mats = []; top.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; mats.push(o.material); } });
  canopies.push({ x: cx, z: cz, w: CW, d: CD, mats, top, k: 1 });
  box(town, 2.6, 0.7, 0.2, signMat('REPAIR', '#16161e', '#ffe14d'), bx + 17, 3.9, bz + 16.5);
  roofs.push({ x: cx, z: cz, w: CW, d: CD, eave: CH + 1.1, flat: CH + 1.1, home: false, bld: true });
  for (const b of [-5, 5]) { box(town, 1.5, 0.22, 4.6, lam(0x8791a6), cx, 0.3, cz + b); makePump(cx, cz + b - 1.2); makePump(cx, cz + b + 1.2); }
  pole(bx + 17, bz + 16.5, 7); box(town, 2.6, 2.0, 0.2, signMat('GAS 1.99', '#ffe14d', '#16161e'), bx + 17, 6.2, bz + 16.5); box(town, 2.6, 0.7, 0.2, signMat('OPEN 24H', '#ffffff', '#1f9d55'), bx + 17, 4.7, bz + 16.5);
  lotCars.push([cx + 3.2, cz - 5, 0]); if (Math.random() < 0.6) lotCars.push([cx - 3.2, cz + 5, Math.PI, 'truck']);
  crates(bx - 3, bz + 14); dumpster(bx - 15, bz + 12);
  for (let k = 0; k < 3; k++) mesh(town, TORUS, lam(0x16161a), bx - 3.4, 0.45 + k * 0.28, bz - 13).rotation.x = Math.PI / 2;      // old tyres
  lampPost(bx + 17, bz - 16);
}
let sniperBox = null;
function waterTower(x, z) {
  for (const a of [-1.9, 1.9]) for (const b of [-1.9, 1.9]) box(town, 0.3, 9.2, 0.3, STEEL, x + a, 4.8, z + b);
  for (const y of [3.2, 6.4]) { box(town, 4.1, 0.14, 0.14, STEEL, x, y, z - 1.9); box(town, 4.1, 0.14, 0.14, STEEL, x, y, z + 1.9); box(town, 0.14, 0.14, 4.1, STEEL, x - 1.9, y, z); box(town, 0.14, 0.14, 4.1, STEEL, x + 1.9, y, z); }
  mesh(town, CYL, lam(0xc9d2dc), x, 11.3, z).scale.set(3, 4.2, 3);
  mesh(town, CYL, SNOWTOP, x, 13.47, z).scale.set(3.05, 0.14, 3.05);
  box(town, 3.8, 1.2, 0.1, signMat('NOEL FALLS', '#ffffff', '#23408c'), x, 11.4, z + 2.98);
  box(town, 0.1, 1.6, 0.1, TRIM, x, 14.3, z); mesh(town, BALL, glow(0xff3030), x, 15.2, z).scale.setScalar(0.22);
  addCollider(x, z, 2.2, 2.2);
  const r = { x, z, w: 4.6, d: 4.6, eave: 13.55, flat: 13.55, home: false, bld: true };      // no ladder: there is no way up on foot
  roofs.push(r);
  {                                    // a present on top, like any other from below: the rifle is inside, for whoever comes by air
    const g = prop('present-b-cube', 1.0);
    g.position.set(x + 0.9, r.flat, z - 0.6); scene.add(g);
    sniperBox = { x: x + 0.9, z: z - 0.6, y: r.flat, g, taken: false };
  }
}
// where the closed street ends in front of the school, the plough has left a great heap of snow. A car hitting it flat out leaves the ground, and only the sports car with its turbo
// open carries far enough to come down on the school roof, where the key to the church waits once the night's work is done.
let RAMP = null, DECK = null;
function stuntHeap(cx, cz, roof) {
  RAMP = { x: cx, z: cz + 21.8, dx: 0, dz: -1, L: 4.2, hw: 2.6, h: 2.2, k: 0.31, head: Math.PI };      // driven up from the south, northwards
  DECK = { x: roof.x, z: roof.z, w: roof.w, d: roof.d, y: roof.flat, roof };
  const snow = lam(SNOW);
  mesh(town, BALL, snow, cx, 0.1, cz + 18.2).scale.set(3.1, 2.25, 3.7);
  mesh(town, BALL, snow, cx - 2.6, 0.1, cz + 18.8).scale.set(1.9, 1.2, 2.4); mesh(town, BALL, snow, cx + 2.7, 0.1, cz + 17.9).scale.set(1.7, 1.0, 2.2); mesh(town, BALL, snow, cx + 0.6, 0.1, cz + 15.4).scale.set(2.0, 1.1, 1.6);
}
// how high a car is: up the heap it climbs, off its top it flies, over the school roof it comes down on the roof, anywhere else on the ground
function carHeight(c, dt) {
  if (!RAMP || c.heli) return;
  const y0 = c.y || 0, ax = c.x - RAMP.x, az = c.z - RAMP.z, along = ax * RAMP.dx + az * RAMP.dz;
  const onRamp = Math.abs(ax * RAMP.dz - az * RAMP.dx) < RAMP.hw && along > 0 && along < RAMP.L, rampY = onRamp ? (along / RAMP.L) * RAMP.h : 0;
  // whatever building is under it: lower than its roof, the car meets the wall; at roof height or above, the roof is the ground
  let over = null, H = 0;
  if (y0 > 1) for (const o of roofs) {
    if (Math.abs(c.x - o.x) >= o.w / 2 + 0.6 || Math.abs(c.z - o.z) >= o.d / 2 + 0.6) continue;
    const h = o.flat ?? o.eave;
    if (h > H) { H = h; over = o; }
  }
  if (over && y0 < H - 0.3) {                                    // too low: it hits the wall and drops where it was
    if (c.px !== undefined && (Math.abs(c.px - over.x) >= over.w / 2 + 0.6 || Math.abs(c.pz - over.z) >= over.d / 2 + 0.6)) { c.x = c.px; c.z = c.pz; }
    else {                                                       // already inside it: out through the nearest wall
      const ex = over.w / 2 + 2.6 - Math.abs(c.x - over.x), ez = over.d / 2 + 2.6 - Math.abs(c.z - over.z);
      if (ex < ez) c.x += Math.sign(c.x - over.x || 1) * ex; else c.z += Math.sign(c.z - over.z || 1) * ez;
    }
    c.vx = 0; c.vz = 0; c.vy = Math.min(c.vy || 0, 0);
    addDamage(c, 3); if (c === player.car) { game.shake = Math.max(game.shake, 0.9); sfx.bump(); }
    return;
  }
  c.px = c.x; c.pz = c.z; c.roofOn = over;
  let floor = 0;
  if (onRamp && y0 <= rampY + 0.8) floor = rampY;
  if (over) {
    floor = H;
    if (over === DECK.roof && y0 > H + 0.05 && y0 < H + 5 && c.vy) {      // coming in over the school roof: the wheels find it and the snow on it takes the speed off
      c.y = H; c.vy = 0; c.vx *= 0.15; c.vz *= 0.15;
      if (c === player.car) { game.shake = Math.max(game.shake, 0.6); sfx.bump(); }
    }
  }
  if (c.wasRamp && !onRamp && along >= RAMP.L) { const vf = c.vx * RAMP.dx + c.vz * RAMP.dz; if (vf > 8) c.vy = vf * RAMP.k; }       // off the top
  c.wasRamp = onRamp && floor > 0;
  if ((c.y || 0) > floor || c.vy > 0) {
    c.vy = (c.vy || 0) - 25 * dt; c.y = (c.y || 0) + c.vy * dt;
    if (c.y <= floor) {
      if (c.vy < -14) { addDamage(c, Math.min(2.5, (-c.vy - 10) / 6)); if (c === player.car) { game.shake = Math.max(game.shake, 0.7); sfx.bump(); } }
      if (floor > 1) { c.vx *= 0.5; c.vz *= 0.5; }      // down on some other roof
      c.y = floor; c.vy = 0;
    }
  } else { c.y = floor; c.vy = 0; }
}
function lotBlock(bx, bz) {
  box(town, 38, 0.06, 38, TARMAC, bx, 0.235, bz);
  for (const s of [-1, 1]) for (let k = 0; k <= 9; k++) {
    const x = bx - 17 + k * 3;
    box(town, 0.16, 0.02, 5.6, lam(0xaab3c6), x, 0.275, bz + s * 14);
    if (k < 9 && Math.random() < 0.45) lotCars.push([x + 1.5, bz + s * 14, s > 0 ? 0 : Math.PI, Math.random() < 0.25 ? 'truck' : 'sedan']);
  }
  waterTower(bx + 12, bz);
  const booth = building(bx - 15, bz, 3.4, 3.4, 3, { plain: tiled(0xa9b0b8), bare: true });
  onFace(booth, 'e', 2.2, 1.1, 0.1, WIN_LIT, 0, 1.9, 0.02); onFace(booth, 's', 3.2, 0.7, 0.12, signMat('PARKING', '#ffffff', '#23408c'), 0, 2.7, 0.03);
  for (const a of [-6, 3]) lampPost(bx + a, bz, 7);
  // a hoarding along the north side
  billboard(bx - 4, bz - 18.4, true, 13, 'si_white');
  busStop(bx - 6, bz + 17.9, 1);
}
function container(x, z, alongX, n = 1) {       // n of them stacked
  const w = alongX ? 6.1 : 2.5, d = alongX ? 2.5 : 6.1;
  for (let k = 0; k < n; k++) box(town, w, 2.6, d, tiled(pick([0xb5452e, 0x2a5f9a, 0x2f7a54, 0xc98a22, 0x7a7f88]), ribMap, 4, 4), x, 0.25 + 1.3 + k * 2.6, z);
  box(town, w - 0.2, 0.1, d - 0.2, SNOWTOP, x, 0.3 + n * 2.6, z);
  addCollider(x, z, w / 2, d / 2);
  const r = { x, z, w, d, eave: 0.35 + n * 2.6, flat: 0.35 + n * 2.6, home: false, bld: true };
  roofs.push(r);
  return r;
}
function yardBlock(bx, bz) {
  box(town, 38, 0.06, 38, TARMAC, bx, 0.235, bz);
  const wh = building(bx - 4, bz - 9, 26, 16, 6.8, { plain: tiled(0x7f8a96, ribMap, 4, 4) });
  onFace(wh, 's', 10, 1.5, 0.2, signMat('FREIGHT CO.', '#ffffff', '#23408c'), 0, 5.6, 0.03);
  for (const a of [-7, 7]) { onFace(wh, 's', 5, 4.0, 0.12, lam(0x39414f), a, 2.2, 0.03); onFace(wh, 's', 0.4, 0.4, 0.3, glow(0xffe2a0), a, 4.6, 0.1); }
  makeCache(wh, -8, 3);
  container(bx + 10.5, bz - 8, false, 2); container(bx + 13.2, bz - 8, false, 1);      // steps up to the warehouse roof
  container(bx - 13, bz + 7, true, 1); container(bx - 13, bz + 9.7, true, 2); container(bx - 13, bz + 12.4, true, 3);
  makeCache(container(bx - 13, bz + 15.1, true, 3), 1.5, 0);
  container(bx + 3, bz + 13, false, 2); container(bx + 5.7, bz + 13, false, 1); container(bx + 14, bz + 12, true, 1);
  crates(bx - 3, bz + 4); crates(bx + 8.5, bz + 5.5, 2); dumpster(bx + 15.5, bz - 16);
  billboard(bx + 18.5, bz + 3, false, 11, 'si_black');
  lotCars.push([bx - 4, bz + 3, Math.PI / 2, 'truck']);
  lotCars.push([bx + 14.6, bz + 3, 0, 'sport']);      // every night, under the black billboard: for whoever finds it
  for (const a of [-17.5, 17.5]) { lampPost(bx + a, bz + 18, 8); }
}
function schoolBus(x, z) {
  const y = lam(0xe8b020);
  box(town, 9.4, 2.3, 2.5, y, x, 1.85, z); box(town, 1.7, 1.25, 2.3, y, x + 5.5, 1.3, z);
  box(town, 8.6, 0.75, 2.54, WIN_DARK, x - 0.1, 2.35, z); box(town, 9.44, 0.14, 2.54, lam(0x16161a), x, 1.5, z);
  box(town, 9.2, 0.1, 2.3, SNOWTOP, x, 3.05, z);
  for (const a of [-3.2, 3.6]) for (const b of [-1.15, 1.15]) { const w = mesh(town, CYL, lam(0x16161a), x + a, 0.7, z + b); w.scale.set(0.5, 0.35, 0.5); w.rotation.x = Math.PI / 2; }
  addCollider(x + 0.9, z, 5.6, 1.25);
  roofs.push({ x, z, w: 9.4, d: 2.5, eave: 3.1, flat: 3.1, home: false, bld: true });
}
function schoolBlock(cx, cz) {           // across two blocks and the street that used to run between them
  const main = building(cx, cz - 11, 52, 12, 6.8, { mat: FACADES[1] });
  stuntHeap(cx, cz, main);
  const porch = building(cx, cz - 3, 9, 4, 3.4, { plain: tiled(0xd9cfbc), bare: true });
  onFace(porch, 's', 8.4, 0.9, 0.15, signMat('NOEL FALLS SCHOOL', '#ffffff', '#23408c'), 0, 2.95, 0.03);
  onFace(porch, 's', 4, 2.2, 0.1, WIN_LIT, 0, 1.4, 0.02);
  const clock = mesh(town, CYL, glow(0xfff4d8), cx, 5.4, cz - 4.96); clock.scale.set(0.8, 0.08, 0.8); clock.rotation.x = Math.PI / 2;
  const gym = building(cx + 36, cz - 9, 16, 16, 10, { plain: tiled(0x9c5c4a) });
  onFace(gym, 's', 5, 1.3, 0.16, signMat('GYM', '#ffffff', '#b8262e'), 0, 7.6, 0.03);
  onFace(gym, 's', 3, 2.6, 0.12, lam(0x2a2e38), 0, 1.5, 0.03);
  for (const a of [-5.5, 5.5]) onFace(gym, 's', 2.6, 1.6, 0.1, WIN_LIT, a, 5.2, 0.02);
  makeCache(gym, 3, -3); makeCache(main, -19, 0);
  pole(cx - 8, cz + 1.5, 9.5); box(town, 1.8, 1.1, 0.06, lam(0xb8262e), cx - 7, 8.7, cz + 1.5);
  schoolBus(cx + 14, cz + 16);
  for (const gx of [cx - 40, cx - 16]) {                                // goals
    for (const b of [-2.6, 2.6]) box(town, 0.14, 2.3, 0.14, lam(0xf0f0f0), gx, 1.35, cz + 8 + b);
    box(town, 0.14, 0.14, 5.3, lam(0xf0f0f0), gx, 2.5, cz + 8);
  }
  for (let s = 0; s < 3; s++) box(town, 13, 0.5, 1.0, STEEL, cx - 28, 0.45 + s * 0.5, cz + 16 + s);      // seats beside the pitch
  addCollider(cx - 28, cz + 17, 6.5, 1.5);
  // swings and a slide
  for (const a of [-2.2, 2.2]) { box(town, 0.12, 2.9, 0.12, lam(0xd8262e), cx + 30 + a, 1.6, cz + 8).rotation.x = 0.2; box(town, 0.12, 2.9, 0.12, lam(0xd8262e), cx + 30 + a, 1.6, cz + 9).rotation.x = -0.2; }
  box(town, 4.6, 0.12, 0.12, lam(0xd8262e), cx + 30, 3.0, cz + 8.5);
  for (const a of [-1, 1]) { box(town, 0.04, 2.0, 0.04, TRIM, cx + 30 + a - 0.25, 2.0, cz + 8.5); box(town, 0.04, 2.0, 0.04, TRIM, cx + 30 + a + 0.25, 2.0, cz + 8.5); box(town, 0.6, 0.06, 0.25, WOOD, cx + 30 + a, 1.0, cz + 8.5); }
  box(town, 1.2, 2.0, 1.2, lam(0x23408c), cx + 38, 1.2, cz + 9); const sl = box(town, 0.9, 0.1, 3.6, lam(0xe8b020), cx + 38, 1.25, cz + 11.2); sl.rotation.x = 0.55;
  addCollider(cx + 38, cz + 9, 0.6, 0.6); addCollider(cx + 30, cz + 8.5, 2.3, 0.5);
  for (const [a, b] of [[-33, 3], [-22, 13], [22, 4], [40, 16]]) makeSnowman(cx + a, cz + b);
  makeTree(cx - 44, cz + 1, 1.2, 14); makeTree(cx + 22, cz + 10, 1.0, 10);
  stall(cx - 4, cz + 12); stall(cx + 2.5, cz + 12);
  busStop(cx - 10, cz + 17.9, 1);
  lampPost(cx - 20, cz + 3, 6); lampPost(cx + 6, cz + 5, 6);
}

for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  const bx = blockPos(i), bz = blockPos(j);
  // pavement with a kerb, covered in snow
  box(town, BLOCK + 3, 0.16, BLOCK + 3, lam(0x8791a6), bx, 0.08, bz);
  box(town, BLOCK + 2.3, 0.22, BLOCK + 2.3, lam(0xeaf0fb), bx, 0.11, bz);
  for (let k = 0; k < 7; k++) {       // ploughed snow heaped along the kerb
    const a = pick([-1, 1]) * (BLOCK / 2 + 0.4), b = rand(-BLOCK / 2, BLOCK / 2), r = rand(0.8, 1.6);
    const m = mesh(town, BALL, lam(SNOW), bx + (k % 2 ? a : b), 0.1, bz + (k % 2 ? b : a));
    m.scale.set(k % 2 ? r * 0.7 : r * 1.6, r * 0.5, k % 2 ? r * 1.6 : r * 0.7);
  }
  if (i === 2 && j === 2) {           // the park with the big tree
    const t = makeTree(bx, bz, 3.2, 0);
    {                                 // a tag hung on it, too small to read from where he stands
      const m = new THREE.Mesh(new THREE.PlaneGeometry(QR_SIZE, QR_SIZE), qrMat()); m.position.set(bx + QR_AT[0], QR_AT[1], bz + QR_AT[2]); scene.add(m);
      box(scene, 0.02, 0.5, 0.02, lam(0xc8a24a), bx + QR_AT[0], QR_AT[1] + QR_SIZE / 2 + 0.25, bz + QR_AT[2]);
      qrSpot = { x: bx + QR_AT[0], z: bz + QR_AT[2] };
    }
    for (let k = 0; k < 90; k++) {
      const y = rand(4, 14), r = (15.2 - y) * 0.5, a = rand(0, 6.28);
      bulb(bx + Math.cos(a) * r, y, bz + Math.sin(a) * r, pick(BULB_COLORS));
    }
    t.rotation.y = 0;
    {                                   // where Santa came down: the wrecked sleigh and its reindeer, just behind where he starts
      const s = prop('sleigh', SLEIGH.len, SLEIGH.axis);
      s.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      s.position.set(bx + SLEIGH.x, 0.12, bz + SLEIGH.z); s.rotation.set(SLEIGH.pitch, SLEIGH.ry, SLEIGH.roll);
      town.add(s); addCollider(bx + SLEIGH.x, bz + SLEIGH.z, 1.5, 1.5);
      const bb = new THREE.Box3().setFromObject(MODELS.elk), k = 2.05 / (bb.max.y - bb.min.y);
      for (const [x, z, ry, clip, at] of DEER) {
        const m = cloneSkinned(MODELS.elk), g = new THREE.Group();
        m.scale.setScalar(k); m.position.y = -bb.min.y * k;
        m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
        g.add(m); g.position.set(bx + x, 0.2, bz + z); g.rotation.y = ry; scene.add(g);      // not into the town: that gets merged into static meshes, and these breathe
        const mx = new THREE.AnimationMixer(m), ac2 = mx.clipAction(CLIPS_ELK[clip]);
        ac2.play(); ac2.time = at; critters.push(mx);
        addCollider(bx + x, bz + z, 0.6, 0.6);
      }
      for (const [x, z] of [[-2.2, 14.2], [-6.4, 12.6], [-3.2, 9.8], [-6.2, 10.4]]) {      // what fell out of it
        const pr = prop(pick(['present-a-cube', 'present-a-rectangle', 'present-b-cube', 'present-b-round']), rand(0.6, 0.9));
        pr.position.set(bx + x, 0.2, bz + z); pr.rotation.set(rand(-0.3, 0.3), rand(0, 3), rand(-0.3, 0.3)); town.add(pr);
      }
    }
    for (const [ox, oz, ry] of [[-9, 0, Math.PI / 2], [9, 0, -Math.PI / 2], [0, -9, 0]]) { const b = prop('bench', 2.6, 'x'); b.position.set(bx + ox, 0.2, bz + oz); b.rotation.y = ry; town.add(b); addCollider(bx + ox, bz + oz, 1, 1); }
    for (const o of [-3, 3]) { const n = prop('nutcracker', 2.6); n.position.set(bx + o, 0.2, bz + 19); town.add(n); }
    for (let k = 0; k < 7; k++) { const pr = prop(pick(['present-a-cube', 'present-a-rectangle', 'present-b-cube', 'present-b-round']), rand(0.7, 1.2)); const a = rand(0, 6.28); pr.position.set(bx + Math.cos(a) * rand(2.5, 4), 0.2, bz + Math.sin(a) * rand(2.5, 4)); pr.rotation.y = rand(0, 3); town.add(pr); }
    for (let k = 0; k < 8; k++) {     // lights strung out from the tree to posts around the park
      const a = ((k + 0.5) / 8) * Math.PI * 2, px = bx + Math.cos(a) * 16, pz = bz + Math.sin(a) * 16;      // none of them stands in the way out to the road
      pole(px, pz, 4.5);
      lightString(bx + Math.cos(a) * 3, 9, bz + Math.sin(a) * 3, px, 4.5, pz, 14, 1.2, WARM);
    }
    for (let k = 0; k < 4; k++) makeSnowman(bx + rand(9, 13) * pick([-1, 1]), bz + rand(6, 13) * pick([-1, 1]));
    for (const [x, z] of [[-11.5, -11], [-3.2, -15], [3.2, -15], [11.5, -11]]) stall(bx + x, bz + z);      // the Christmas market
    continue;
  }
  const kind = PLAN[j][i];
  if (kind !== 'h') {
    if (kind === 's') shopBlock(bx, bz); else if (kind === 'a') flatsBlock(bx, bz, i < 2 ? 1 : -1); else if (kind === 'c') churchBlock(bx, bz); else if (kind === 'g') gasBlock(bx, bz);
    else if (kind === 'l') lotBlock(bx, bz); else if (kind === 'y') yardBlock(bx, bz); else if (kind === 'S' && PLAN[j][i + 1] === 'S') schoolBlock(bx + PITCH / 2, bz);
    continue;
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) makeHouse(bx + sx * 10.5, bz + sz * 11, sz > 0 ? 0 : Math.PI);
  makeTree(bx + rand(-1, 1), bz + rand(-1, 1), rand(0.9, 1.3), 14);
  if (Math.random() < 0.6) makeSnowman(bx + rand(-3, 3), bz + pick([-1, 1]) * rand(3, 4));
  if (Math.random() < 0.5) {          // drinks machine glowing on the pavement
    const vx = bx + pick([-1, 1]) * 3, vz = bz + BLOCK / 2 + 0.3;
    box(town, 1.2, 2.0, 0.9, lam(pick([0xd83b3b, 0x3b6fd8, 0xf0f0f0])), vx, 1.2, vz);
    box(town, 1.0, 1.1, 0.06, glow(0xeaf6ff), vx, 1.5, vz + 0.46);
    addCollider(vx, vz, 0.6, 0.45);
  }
}
for (const h of houses) roofs.push(h);
// street lamps at the corners, with a red bow
for (let k = 0; k < N; k++) for (let l = 0; l < N; l++) {
  const x = roadC(k) + ROAD / 2 + 1.0, z = roadC(l) + ROAD / 2 + 1.0;
  pole(x, z, 5.4);
  mesh(town, BALL, glow(0xffe2a0), x, 5.5, z).scale.setScalar(0.42);
  box(town, 0.5, 0.3, 0.5, lam(0xd92b2b), x, 4.2, z);
  mesh(town, TORUS, lam(0x2f7a45), x, 3.6, z + 0.2);
}
const poolMat = new THREE.MeshBasicMaterial({ color: 0xffc070, transparent: true, opacity: 0.13, depthWrite: false, blending: THREE.AdditiveBlending });
const POOL = new THREE.CircleGeometry(4.5, 20);
// utility poles with wires running along the streets
for (let k = 1; k <= N; k++) {
  const z = roadC(k) - ROAD / 2 - 1.3;
  for (let i = 0; i < N; i++) for (const o of [-13, 13]) {
    const x = blockPos(i) + o;
    if (!'hp'.includes(PLAN[k - 1][i])) continue;      // only along the gardens: shop fronts and yards come right up to the pavement
    pole(x, z, 9.2);
    box(town, 0.14, 0.14, 1.8, lam(0x2a3040), x, 8.5, z);
    if ((i + k) % 2 === 0 && o > 0) mesh(town, CYL, lam(0x6a7078), x, 7.3, z + 0.4).scale.set(0.3, 0.9, 0.3);   // transformer
  }
  for (let i = 0; i < N; i++) if ('hp'.includes(PLAN[k - 1][i])) for (const o of [-0.8, 0, 0.8]) {
    box(town, 26, 0.05, 0.05, lam(0x10131a), blockPos(i), 8.6, z + o);
    if (i < N - 1 && 'hp'.includes(PLAN[k - 1][i + 1])) box(town, PITCH - 26, 0.05, 0.05, lam(0x10131a), blockPos(i) + PITCH / 2, 8.6, z + o);
  }
}
// garlands of lights across the streets
for (let k = 0; k <= N; k++) for (let i = 0; i < N; i++) {
  const c = roadC(k), a = blockPos(i) + rand(-8, 8), e = ROAD / 2 + 0.9;
  if (Math.random() < 0.6 && !(Math.abs(a) < 8 && Math.abs(c - blockPos(2) - PITCH / 2) < 4)) { pole(a, c - e, 6.6); pole(a, c + e, 6.6); lightString(a, 6.5, c - e, a, 6.5, c + e, 18, 1.3, BULB_COLORS); }
  const b = blockPos(i) + rand(-8, 8);
  if (Math.random() < 0.6 && !shutAt(c, b)) { pole(c - e, b, 6.6); pole(c + e, b, 6.6); lightString(c - e, 6.5, b, c + e, 6.5, b, 18, 1.3, BULB_COLORS); }
}

// merge the static scenery: one mesh per material and square of town instead of thousands
{
  const CHUNK = 92;
  town.updateMatrixWorld(true);
  const by = new Map();
  town.traverse((o) => {
    if (!o.isMesh) return;
    const ge = o.geometry.clone().applyMatrix4(o.matrixWorld);
    ge.computeBoundingBox();
    const bb = ge.boundingBox, big = bb.max.x - bb.min.x > CHUNK * 1.5 || bb.max.z - bb.min.z > CHUNK * 1.5;      // the town is cut into squares; anything that spans several stays whole
    const key = big ? 'all' : Math.floor((bb.min.x + bb.max.x) / 2 / CHUNK) + ',' + Math.floor((bb.min.z + bb.max.z) / 2 / CHUNK);
    if (!by.has(o.material)) by.set(o.material, new Map());
    const cells = by.get(o.material);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(ge);
  });
  for (const [m, cells] of by) for (const gs of cells.values()) {
    const geo = mergeGeometries(gs);
    if (m.map === TEX.asphalt) {       // tarmac is textured in world space so it does not stretch along the road
      const pos = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 7, pos.getZ(i) / 7);
    }
    if (m.userData.tile) {             // brick and sheet metal too: laid out by where the wall stands, not stretched over each box
      const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv, [tu, tv] = m.userData.tile;
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(nor.getY(i)) > 0.5) uv.setXY(i, pos.getX(i) / tu, pos.getZ(i) / tu);
        else if (Math.abs(nor.getX(i)) > 0.5) uv.setXY(i, pos.getZ(i) / tu, pos.getY(i) / tv);
        else uv.setXY(i, pos.getX(i) / tu, pos.getY(i) / tv);
      }
    }
    const mm = new THREE.Mesh(geo, m);
    mm.castShadow = mm.receiveShadow = !m.transparent && !m.isMeshBasicMaterial;
    scene.add(mm);
  }
  const pools = [];
  for (let k = 0; k < N; k++) for (let l = 0; l < N; l++)
    pools.push(POOL.clone().rotateX(-Math.PI / 2).translate(roadC(k) + ROAD / 2 - 1, 0.07, roadC(l) + ROAD / 2 - 1));
  scene.add(new THREE.Mesh(mergeGeometries(pools), poolMat));
}

// fairy lights: two instanced sets that twinkle alternately
const bulbMats = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
{
  const geo = new THREE.SphereGeometry(0.12, 6, 4), m4 = new THREE.Matrix4(), col = new THREE.Color();
  for (let s = 0; s < 2; s++) {
    const list = bulbs.filter((_, i) => i % 2 === s);
    const im = new THREE.InstancedMesh(geo, bulbMats[s], list.length);
    list.forEach((b, i) => { m4.makeTranslation(b.x, b.y, b.z); im.setMatrixAt(i, m4); im.setColorAt(i, col.set(b.c)); });
    im.frustumCulled = false;
    scene.add(im);
  }
}

// sky: stars and a moon
{
  const n = 500, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = rand(0, 6.28), e = rand(0.08, 1.4);
    p[i * 3] = Math.cos(a) * Math.cos(e) * 500; p[i * 3 + 1] = Math.sin(e) * 500; p[i * 3 + 2] = Math.sin(a) * Math.cos(e) * 500;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true }));
  scene.userData.stars = stars;
  stars.frustumCulled = false;
  scene.add(stars);
  mesh(scene, BALL, new THREE.MeshBasicMaterial({ color: 0xfff6d8, fog: false }), -230, 200, -330).scale.setScalar(16);
}

// ---------- people ----------
const figures = [];        // everyone with a skeleton, so their animations can be advanced each frame
const MX_RIGS = {};
function mxRig(name) {
  if (MX_RIGS[name]) return MX_RIGS[name];
  if (name === 'mx_man1') return (MX_RIGS[name] = { clips: CLIPS_M1, map: { Walk: 'walk', Run: 'run', Run_Shoot: 'run', Death: 'death', Punch_Right: 'fight', Interact: 'push_button', Wave: 'push_button' }, idle: 'idle', death: true, square: false });
  // the others borrow the stout Santa's walk, run, wave and standing loops: rotations as they are, the hip travel rescaled to their size, tracks for bones they lack left out
  const model = MODELS['h:' + name], hipS = MODELS['h:santa'].getObjectByName('Hips'), hipT = model.getObjectByName('Hips');
  const k = name === 'mx_cop' ? 0 : hipT.position.y / hipS.position.y, clips = {};
  for (const n in CLIPS_S) {
    const c = CLIPS_S[n].clone();
    c.tracks = c.tracks.filter((t) => model.getObjectByName(t.name.split('.')[0]) && (t.name.endsWith('.quaternion') || (k && t.name === 'Hips.position')));
    for (const t of c.tracks) if (t.name === 'Hips.position') for (let i = 0; i < t.values.length; i++) t.values[i] *= k;
    clips[n] = c;
  }
  return (MX_RIGS[name] = { clips, map: { Walk: 'Walk', Run: 'Run', Run_Shoot: 'Run', Wave: 'Wave' }, idle: 'Base', death: false, square: true });
}
const CLOTH_TINTS = [0xffffff, 0xc9d4e6, 0xe6cfc0, 0xb8c9b0, 0xd9b8b8, 0x9aa7bd, 0xe8dfc8, 0x8f9a8c];
function makeFigure(coat, isSanta) {
  const stout = isSanta && !!MODELS['h:santa'];      // the stout bearded Santa ("hatch santa" by nitwit.friends, CC BY 4.0), on a different skeleton from everyone else
  const cop = coat === 0x1f2a4a, swat = coat === 0x101010, mx = !isSanta && MX.every((n) => MODELS['h:' + n]) && !!MODELS['h:santa'];
  const name = stout ? 'santa' : swat ? 'mx_swat' : cop ? 'mx_cop' : pick(MX_PEDS);
  const m = cloneSkinned(MODELS['h:' + name]);
  // measure the skeleton, not the mesh: a skinned mesh's own box ignores the armature's scale
  m.updateMatrixWorld(true);
  let lo = Infinity, hi = -Infinity;
  const v = new THREE.Vector3();
  m.traverse((o) => { if (o.isBone) { o.getWorldPosition(v); lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); } });
  const woman = name.includes('woman') || PEOPLE_F.includes(name);
  const k = (isSanta ? 1.95 : (cop || swat) ? 1.82 : (woman ? 1.68 : 1.8) * rand(0.96, 1.05)) / (hi - lo);      // townspeople differ a little in height
  m.scale.setScalar(k);
  m.position.y = -lo * k;
  const g = new THREE.Group(), bone = {};
  g.add(m);
  m.traverse((o) => {
    bone[o.name.replace(/[^A-Za-z0-9]/g, '')] = o;
    if (!o.isMesh) return;
    o.castShadow = true;
    o.frustumCulled = false;
    if (mx && /^(material|Bottom|Shoes|toon|Topmat|Bottommat)$/.test(o.material.name) && !cop && !swat) { o.material = o.material.clone(); o.material.color.set(pick(CLOTH_TINTS)); }
    if (mx && o.material.name === 'Hairmat') { o.material = o.material.clone(); o.material.color.set(pick([0xffffff, 0xffffff, 0x9a9590, 0x6e6a66])); }      // and some with darker hair      // the same few people in differently coloured clothes
    if (((isSanta && !stout) || cop) && !mx) {               // repainted: Santa is the suited man in red with a knitted mask; the police are the armoured man in navy
      const SANTA = { Suit: 0xc8202e, White: 0xf4f1ea, Tie: 0xf4f1ea, Black: 0x16161c, Skin: 0x6a6e7a, Hair: 0x6a6e7a, Eyebrows: 0x2a2c34, Eye: 0xf2efe8 };
      const mats = (Array.isArray(o.material) ? o.material : [o.material]).map((mt) => {
        const c = mt.clone();
        if (isSanta) { if (SANTA[mt.name] !== undefined) c.color.set(SANTA[mt.name]); }
        else if (mt.name === 'Swat') c.color.set(0x1c2a4c);
        else if (mt.name === 'Swat_Black') c.color.set(0x0c0f18);
        return c;
      });
      o.material = Array.isArray(o.material) ? mats : mats[0];
    }
  });
  if (stout || mx) Object.assign(bone, { WristR: bone.RightHand, WristL: bone.LeftHand, UpperArmR: bone.RightArm, LowerArmR: bone.RightForeArm, UpperArmL: bone.LeftArm, LowerArmL: bone.LeftForeArm, Abdomen: bone.Spine, Torso: bone.Spine1, Chest: bone.Spine2 });
  scene.add(g);
  g.updateMatrixWorld(true);
  // holders on the bones, sized in metres whatever the skeleton's own scale
  const holder = (b) => { const h = new THREE.Group(); h.scale.setScalar(1 / b.getWorldScale(new THREE.Vector3()).x); b.add(h); return h; };
  const hand = holder(bone.WristR || bone.LowerArmR);
  hand.rotation.x = Math.PI;            // bones point along +y, the rifle was modelled pointing down
  hand.position.y = 0;
  if (stout) {                          // he comes dressed; as in the title picture a white bandana hides his face from the nose down, and the sack is added
    m.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.some((mt) => /Beard|Moustach/i.test(mt.name))) o.visible = false;      // the beard would poke through the cloth
    });
    {
      const face = holder(bone.Head);     // +z out of the face, +y up, in metres; the nose is about 0.07 above the bone
      const cloth = new THREE.MeshStandardMaterial({ color: 0xffffff, map: TEX.bandana, roughness: 1, side: THREE.DoubleSide });
      // the cloth is laid over the real face: each point is found by casting inwards onto the head, then pulled taut so it spans from the nose to the cheeks instead of dipping in
      g.updateMatrixWorld(true);
      const skins = []; m.traverse((o) => { if (o.isSkinnedMesh && o.visible) skins.push(o); });
      const ray = new THREE.Raycaster(), A = 22, R = 7, y0 = -0.045, y1 = 0.092, th = 2.0, far = 0.45, rad = [];
      const outP = new THREE.Vector3(), axP = new THREE.Vector3();
      for (let r = 0; r <= R; r++) {
        rad.push([]);
        for (let a = 0; a <= A; a++) {
          const t = -th + (2 * th * a) / A, y = y0 + ((y1 - y0) * r) / R;
          face.localToWorld(outP.set(Math.sin(t) * far, y, Math.cos(t) * far)); face.localToWorld(axP.set(0, y, 0));
          ray.set(outP, axP.clone().sub(outP).normalize());
          let d = Infinity;
          for (const sk of skins) { const hit = ray.intersectObject(sk, false)[0]; if (hit && hit.distance < d) d = hit.distance; }
          rad[r].push(d < far ? clamp(far - d, 0.09, 0.24) : 0.125);
        }
      }
      for (let pass = 0; pass < 10; pass++) for (let r = 0; r <= R; r++) for (let a = 0; a <= A; a++) {      // taut: no point lies below the line between its neighbours
        const L = rad[r][Math.max(0, a - 1)], Rr = rad[r][Math.min(A, a + 1)], U = rad[Math.min(R, r + 1)][a], D = rad[Math.max(0, r - 1)][a];
        rad[r][a] = Math.max(rad[r][a], (L + Rr) / 2 - 0.002, (U + D) / 2 - 0.004);
      }
      const bp = [], bu = [], bi = [];
      for (let r = 0; r <= R; r++) for (let a = 0; a <= A; a++) {
        const t = -th + (2 * th * a) / A, y = y0 + ((y1 - y0) * r) / R, rr = rad[r][a] + 0.018;
        bp.push(Math.sin(t) * rr, y, Math.cos(t) * rr); bu.push(a / A, 0.35 + (0.65 * r) / R);
      }
      for (let r = 0; r < R; r++) for (let a = 0; a < A; a++) { const p0 = r * (A + 1) + a; bi.push(p0, p0 + 1, p0 + A + 1, p0 + 1, p0 + A + 2, p0 + A + 1); }
      // below the chin it hangs to a point over the collar
      const tip = bp.length / 3;
      bp.push(0, -0.27, 0.165); bu.push(0.5, 0);
      for (let a = 3; a < A - 3; a++) bi.push(a, tip, a + 1);
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(bu, 2)); bg.setIndex(bi); bg.computeVertexNormals();
      const band = new THREE.Mesh(bg, cloth), drape = new THREE.Group();
      band.castShadow = true;
      face.add(band, drape);
    }
    // a soft, lumpy bag: a ball pulled in to a gathered neck, slumped under its own weight and bulging unevenly where the presents press against the cloth
    const sg = new THREE.SphereGeometry(0.33, 20, 16), sp = sg.attributes.position, sv = new THREE.Vector3();
    for (let i = 0; i < sp.count; i++) {
      sv.fromBufferAttribute(sp, i);
      const t = sv.y / 0.33, ang = Math.atan2(sv.z, sv.x);            // t: -1 bottom .. 1 top
      let r = 1 + 0.13 * Math.sin(ang * 3 + t * 2.1) + 0.09 * Math.sin(ang * 5 - t * 3.4) + 0.06 * Math.sin(ang * 2 + 1.3);      // lumps
      if (t > 0.35) r *= 1 - smooth((t - 0.35) / 0.55) * 0.8;      // gathered towards the neck
      if (t < -0.55) r *= 1.08;                                     // the weight settles at the bottom
      sv.x *= r; sv.z *= r;
      sv.y = (t < 0 ? t * 0.82 : t * 1.25) * 0.33;                  // flatter underneath, drawn up on top
      sv.x += Math.max(0, t) * 0.07; sv.z -= Math.max(0, t) * 0.05; // the neck leans over
      sp.setXYZ(i, sv.x, sv.y, sv.z);
    }
    sg.computeVertexNormals();
    const sackMat = new THREE.MeshStandardMaterial({ color: 0x8a6a3c, map: TEX.cloth, roughness: 1 });
    const sack = new THREE.Mesh(sg, sackMat); sack.name = 'sack';
    const knot = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.16, 7), sackMat); knot.position.set(0.075, 0.5, -0.055); knot.rotation.set(-0.3, 0, -0.5); knot.castShadow = true; sack.add(knot);      // the gathered top
    const cord = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.014, 6, 12), new THREE.MeshStandardMaterial({ color: 0x3a2a18, roughness: 1 })); cord.position.set(0.062, 0.415, -0.045); cord.rotation.set(Math.PI / 2 - 0.3, 0.45, 0); sack.add(cord);
    sack.castShadow = true;
    const back = holder(bone.Chest);
    sack.position.set(0.125, -0.25, -0.34); sack.rotation.set(0.45, 0, 0);      // slung down his back, the neck coming up over the left shoulder into his left hand
    knot.name = 'sackKnot';
    back.add(sack);
    g.userData = { sackHolder: back };
  } else if (isSanta) {
    const red = lam(0xc41c2e), white = lam(0xf4f1ea), black = lam(0x15161b);
    const hat = holder(bone.Head);      // hat over the knitted mask
    mesh(hat, CONE, red, 0, 0.44, -0.03).scale.set(0.15, 0.36, 0.15);
    mesh(hat, CYL, white, 0, 0.25, 0).scale.set(0.17, 0.07, 0.17);
    mesh(hat, BALL, white, 0, 0.64, -0.03).scale.setScalar(0.06);
    const chest = holder(bone.Chest);   // fur collar and the sack on the back
    mesh(chest, CYL, white, 0, 0.16, 0).scale.set(0.17, 0.08, 0.17);
    mesh(chest, BALL, lam(0x8f7446), 0.12, 0.02, -0.26).scale.set(0.26, 0.34, 0.22);
    const hips = holder(bone.Hips);     // belt, buckle and the fur hem of the coat
    mesh(hips, CYL, black, 0, 0.1, 0).scale.set(0.2, 0.07, 0.17);
    box(hips, 0.09, 0.08, 0.03, lam(0xe6c170), 0, 0.1, 0.165);
    mesh(hips, CYL, white, 0, -0.06, 0).scale.set(0.22, 0.07, 0.19);
    for (const b of [bone.LowerArmL, bone.LowerArmR]) mesh(holder(b), CYL, white, 0, 0.22, 0).scale.set(0.06, 0.06, 0.06);   // cuffs
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  }
  const dummy = () => ({ rotation: { x: 0 } });
  g.userData = { stout, inner: m, innerY: m.position.y, mixer: new THREE.AnimationMixer(m), actions: {}, cur: '', curAction: null, rig: mx ? mxRig(name) : null, female: name.includes('woman') || PEOPLE_F.includes(name), legs: [dummy(), dummy()], arms: [dummy(), dummy()], hand, bone, runner: isSanta || cop || swat, gun: 0 };
  g.rotation.order = 'YXZ';       // yaw first, so tipping forwards follows the facing direction
  figures.push(g);
  act(g, 'Idle');
  return g;
}
// switch a figure to a named animation, cross-fading from whatever it was doing
function act(fig, name) {
  const u = fig.userData;
  const clip = u.stout ? CLIPS_S[{ Walk: 'Walk', Run: 'Run', Run_Shoot: 'Run', Wave: 'Wave' }[name] || 'Base'] : u.rig ? u.rig.clips[u.rig.map[name] || u.rig.idle] : (u.female && CLIPS_F[name]) || CLIPS[name];
  if (u.cur === name || !clip) return;
  const a = (u.actions[name] ??= u.mixer.clipAction(clip));
  if (a === u.curAction) { u.cur = name; return; }      // the same loop under another name: carry on
  if (name === 'Death' && !u.stout && !(u.rig && !u.rig.death)) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
  a.reset().fadeIn(0.14).play();
  if (u.curAction) u.curAction.fadeOut(0.14);
  u.curAction = a; u.cur = name;
}
// the game describes what a body is doing with a stride and two arm angles; this picks the matching animation
function pose(fig, swing, armL, armR) {
  const u = fig.userData, up = armL < -2.2 && armR < -2.2;
  // the stride passes through zero twice a cycle: without this memory the walk would drop to "standing" for a frame and start again from its first pose
  const now = performance.now() / 1000;
  if (Math.abs(swing) > 0.02) u.strideAt = now;
  if (Math.abs(swing) > 0.02 || now - (u.strideAt ?? -9) < 0.15) act(fig, u.runner || up ? (u.gun === 2 ? 'Run_Shoot' : 'Run') : 'Walk');
  else if (up) act(fig, 'HitRecieve');                         // hands thrown up
  else if (armL < -1.0 && armR < -1.0) act(fig, 'Interact');   // reaching for something
  else if (armL < -2 || armR < -2) act(fig, 'Punch_Right');    // shaking a fist
  else act(fig, u.gun === 2 ? 'Idle_Gun_Shoot' : u.gun === 1 ? 'Idle_Gun' : 'Idle');
}
// the stout Santa has no clips for aiming, reaching, falling or raising his hands: those are set on the bones after his walk/run/stand loop has been applied
const _qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.76);
// arm rotations found by search on this skeleton (hand ahead of the shoulder, above it, or ahead and low); the left arm is the mirror image
const _AIM = [0.283, 0.707, -0.484, 0.431], _UP = [-0.065, -0.512, 0.825, 0.231], _LOW = [-0.501, -0.865, -0.002, -0.004], _STRAIGHT = [0, 0, 0, 1];
const _mir = (q) => [q[0], -q[1], -q[2], q[3]];
const _FIST = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1.2);
const _GRIP_ARM = [-0.174, 0.165, -0.961, -0.141], _GRIP_FORE = [0, 0, 0.932, 0.362];      // left hand up at the left shoulder, on the sack's neck
const STOUT_POSE = {                  // { state: { BoneName: [x, y, z, w] } }
  Idle_Gun: { RightArm: _AIM, RightForeArm: _STRAIGHT },
  Interact: { RightArm: _LOW, RightForeArm: _STRAIGHT, LeftArm: _mir(_LOW), LeftForeArm: _STRAIGHT },
  HitRecieve: { RightArm: _UP, RightForeArm: _STRAIGHT, LeftArm: _mir(_UP), LeftForeArm: _STRAIGHT },
  Punch_Right: { RightArm: _UP, RightForeArm: _STRAIGHT },
  Reach: { RightArm: _LOW, RightForeArm: _STRAIGHT, Spine: [0.17, 0, 0, 0.985] },      // a hand on the car door, leaning in
};
function stoutPose(f, dt) {
  const u = f.userData, b = u.bone, st = u.poseNow && u.poseNow.until > game.clock ? u.poseNow.name : u.cur;
  const standing = !(st === 'Walk' || st === 'Run' || st === 'Run_Shoot' || st === 'Wave');
  if (standing && b.Hips && (u.stout || u.rig.square)) b.Hips.quaternion.premultiply(_qy);      // the standing loop is turned to one side: square the figure up
  const P = STOUT_POSE[st === 'Idle_Gun_Shoot' || st === 'Run_Shoot' ? 'Idle_Gun' : st];
  if (u.stout && !u.noSack && !(P && P.LeftArm) && st !== 'Wave' && st !== 'Death') {
    b.LeftArm.quaternion.fromArray(_GRIP_ARM); b.LeftForeArm.quaternion.fromArray(_GRIP_FORE);
    // and the fingers close into a fist around it, instead of lying open on the cloth
    if (!u.grip) u.grip = Object.keys(b).filter((k) => /^LeftHand(Index|Middle|Ring|Pinky)[123]$/.test(k)).map((k) => [b[k], b[k].quaternion.clone().multiply(_FIST)]);
    for (const [bn, q] of u.grip) bn.quaternion.copy(q);
  }      // the left hand keeps hold of the neck of the sack
  if (P) for (const n in P) if (b[n]) b[n].quaternion.fromArray(P[n]);
  // falling: no clip for it, so the whole body is laid down
  if (u.rig && u.rig.death) return;       // this one has a real falling animation
  u.fall = clamp((u.fall || 0) + (st === 'Death' ? dt / 0.55 : -dt / 0.2), 0, 1);
  const k = smooth(u.fall);
  u.inner.rotation.x = -k * Math.PI / 2; u.inner.position.y = u.innerY + k * 0.22;
}
const santa = makeFigure(0xd92b2b, true);
const victims = [];   // drivers who were thrown out

// ---------- cars (right-hand drive: the driver's door is on local -x) ----------
const CAR_COLORS = [0x3b7dd8, 0xe0b23c, 0x4fae6a, 0xd8d8de, 0x8a5bd0, 0xe07a3c, 0x2e3a52, 0xd85a8a];
const GLASS = new THREE.MeshLambertMaterial({ color: 0x8fb0d8, transparent: true, opacity: 0.38 });
const SEAT_SCALE = 0.72, DOOR_OPEN = 1.2;
const cars = [];
const CAR_S = 0.72;         // the car models are about 6 units long
const GLB_YAW = { police: Math.PI / 2, priora: Math.PI / 2, vaz: 0, revuelto: 0 };      // which way each downloaded car faces
const PAINTS = [0x15171c, 0x6b1414, 0x1d3557, 0x8a8f98, 0xd8d8d2, 0x23402b, 0x5a4632];
const CARS = {
  sedan: [{ glb: 'priora', len: 4.5, yaw: GLB_YAW.priora, paint: true }, { glb: 'priora', len: 4.5, yaw: GLB_YAW.priora, paint: true }, { glb: 'vaz', len: 4.3, yaw: GLB_YAW.vaz },
    ['Car5_Taxi', ['car5_taxi.png']]],
  truck: [['Car4', ['car4.png', 'car4_grey.png', 'car4_lightgrey.png', 'car4_lightorange.png']], ['Car8', ['Car8.png', 'Car8_grey.png', 'Car8_mail.png', 'Car8_purple.png']]],
  police: [{ glb: 'police', len: 4.9, yaw: GLB_YAW.police }],
  swat: [['Car8', ['Car8_grey.png']]],
  sport: [{ glb: 'revuelto', len: 4.95, yaw: GLB_YAW.revuelto, sport: true }],      // the hidden one in the goods yard
};
function makeCar(x, z, h, type, occupied) {
  const spec = pick(CARS[type] || CARS.sedan), g = new THREE.Group(), body = new THREE.Group();
  let model;
  if (spec.glb) {                      // a complete model, wheels included
    model = fitModel(spec.glb, spec.len, spec.yaw);
    if (spec.paint) {                  // respray the bodywork: the material covering the most surface
      const area = new Map();
      model.traverse((o) => { if (o.isMesh) area.set(o.material, (area.get(o.material) || 0) + o.geometry.attributes.position.count); });
      const main = [...area].sort((a, b) => b[1] - a[1])[0][0], paintMat = main.clone();
      paintMat.color.set(pick(PAINTS)); paintMat.metalness = 0.6; paintMat.roughness = 0.3;
      model.traverse((o) => { if (o.isMesh && o.material === main) o.material = paintMat; });
    }
  } else {
    const [name, skins] = spec, mat = carMat(pick(skins));
    model = MODELS['o:' + name].clone(true);
    model.traverse((o) => { if (o.isMesh) { o.material = mat; o.castShadow = o.receiveShadow = true; } });
    model.scale.setScalar(CAR_S);
  }
  body.add(model);
  g.add(body);
  const bb = new THREE.Box3().setFromObject(model), wheels = [];
  if (spec.glb === 'priora') box(body, 0.62, 0.2, 0.05, lam(0xdcdcd4), 0, 0.43, bb.max.z + 0.005);      // an ordinary plate over the model's bright red one
  const hw = (bb.max.x - bb.min.x) / 2 - 0.14, axle = spec.glb ? [] : [[bb.max.z * 0.6, 'front'], [bb.min.z * 0.58, 'back']];
  for (const sx of [-1, 1]) for (const [wz, where] of axle) {
    const w = MODELS['o:Wheel'].clone(true);
    w.traverse((o) => { if (o.isMesh) { o.material = MAT.wheel; o.castShadow = true; } });
    w.scale.setScalar(CAR_S);
    w.position.set(sx * hw, 0.46 * CAR_S, wz);
    w.rotation.order = 'YXZ';
    w.name = 'wheel-' + where;
    g.add(w);
    wheels.push(w);
  }
  if (!spec.sport) for (const sx of [-1, 1]) {           // head and tail lamps (the sports car has its own)
    box(body, 0.34, 0.14, 0.06, glow(0xfff2c0), sx * (hw - 0.22), 0.62, bb.max.z + 0.01);
    box(body, 0.3, 0.12, 0.06, glow(0xff3030), sx * (hw - 0.2), 0.68, bb.min.z - 0.01);
  }
  const door = new THREE.Group();      // the models have no separate door; kept so the door timing still drives sound and motion
  body.add(door);
  const S = { seatZ: 0.2, seatY: 0, roof: bb.max.y };
  scene.add(g);
  const truck = type === 'truck';
  const car = { mesh: g, body, door, doorA: 0, wheels, S, x, z, h, vx: 0, vz: 0, home: { x, z, h }, occupied, driver: null, stolen: false,
    max: spec.sport ? 43 : truck ? 25 : 31, accel: spec.sport ? 27 : truck ? 13 : 17 };
  if (spec.sport) {                    // turbo: a tank that empties in a few seconds and refills by itself; two flames at the back while it burns
    car.sport = true; car.lift = 0.235; car.turbo = 1; car.boost = false; car.flames = [];
    for (const sx of [-0.28, 0.28]) { const f = box(body, 0.16, 0.12, 0.7, glow(0x6ab8ff), sx, 0.42, bb.min.z - 0.3); f.visible = false; car.flames.push(f); }
  }
  cars.push(car);
  return car;
}
// local car coordinates (lx to the left, lz forward) -> world
function carPoint(c, lx, lz) {
  return { x: c.x + Math.cos(c.h) * lx + Math.sin(c.h) * lz, z: c.z - Math.sin(c.h) * lx + Math.cos(c.h) * lz };
}
function seatFigure(fig, c) {
  const p = carPoint(c, -0.42, c.S.seatZ);
  fig.position.set(p.x, c.S.seatY, p.z);
  fig.rotation.set(0, c.h, 0);
  fig.scale.setScalar(SEAT_SCALE);
  pose(fig, 1.3, -1.2, -1.2);
  fig.visible = false;          // the cabin is solid, so whoever is driving cannot be seen
}

makeCar(1.2, blockPos(2) + BLOCK / 2 + 2.9, -Math.PI / 2, 'sedan', true);   // parked at the kerb straight ahead of where Santa starts
for (let i = 0; i < 14; i++) {
  const c = roadC(Math.floor(rand(0, N + 1)));
  const along = blockPos(Math.floor(rand(0, N))) + rand(-12, 12), side = pick([-1, 1]) * 4.0;
  const type = Math.random() < 0.35 ? 'truck' : 'sedan', occ = Math.random() < 0.5;
  if (Math.random() < 0.5) makeCar(along, c + side, side > 0 ? Math.PI / 2 : -Math.PI / 2, type, occ);
  else if (!shutAt(c + side, along)) makeCar(c + side, along, side > 0 ? Math.PI : 0, type, occ);
}
for (const [x, z, h, type] of lotCars) makeCar(x, z, h, type || 'sedan', false);      // standing in the yards and car parks: nobody in them
// moving traffic: each car starts half-way along a street, heading for the next junction
let tries = 60;
for (let i = 0; i < 8; i++) {
  const k = Math.floor(rand(0, N + 1)), l = Math.floor(rand(0, N)), horiz = i % 2 === 0, sgn = pick([-1, 1]);
  const a = { x: horiz ? roadC(l) : roadC(k), z: horiz ? roadC(k) : roadC(l) }, b = { x: a.x + (horiz ? PITCH : 0), z: a.z + (horiz ? 0 : PITCH) };
  if (edgeShut(a.x, a.z, b.x, b.z)) continue;
  const from = sgn > 0 ? a : b, to = sgn > 0 ? b : a, fx = Math.sign(to.x - from.x), fz = Math.sign(to.z - from.z);
  const sx = (a.x + b.x) / 2 + fz * 3.2, sz = (a.z + b.z) / 2 - fx * 3.2;
  // not on top of a car already standing there, and nowhere near where Santa starts: the car he is meant to take stays clear
  if (Math.hypot(sx, sz - (blockPos(2) + 16.2)) < 34 || cars.some((o) => Math.hypot(o.x - sx, o.z - sz) < 9)) { if (--tries > 0) i--; continue; }
  const c = makeCar(sx, sz, Math.atan2(fx, fz), Math.random() < 0.3 ? 'truck' : 'sedan', true);
  c.route0 = { prev: from, node: to };
}
function trafficAI(c, dt) {
  const sp = Math.hypot(c.vx, c.vz);
  if (Math.hypot(c.node.x - c.x, c.node.z - c.z) < 7) {            // at a junction: straight on, left or right, never back the way it came
    const here = c.node, opts = [[PITCH, 0], [-PITCH, 0], [0, PITCH], [0, -PITCH]].map(([ox, oz]) => ({ x: here.x + ox, z: here.z + oz }))
      .filter((n) => Math.abs(n.x) <= HALF && Math.abs(n.z) <= HALF && !(n.x === c.prev.x && n.z === c.prev.z) && !edgeShut(here.x, here.z, n.x, n.z));
    c.prev = here; c.node = pick(opts);
  }
  const dx = c.node.x - c.prev.x, dz = c.node.z - c.prev.z, L = Math.hypot(dx, dz) || 1;
  const tx = c.node.x + (dz / L) * 3.2 - (dx / L) * 4, tz = c.node.z - (dx / L) * 3.2 - (dz / L) * 4;        // keep left of the centre line
  let diff = Math.atan2(tx - c.x, tz - c.z) - c.h;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  const fx = Math.sin(c.h), fz = Math.cos(c.h), ahead = (x, z, r) => { const ox = x - c.x, oz = z - c.z, along = ox * fx + oz * fz; return along > 0 && along < r && Math.abs(ox * fz - oz * fx) < 2.2; };
  c.panicT = Math.max(0, (c.panicT || 0) - dt);
  const blocked = !c.panicT && (cars.some((o) => o !== c && ahead(o.x, o.z, 10)) || (!player.car && ahead(player.x, player.z, 8)) || peds.some((q) => !q.dead && ahead(q.x, q.z, 7)));
  const cruise = c.panicT ? 22 : Math.abs(diff) > 0.5 ? 6 : 10.5;
  c.ai = { thr: blocked ? (sp > 0.6 ? -1 : 0) : sp < cruise ? 0.6 : sp > cruise + 2 ? -0.5 : 0, steer: clamp(diff * 2.2, -1, 1) };
}
// something loud or violent happened: people nearby run, drivers put their foot down
function alarm(x, z, r) {
  for (const q of peds) if (!q.dead && Math.hypot(q.x - x, q.z - z) < r) {
    if (!(q.panic > 0)) { q.flip = true; q.src = { x, z }; if (Math.random() < 0.9) cry(q); }
    q.panic = 7;
  }
  for (const c of cars) if (c.route0 && c.driver && Math.hypot(c.x - x, c.z - z) < r) c.panicT = 8;
}

// ---------- beacon / presents / snow ----------
const beacon = mesh(scene, new THREE.CylinderGeometry(1.6, 1.6, 90, 16, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xffd45e, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }), 0, 45, 0);
const ring = mesh(scene, new THREE.RingGeometry(THROW_RANGE - 0.5, THROW_RANGE, 64),
  new THREE.MeshBasicMaterial({ color: 0xffd45e, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }), 0, 0.3, 0);
ring.rotation.x = -Math.PI / 2;

const WRAPS = [[0xe23b3b, 0xffe07a], [0x2f8f5a, 0xffffff], [0x3b6fd8, 0xffd45e], [0xffffff, 0xe23b3b]];
function makePresent() {
  const g = prop(pick(['present-a-cube', 'present-a-rectangle', 'present-b-cube', 'present-b-round']), 0.9);
  g.children[0].position.y -= 0.35;
  scene.add(g);
  return g;
}
const flying = [];   // presents in the air
const dropped = [];  // presents left at doors (removed on restart)

const SNOW_N = 1800, SNOW_BOX = 90;
const snowPos = new Float32Array(SNOW_N * 3);
for (let i = 0; i < SNOW_N * 3; i++) snowPos[i] = rand(0, SNOW_BOX);
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.42, map: TEX.dot, transparent: true, opacity: 0.9, depthWrite: false }));
snow.frustumCulled = false;
scene.add(snow);

// ---------- state ----------
const START_Z = blockPos(2) + 16.2, START_H = 0;      // in the park, facing the road, with the sleigh behind him
const player = { x: 0, z: START_Z, h: START_H, car: null, walk: 0, anim: null };
const game = { mode: 'title', time: START_TIME, score: 0, target: null, shake: 0, camH: START_H, camX: 0, camZ: START_Z, clock: 0 };
const keys = { up: false, down: false, left: false, right: false, fire: false, turbo: false };
const mouse = { ndc: new THREE.Vector2(), used: false };
let touchedAt = -1e9;
addEventListener('touchstart', () => { touchedAt = performance.now(); }, { passive: true });
const fromTouch = () => performance.now() - touchedAt < 1200;
const _aimRay = new THREE.Raycaster(), _aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _aimHit = new THREE.Vector3();
function aimAngle() {                // direction from Santa to the point on the ground under the pointer
  _aimRay.setFromCamera(mouse.ndc, camera);
  _aimPlane.constant = -(player.y + 1);
  if (!_aimRay.ray.intersectPlane(_aimPlane, _aimHit)) return player.h;
  return Math.atan2(_aimHit.x - player.x, _aimHit.z - player.z);
}
addEventListener('mousemove', (e) => { if (fromTouch()) return; mouse.ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); mouse.used = true; mouse.at = performance.now(); });
canvas.addEventListener('mousedown', (e) => { if (e.button === 0 && game.mode === 'play' && !fromTouch()) { keys.fire = true; mouse.down = true; mouse.at = performance.now(); } });
addEventListener('mouseup', (e) => { if (e.button === 0) { keys.fire = false; mouse.down = false; } });
function nextWeapon() {
  if (player.arsenal.length > 1) player.weapon = player.arsenal[(player.arsenal.indexOf(player.weapon) + 1) % player.arsenal.length];
  if (player.weapon && !player.car && wantedLevel() < 2) santaLine('hunt', 0.2);      // gun out, looking around: "now where are the naughty ones"
}

function pickTarget() {
  let pool = houses.filter((h) => !h.done);
  if (!pool.length) { houses.forEach((h) => (h.done = false)); pool = houses.slice(); }
  const dist = (h) => Math.hypot(h.x - player.x, h.z - player.z);
  const far = pool.filter((h) => dist(h) > 70 && dist(h) < 190);
  game.target = pick(far.length ? far : pool);
  game.gold = game.score > 0 && game.score % 4 === 3;      // every so often: an express delivery worth double
  beacon.material.color.set(game.gold ? 0xff5ad0 : 0xffd45e);
  ring.material.color.set(game.gold ? 0xff5ad0 : 0xffd45e);
  beacon.position.set(game.target.x, 45, game.target.z);
  ring.position.set(game.target.x, 0.3, game.target.z);
  ring.scale.setScalar((Math.max(game.target.w, game.target.d) / 2 + 4) / THROW_RANGE);     // the ring marks where to get out
}

function reset() {
  setSack(true);
  album.length = 0; $('album').innerHTML = ''; $('viewer').classList.remove('on');
  endPhoto();
  endSlow();
  newRunVoices();
  endDawn();
  $('alarm').classList.remove('on'); game.tickSec = -1; game.lateSaid = false;
  game.free = false; game.won = false; document.body.classList.remove('free');
  for (const v of victims) scene.remove(v.fig);
  victims.length = 0;
  if (game.bust) { scene.remove(game.bust.cop); game.bust = null; }
  for (const c of cars) c.holdDoor = false;
  $('busted').classList.remove('on'); $('lights').classList.remove('on');
  for (const c of police) { scene.remove(c.mesh); cars.splice(cars.indexOf(c), 1); }
  police.length = 0;
  for (const c of cars.filter((c) => c.cheat)) { scene.remove(c.mesh); cars.splice(cars.indexOf(c), 1); }
  bustT = 0; safeT = 0; game.score = 0; game.stolen = 0; game.lastLevel = 0; game.copT = 0;
  Object.assign(game, { hp: 100, armor: 0, hitT: 0, hurtA: 0, death: null, visible: false, calmT: 0, seen: { x: 0, z: 0 } });
  if (game.home && game.home.out) scene.remove(game.home.out.fig);
  game.home = null;
  for (const hh of houses) { hh.alerted = false; hh.quiet = 0; hh.asked = false; }
  for (const st of stains) scene.remove(st.m);
  stains.length = 0;
  for (const f of fires) if (f.junk) scene.remove(f.junk);
  fires.length = 0;
  for (const d of debris) scene.remove(d.m);
  debris.length = 0;
  if (heli) { scene.remove(heli.g, heli.spot, heli.spot.target); heli = null; }
  if (heliGain) heliGain.gain.value = 0;
  heliT = 6;
  for (const sh of shells) scene.remove(sh.m);
  shells.length = 0;
  santa.userData.frozen = false; santa.userData.cur = ''; act(santa, 'Idle');
  for (const o of officers) scene.remove(o.fig);
  officers.length = 0;
  clearWeapons();
  player.jy = 0; player.jv = 0;
  for (const c of cars) {
    Object.assign(c, { damage: 0, fuse: 0, wreck: false, emit: 0, panicT: 0, ai: null, y: 0, vy: 0, wasRamp: false });
    if (c.route0) { c.prev = c.route0.prev; c.node = c.route0.node; }
    c.body.scale.z = 1; c.body.rotation.x = 0;
    c.mesh.traverse((o) => { if (o.userData.mat) { o.material = o.userData.mat; o.userData.mat = null; } });
  }
  fxLife.fill(0); fxPos.fill(-100);
  game.blast = null; game.crime = 0; game.kills = 0;
  spawnPeds();
  for (const c of cars) {
    if (c.sport) { c.turbo = 1; c.boost = false; c.seen = false; }
    Object.assign(c, c.home, { vx: 0, vz: 0, stolen: false, doorA: 0 });
    if (c.driver) scene.remove(c.driver);
    c.driver = c.occupied ? makeFigure(pick([0x3b5f8a, 0x6a4a7a, 0x4a6a4a, 0x8a5a3a, 0x555c6a]), false) : null;
  }
  for (const p of dropped.concat(flying.map((f) => f.mesh))) scene.remove(p);
  dropped.length = 0; flying.length = 0;
  houses.forEach((h) => (h.done = false));
  for (const p of pumps) { p.dead = false; p.fuse = -1; p.hp = PUMP_HP; p.ram = 0; p.g.scale.y = 1; p.g.traverse((o) => { if (o.userData.mat) { o.material = o.userData.mat; o.userData.mat = null; } }); }
  for (const c of caches) { c.wait = 0; c.g.visible = true; if (c.gun) c.gun.visible = false; }
  Object.assign(player, { x: 0, y: 0, z: START_Z, h: START_H, car: null, anim: null, climb: null, roof: null });
  Object.assign(game, { time: START_TIME, score: 0, shake: 0, camH: player.h, camX: player.x, camZ: player.z, camT: 1 });
  santa.scale.setScalar(1);
  santa.rotation.set(0, player.h, 0);
  pickTarget();
}

// ---------- ui ----------
let toastTimer = 0;
function toast(text, kind = '') {
  if (kind !== 'say') return;          // the game does not narrate itself; only shouted lines appear
  const t = $('toast');
  t.textContent = text;
  t.className = 'on ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = kind), 1500);
}
const SHOUTS_DRIVER = [['e1', 'うわっ！？'], ['e2', 'ちょ、何すんだ！'], ['e3', 'サンタが車泥棒！？'], ['e4', '待て、このヒゲ！'], ['e5', 'ローンあと5年あるのに！']];
const SHOUTS_OWNER = [['o1', 'こらー！わしの車！'], ['o2', '泥棒ー！'], ['o4', '車返せー！']];

// ---------- audio (synthesised, starts on first click) ----------
// ---------- audio: recorded samples and a car radio (sources in assets/audio/SOURCES.txt), started on the first click ----------
let ac = null, engGain = null, engSrc = null, eng12Src = null, engA = null, eng12 = null, sirenGain = null, heliGain = null, skidGain = null, skidSrc = null, radio = null, radioGain = null;
const SND = {};
const VOICES = true;       // spoken lines (Japanese, generated with ElevenLabs); set to false for text only
const BUILD = 81;            // bump when a sound file changes, so browsers do not play a stale copy
const SOUND_FILES = ['skid', 'amb_town', 'amb_crowd', 'amb_birds', 'car_pass', 'door_open', 'door_close', 'engine', 'engine_v12', 'start', 'thump', 'horn', 'shot_pistol', 'shot_smg', 'shot_shotgun', 'shot_ak', 'rocket', 'crash', 'bodyhit', 'pickup', 'medkit', 'boom1', 'boom2', 'cannon', 'siren', 'heli', 'tick', 'rooster', 'sting', 'shutter', 'voice/n_ph', 'voice/cheese_a', 'voice/cheese_t', 'voice/cheese_g', 'voice/cheese_x', 'voice/cheese_y', 'voice/cheese_z', 'voice/pm13x', 'voice/pm13y', 'voice/pm13z', ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => 'voice/n_k' + i), 'voice/n_s21', 'voice/n_s22', 'voice/n_s23', 'voice/n_s24', ...[1, 2, 3, 4, 5, 6].map((i) => 'voice/n_q' + i), ...[1, 2, 3, 4, 5].map((i) => 'voice/n_r' + i), ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => 'voice/n_c' + i), ...Array.from({ length: 10 }, (_, i) => 'voice/mn' + (i + 1)), ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((i) => ['voice/m' + i, 'voice/n_p' + i]),
  ...[1, 2, 3, 4, 5, 6].flatMap((i) => ['voice/v' + i + 'a', 'voice/v' + i + 'b']),
  ...Array.from({ length: 16 }, (_, i) => ['k', 'j', 'b'].map((v) => 'voice/t' + (i + 1) + v)).flat(), 'voice/p1', 'voice/p2', 'voice/p3', 'voice/p4', 'voice/p5', 'voice/p6', 'voice/p7', 'voice/p8', ...Array.from({ length: 9 }, (_, i) => 'voice/n_g' + (i + 1)), ...Array.from({ length: 20 }, (_, i) => 'voice/n_s' + (i + 1)),
  ...Array.from({ length: 12 }, (_, i) => ['a', 't', 'g'].map((v) => 'voice/pf' + (i + 1) + v).concat(['x', 'y', 'z'].map((v) => 'voice/pm' + (i + 1) + v))).flat(),
  ...[1, 2, 3, 4, 5, 6].map((i) => 'voice/a' + i), ...Array.from({ length: 22 }, (_, i) => 'voice/b' + (i + 1)), 'voice/c1', 'voice/c2', 'voice/c3', 'voice/c4', 'voice/d1', 'voice/d2', 'voice/d3',
  ...[1, 2, 3, 4, 5, 6, 7].flatMap((i) => ['a', 't', 'g'].map((t) => 'voice/sf' + i + t).concat(['x', 'y', 'z'].map((t) => 'voice/sm' + i + t))),
  ...[1, 2, 3, 4, 5].flatMap((i) => ['voice/e' + i + 'm', 'voice/e' + i + 'f']), 'voice/o1', 'voice/o2', 'voice/o3', 'voice/o4'];
const STATIONS = [['SANTA MIC', ['radio_song5', 'radio_song6', 'radio_song7', 'radio_song8', 'radio_song9']],      // Japanese songs written for the game: the station the radio starts on
  ['XMAS 12.25', ['radio_rap1', 'radio_rap2', 'radio_rap3', 'radio_song4']],      // rap
  ['North Pole FM', ['radio_king', 'radio_wish', 'radio_tree']], ['COAL FM', ['radio_trap1', 'radio_trap2', 'radio_trap3', 'radio_trap4', 'radio_trap5', 'radio_trap6']],
  ['RUDOLPH 808', ['radio_hip1', 'radio_hip2', 'radio_hip3', 'radio_hip4', 'radio_hip5', 'radio_hip6', 'radio_hip7', 'radio_hip8', 'radio_hip9', 'radio_hip10', 'radio_hip11']]];      // one station per genre; R (or the radio button) changes it
let station = 0, RADIO = STATIONS[0][1];
const RADIO_INFO = { radio_king: 'Good King Wenceslas — Airmen of Note', radio_wish: 'We Wish You a Merry Christmas — USAF Band of Mid-America', radio_tree: 'O Christmas Tree — Airmen of Note',
  radio_trap1: 'Chimney Drop', radio_trap2: 'Sleigh Got Totaled', radio_trap3: 'Naughty List', radio_trap4: 'No Reindeer', radio_trap5: 'Coal Season', radio_trap6: 'Midnight Delivery',
  radio_song5: '午前4時のサンタクロース', radio_song6: 'トナカイなしのクリスマスイブ', radio_song7: '助手席のサンタ', radio_song8: '来年までのおやすみ', radio_song9: '黒いサンタの掟', radio_rap1: 'Strictly Uncontrolled', radio_rap2: 'Midnight Payload', radio_rap3: 'Carbon Fiber Crown', radio_song4: 'No Milk No Cookies', radio_hip1: 'V12 Sleigh', radio_hip2: 'Blue Christmas Eve', radio_hip3: 'List Checked Twice', radio_hip4: 'Red Suit Black Mask', radio_hip5: 'Chimney Flow', radio_hip6: 'Milk & Cookies', radio_hip7: 'Turbo Rudolph', radio_hip8: 'Black Ice', radio_hip9: 'No Brakes on 24th', radio_hip10: 'Present Drop', radio_hip11: 'Silent Night Shift' };      // the trap station's titles are the game's own; the real ones are in assets/audio/SOURCES.txt
let radioCard = 0;
function showRadio() {
  const off = station >= STATIONS.length;
  $('track').textContent = off ? '' : RADIO_INFO[RADIO[radioIx]];
  $('station').textContent = off ? 'RADIO OFF' : STATIONS[station][0];
  $('radio').classList.add('on');
  clearTimeout(radioCard);
  radioCard = setTimeout(() => $('radio').classList.remove('on'), 5200);
}
let radioIx = Math.floor(Math.random() * RADIO.length);
function nextStation() {
  if (!radio || !player.car || game.mode !== 'play') return;
  station = (station + 1) % (STATIONS.length + 1);      // the slot after the last station is OFF
  play('tick', 0.5);
  if (station >= STATIONS.length) { radio.pause(); showRadio(); return; }
  RADIO = STATIONS[station][1]; radioIx = Math.floor(Math.random() * RADIO.length);
  radio.src = './assets/audio/' + RADIO[radioIx] + '.mp3'; radio.play().catch(() => {}); showRadio();
}
function applySet() {
  if (mix.master) { mix.master.gain.value = SET.master; mix.music.gain.value = SET.music; mix.voice.gain.value = SET.voice; mix.sfx.gain.value = SET.sfx; }
  document.body.classList.toggle('nosubs', !SET.subs);
  try { localStorage.setItem('santaSet', JSON.stringify(SET)); } catch (e) {}
}
// the later voices (several hundred short clips) travel as one file and stay compressed in memory; a clip is decoded when it is wanted
const VOX = { idx: null, bin: null };
function loadVox() {
  fetch('./assets/audio/vox.json?v=' + BUILD).then((r) => r.json()).then((j) => { VOX.idx = j; }).catch(() => {});
  fetch('./assets/audio/vox.bin?v=' + BUILD).then((r) => r.arrayBuffer()).then((b) => { VOX.bin = b; }).catch(() => {});
}
// a speaker's channel: what that one person is saying now. Nobody is ever heard twice at once.
const chOf = (o) => (o.ch ??= { src: null, until: 0, gen: 0, scream: false });
const talking = (o) => !!ac && !!o.ch && ac.currentTime < o.ch.until;
function hush(ch) { if (ch.src) { try { ch.src.stop(); } catch (e) {} } ch.src = null; ch.until = 0; ch.gen++; ch.scream = false; }
function take(ch, src, len) { hush(ch); ch.src = src; ch.until = ac.currentTime + len; }
const santaCh = { src: null, until: 0, gen: 0, scream: false };
const santaTalking = () => !!ac && ac.currentTime < santaCh.until;
// the one line being spoken in the town right now, whoever says it: a new line either waits for it or cuts it off, never runs over it
const lineCh = { src: null, until: 0, gen: 0, scream: false };
const lineOn = () => !!ac && ac.currentTime < lineCh.until;
const screams = new Set();          // cries sounding now: they stop the moment somebody speaks, and none start while a line is on
function hushScreams() { for (const s of screams) { try { s.stop(); } catch (e) {} } screams.clear(); }
function lineTake(src, len) { take(lineCh, src, len); hushScreams(); }
function screamTake(src) { screams.add(src); src.onended = () => screams.delete(src); }
function vox(name, vol = 1, rate = 1, muffled = false, ch = null, cry = false) {      // returns how long it lasts, 0 if it cannot be played; on a channel it replaces whatever that speaker was saying
  const e = VOX.idx && VOX.bin && VOX.idx[name];
  if (!e || !ac || !VOICES || vol <= 0.02) return 0;
  if (ch === santaCh && santaTalking()) return 0;      // Santa finishes what he is saying before anything else of his starts
  if (cry && lineOn()) return 0;
  let tok = 0, tokL = 0;
  if (ch) { hush(ch); tok = ch.gen; ch.until = ac.currentTime + e[2] / rate + 0.12; }
  if (!cry) { hush(lineCh); tokL = lineCh.gen; lineCh.until = ac.currentTime + e[2] / rate + 0.12; hushScreams(); }
  ac.decodeAudioData(VOX.bin.slice(e[0], e[0] + e[1])).then((buf) => {
    if ((ch && ch.gen !== tok) || (!cry && lineCh.gen !== tokL)) return;            // cut off before it began
    const src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = buf; src.playbackRate.value = rate; g.gain.value = vol;
    if (muffled) { const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500; src.connect(lp).connect(g); } else src.connect(g);
    g.connect(ch === santaCh ? mix.voice : mix.ped); src.start();
    if (ch) ch.src = src;
    if (cry) screamTake(src); else lineCh.src = src;
  }).catch(() => {});
  return e[2] / rate;
}
// the town itself: a bed of distant traffic, people talking where there are people, the cars going past, birds in the morning
const amb = { ready: false, cars: [] };
function initAmbient() {
  const loop = (name) => { const src = ac.createBufferSource(), g = ac.createGain(); src.buffer = SND[name]; src.loop = true; g.gain.value = 0; src.connect(g).connect(mix.amb); src.start(); return { src, g }; };
  amb.town = loop('amb_town'); amb.crowd = loop('amb_crowd'); amb.birds = loop('amb_birds');
  for (let i = 0; i < 3; i++) amb.cars.push(loop('car_pass'));
  amb.ready = true;
}
function updateAmbient(dt) {
  if (!amb.ready) return;
  const on = game.mode === 'play', k = Math.min(1, dt * 3), to = (n, v) => { n.g.gain.value += (v - n.g.gain.value) * k; };
  to(amb.town, on ? (game.free ? 0.12 : 0.3) : 0);
  let n = 0;
  for (const p of peds) if (!p.dead && !(p.panic > 0) && Math.hypot(p.x - player.x, p.z - player.z) < 26) n++;
  to(amb.crowd, on ? Math.min(0.42, n * 0.07) : 0);
  to(amb.birds, on && game.free ? 0.4 : 0);
  const near = [];                       // the three nearest cars under way, other than his own
  for (const c of cars) { if (c === player.car || c.wreck) continue; const sp = Math.hypot(c.vx, c.vz); if (sp > 2) near.push([Math.hypot(c.x - player.x, c.z - player.z), sp]); }
  near.sort((a, b) => a[0] - b[0]);
  amb.cars.forEach((v, i) => { const e = near[i]; to(v, on && e ? 0.6 * Math.max(0, 1 - e[0] / 55) ** 1.5 * Math.min(1, e[1] / 9) : 0); if (e) v.src.playbackRate.value = 0.8 + e[1] / 28 + i * 0.06; });
}
function initAudio() {
  if (ac) return;
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    mix.master = ac.createGain(); mix.master.connect(ac.destination);
    for (const k of ['sfx', 'voice', 'music']) { mix[k] = ac.createGain(); mix[k].connect(mix.master); }
    mix.ped = ac.createGain(); mix.ped.connect(mix.voice); mix.amb = ac.createGain(); mix.amb.connect(mix.sfx);      // passers-by and the town's hum: both drop back while the car radio plays
    applySet(); loadVox();
    const bus = () => { const g = ac.createGain(); g.gain.value = 0; g.connect(mix.sfx); return g; };
    engGain = bus(); sirenGain = bus(); heliGain = bus(); skidGain = bus();
    Promise.all(SOUND_FILES.filter((n) => VOICES || !n.startsWith('voice/')).map((n) => fetch('./assets/audio/' + n + '.mp3?v=' + BUILD).then((r) => r.arrayBuffer()).then((b) => ac.decodeAudioData(b)).then((buf) => { SND[n] = buf; }))).then(() => {
      for (const [n, g] of [['engine', engGain], ['siren', sirenGain], ['heli', heliGain], ['skid', skidGain]]) {      // the three sounds that run continuously
        const src = ac.createBufferSource();
        src.buffer = SND[n]; src.loop = true;
        if (n === 'engine') {             // two engines on one fader: the ordinary one, and a V12 for the sports car
          engSrc = src; engA = ac.createGain(); src.connect(engA).connect(g);
          eng12Src = ac.createBufferSource(); eng12Src.buffer = SND.engine_v12; eng12Src.loop = true;
          eng12 = ac.createGain(); eng12.gain.value = 0; eng12Src.connect(eng12).connect(g); eng12Src.start();
        } else src.connect(g);
        if (n === 'skid') skidSrc = src;
        src.start();
      }
      initAmbient();
    });
    // the radio only plays inside a car, through a narrow band so it sounds like a dashboard speaker
    radio = new Audio();
    radio.preload = 'none';
    radio.addEventListener('ended', () => { if (RADIO.length > 1) { let n; do { n = Math.floor(Math.random() * RADIO.length); } while (n === radioIx); radioIx = n; }      // shuffled: any track but the one that just played
      radio.src = './assets/audio/' + RADIO[radioIx] + '.mp3'; radio.play().catch(() => {}); showRadio(); });
    const hp = ac.createBiquadFilter(), lp = ac.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 170; lp.type = 'lowpass'; lp.frequency.value = 4600;
    radioGain = bus(); radioGain.disconnect(); radioGain.connect(mix.music);
    ac.createMediaElementSource(radio).connect(hp).connect(lp).connect(radioGain);
  } catch (e) { ac = null; }
}
function play(name, vol = 1, rate = 1) {
  if (!ac || !SND[name] || vol <= 0.01) return;
  const src = ac.createBufferSource(), g = ac.createGain();
  src.buffer = SND[name]; src.playbackRate.value = rate; g.gain.value = vol;
  src.connect(g).connect(mix.sfx);
  src.start();
}
const farVol = (x, z, reach) => clamp(1 - Math.hypot(x - player.x, z - player.z) / reach, 0, 1);
function note() {}          // the old synthesised blips are gone
const sfx = {
  chime: () => play('thump', 0.35, 1.7),
  doorOpen: () => play('door_open', 0.8),
  doorShut: () => play('door_close', 0.9),
  yelp: () => {},
  thud: () => play('thump', 0.9, 1),
  body: () => play('bodyhit', 1, rand(0.92, 1.08)),
  bump: () => play('crash', 0.8, rand(0.92, 1.08)),
  toss: () => {},
  no: () => {},
};
// what the people inside say when something lands on their roof: [file, text, voice] — f woman, m man, k child
const VOICE_RATE = { f: 1, m: 1, k: 1 };
// a child who hears the present land: twelve lines in three voices, never the same line twice running
const THANKS = ['サンタさん、ありがとう！', 'やったー！プレゼントだ！', 'わあ、サンタさん来てくれた！', 'サンタさん、だいすき！', 'ママ！サンタさん来たよ！', 'ほんとにいたんだ！', 'これ、欲しかったやつだ！',
  'すごい！煙突から落ちてきた！', '開けていい？ねえ、開けていい？', 'メリークリスマス、サンタさん！', '来年も来てね！', 'わーい！おっきい箱！', '欲しかったSwitch2だ！', 'やった〜！サンタさんがグラセフ届けてくれた！', 'えー、現金がよかった', 'え〜現金がよかった'];
const PARENTS = [['p1', 'よかったね。さあ、もう寝なさい', 'f'], ['p3', 'あらあら、今年も来たのね', 'f'], ['p5', 'え、Amazonじゃなくて？', 'f'], ['p6', 'うち、頼んでないけど…置き配？', 'm'], ['p7', 'あなた、買ったの？', 'f'], ['p8', 'レシート入ってない？返品できるかしら', 'f']];
// what passers-by say when Santa walks up to them
const PED_F = ['え、サンタ？', 'なんで覆面してるの？', 'メリークリスマス！', 'ねえ、あれ本物？', '写真、撮っていいですか？', 'トナカイはどうしたの？', 'うちにも来てくれる？', 'なんか、怖いんだけど', 'その袋、何が入ってるの？', '寒くないの、その格好', 'ちょっと、近いんだけど', 'やだ、サンタが走ってる'];
const PED_M = ['お、サンタだ', 'おい、なんだその覆面', 'メリークリスマス、兄弟', 'コスプレ、気合い入ってんな', 'プレゼントくれよ', 'ソリはどうした？', '今年はいい子にしてたぞ', '関わらない方がよさそうだな', 'その袋、怪しくないか？', '仕事中か。お疲れさん', 'おい、ぶつかるなよ', 'サンタも大変だな', '写真、1枚いいっすか？'];
const bags = {};
const CHATTY = 1.2;                   // how talkative everybody is: 1 was the earlier amount, 0.7 is 30% less
const runRoll = { indoor: false, kid: false, fast: false };      // decided at the start of each game: whether these once-a-night moments happen at all
const usedLines = new Set();        // every line already heard in this run: nothing is said twice
const once = (id) => (usedLines.has(id) ? false : (usedLines.add(id), true));
const DEAD = { pf: [17], pm: [8, 9, 10, 11, 15, 18, 21], mf: [3, 6], mm: [3], v: [10, 13, 14, 15, 16] };      // lines taken out of the game
// the lines marked as the best ones on the listening page: still once a night each, but they come up ahead of the rest about three times as readily
const FAV = new Set(["s_copnear1", "s_kill11", "s_steal3", "s_hitCop5", "s_shot1", "s_start1", "s_start2", "s_start4", "s_done4", "s_done5", "s_done7", "s_done9", "s_done10", "s_done11", "s_done12", "s_done13", "s_half2", "s_almost1", "s_roof1", "s_list2", "s_high1", "s_steal6", "s_steal7", "s_steal8", "s_hitCar1", "s_hitCar2", "s_hitCar3", "s_hitCar6", "s_hitCar7", "s_hitCop1", "s_hitCop2", "s_hitCop3", "s_hitCop4", "s_cops1", "s_cops3", "s_cops5", "s_cops6", "s_list3", "s_shot4", "s_gun3", "s_gun4", "s_rpg1", "s_rpg2", "s_rpg4", "s_kill1", "s_kill3", "s_kill5", "s_kill6", "s_kill7", "s_kill8", "s_kill9", "s_kill10", "s_boom1", "s_boom3", "s_boom4", "s_pump1", "s_ran1", "s_ran2", "s_ran3", "s_list1", "s_hunt2", "s_hunt3", "s_hunt4", "s_hunt5", "s_hunt6", "s_found1", "s_found2", "s_found3", "s_found4", "s_found5", "s_flee1", "s_flee2", "s_flee3", "s_rev1", "s_rev2", "s_turbo1", "s_turbo2", "s_revin1", "s_revin2", "s_revin3", "s_turbo3", "s_revcop1", "s_revcop2", "s_revout1", "s_revboom1", "s_vest1", "s_revsee1", "n_s9", "n_s19", "n_s3", "n_s24", "n_k1", "n_k3", "n_k5", "n_s14", "n_s15", "n_s12", "n_s13", "n_s4", "n_s5", "n_s6", "n_s16", "n_s17", "n_s18", "n_q1", "n_q2", "n_q5", "n_q6", "n_r2", "n_r3", "s_dopa", "s_gaki", "s_morning4", "t14k", "t16k", "intro_cry", "p1", "p3", "p6", "p7", "p8", "in4", "a3", "a4", "a5", "v21a", "pm22", "e3m", "e4m", "e5m", "o1", "o2", "o4", "mf1", "mf2", "mf4", "mf5", "mf7", "mf8", "mf9", "mf10", "mf11", "mf12", "mm1", "mm2", "mm4", "mm5", "mm6", "mm7", "mm8", "mm9", "mm10", "mm11", "mm12", "v4a", "v5a", "v20a", "m1", "m2", "m6", "m7", "m8", "m9", "n_p1", "n_p2", "n_p4", "n_p6", "n_p7", "n_p8", "n_p9", "mo1", "mo3", "mo4", "mo5", "mo7", "mp2", "mp3", "mp4", "mp5", "kfc1a", "kfc2k"]);
const favKey = (name) => Math.random() ** (FAV.has(name) ? 1 / 3 : 1);      // weighted shuffle: sort ascending by this, take from the end
const favShuffle = (arr, nameOf) => arr.map((v) => [favKey(nameOf(v)), v]).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
function drawName(key, i) {
  try {
    if (key.startsWith('s2_')) return SANTA2[key.slice(3)][i - 1][0];
    if (key === 'santa_r') return 'n_r' + i;
    if (key.startsWith('santa_')) { const n = SANTA[key.slice(6)][i - 1][0]; return typeof n === 'string' ? 'n_' + n : 'n_s' + n; }
    if (key === 'thanks') return 't' + i + 'k';
    if (key === 'parents') return PARENTS[i - 1][0];
    if (key === 'indoor') return INDOOR[i - 1][0];
    if (key === 'morning') return MORNING[i - 1][0];
  } catch (e) {}
  return key + i;
}
function draw1(key, n) {            // numbers 1..n in shuffled order, each once per run; 0 when they are all used
  const b = (bags[key] ??= favShuffle(Array.from({ length: n }, (_, i) => i + 1).filter((i) => !(DEAD[key] || []).includes(i)), (i) => drawName(key, i)));
  return b.length ? b.pop() : 0;
}
function newRunVoices() { usedLines.clear(); for (const k in bags) delete bags[k]; megaBag = null; convoBag = null; chickenNext = 8; copNearNext = 0; megaNext = 0; convoNext = 0; mutterNext = 0; mornNext = 0; indoorNext = 12; adNext = 0; heaveNext = 0; fastT = 0;
  runRoll.indoor = Math.random() < 0.3; runRoll.kid = Math.random() < 0.3; runRoll.fast = Math.random() < 0.4; }
function thanks() {
  if (game.mode !== 'play') return;
  const n = draw1('thanks', THANKS.length), v = pick(['k', 'j', 'b']);
  if (!n || voiceBusy()) return;
  const len = speak(['t' + n + v, THANKS[n - 1], 'k'], true, 1.15, v === 'k' ? rand(1, 1.08) : rand(1.08, 1.17)), roll = Math.random();
  if (n === 14 || n === 16) {         // the two ungrateful ones get the same answer every time                         // the twelve-year-old with GTA6: he always has the same thing to say about that
    santaQuiet = game.clock + len + 8; if (ac) voiceUntil = Math.max(voiceUntil, ac.currentTime + len + 1.5);
    setTimeout(() => { if (game.mode !== 'play' || lineOn()) return; const l2 = vox(n === 14 ? 's_dopa' : 's_gaki', 1.4, SANTA_RATE, false, santaCh); if (l2) { voiceUntil = ac.currentTime + l2 + 0.3; toast(n === 14 ? '「これだからドパガキは」' : '「最近のガキは…」', 'say'); } }, len * 1000 + 400);
    return;
  }
  if (roll < 0.3 * CHATTY && wantedLevel() < 2) { const q = draw1('parents', PARENTS.length); if (q) setTimeout(() => { if (game.mode === 'play' && !game.home) speak(PARENTS[q - 1], true, 1); }, len * 1000 + 500); }
  else if (roll < 0.3 * CHATTY + 0.25) { const q = draw1('santa_r', SANTA_R.length); if (q) santaReply('n_r' + q, SANTA_R[q - 1], len * 1000 + 350); }      // Santa plays it cool
}
const TALK = {
  first: [['a1', 'え、今の何の音？', 'f'], ['a2', 'ねえ、今の聞こえた？', 'f'], ['a3', '何か落ちてきた？', 'k'], ['a4', '屋根で何か音がしたぞ', 'm'], ['a5', 'ドスンって言ったよね？', 'f'], ['a6', '何が起きたの？', 'k']],
  more: [['b1', '雪が落ちただけじゃない？', 'm'], ['b2', 'いや、歩いてる音がする', 'f'], ['b4', 'まさか泥棒じゃないよね', 'f'], ['b5', 'サンタさんかな！', 'k'],
    ['b7', '煙突のほうから聞こえる', 'm'], ['b8', 'テレビ消して。静かに', 'f'], ['b9', '気味が悪いな', 'm'],
    ['b12', '天井がミシミシ言ってる', 'm'], ['b13', '去年、屋根を直したばかりなのに', 'm'], ['b14', '警察、呼んだほうがいい？', 'f'], ['b15', '大げさだよ。まだ何も', 'm'],
    ['b16', 'ほら、また動いた', 'f'], ['b17', '絶対に誰かいるって', 'f'], ['b18', '窓の鍵、全部閉めた？', 'm'], ['b19', 'ケーキ食べてる場合じゃないって', 'f'],
    ['b21', 'こんな夜中に屋根に登る人がいる？', 'f'], ['b22', '電気、消したほうがいいかな', 'k']],
  go: [['c1', 'ちょっと見てくる', 'm'], ['c2', '懐中電灯、どこだっけ', 'm']],
  stay: [['c3', '危ないからやめなよ', 'f']],
  found: [['d1', 'おい！屋根に誰かいるぞ！', 'm'], ['d2', '警察！警察呼んで！', 'm']],
  nothing: [['d3', '誰もいないな。気のせいか', 'm']],
};
// a line spoken by someone in or near a house; muffled when it comes through the walls. Returns its length in seconds.
// one voice at a time: whoever starts speaking holds the floor until the recording ends (Santa's grunts are the exception)
let voiceUntil = 0;
const voiceBusy = () => !!ac && ac.currentTime < Math.max(voiceUntil, lineCh.until);
const voiceTake = (buf, rate) => { voiceUntil = ac.currentTime + buf.duration / rate + 0.3; };
function speak(line, muffled, vol = 1, rate0 = 0) {
  if (voiceBusy()) return 0.9;                          // somebody is still talking: stay quiet and try the next line shortly
  const [file, text, who] = line, buf = SND['voice/' + file];
  usedLines.add(file);
  toast('「' + text + '」', 'say');
  if (!VOICES || !ac || !buf) return 1.2 + text.length * 0.09;      // silent: allow reading time instead
  const src = ac.createBufferSource(), g = ac.createGain(), rate = rate0 || VOICE_RATE[who];
  src.buffer = buf; src.playbackRate.value = rate; g.gain.value = vol * (muffled ? 1.6 : 1.1);
  voiceTake(buf, rate);
  if (muffled) { const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100; src.connect(lp).connect(g); } else src.connect(g);
  g.connect(mix.ped);
  src.start();
  lineTake(src, buf.duration / rate);
  return buf.duration / rate;
}
let lastCry = 0;
// a frightened passer-by cries out, in that person's own voice; quieter the further away
function cry(q) {                    // screams overlap each other and whatever is being said: a street in panic is not polite
  if (!VOICES || game.clock - lastCry < 0.22 || !ac || lineOn()) return;
  const fem = !!q.fig.userData.female, v = q.voice || (q.voice = { kind: fem ? 'sf' : 'sm', tag: pick(fem ? ['a', 't', 'g'] : ['x', 'y', 'z']), rate: rand(0.95, 1.05) });
  const vol = farVol(q.x, q.z, 60);
  if (vol < 0.08) return;
  const ch = chOf(q);
  if (talking(q) && ch.scream) return;      // still screaming: one throat
  lastCry = game.clock; q.nextCry = game.clock + rand(1.6, 3.2);
  let n;
  do { n = Math.floor(Math.random() * 8); } while (n === q.lastCry);      // 0-2 the earlier screams (only the wordless and "run!" ones), 3-7 the later set
  q.lastCry = n;
  const words = (fem ? CRY_F : CRY_M)[n];              // the screams with words in them get a subtitle; the wordless ones do not
  if (n > 2) { if (vox((fem ? 'cf' : 'cm') + (n - 2) + v.tag, 1.6 * vol, v.rate, false, ch, true)) { ch.scream = true; if (words && !voiceBusy() && !santaTalking()) toast('「' + words + '」', 'say'); } return; }
  const buf = SND['voice/' + v.kind + (fem ? [1, 2, 3] : [1, 2, 4])[n] + v.tag];
  if (!buf) return;
  if (words && !voiceBusy() && !santaTalking()) toast('「' + words + '」', 'say');
  const src = ac.createBufferSource(), g = ac.createGain();
  src.buffer = buf; src.playbackRate.value = v.rate; g.gain.value = 1.7 * vol;
  src.connect(g).connect(mix.ped); src.start();
  take(ch, src, buf.duration / v.rate); ch.scream = true; screamTake(src);
}
function hitCry(o) {                 // the moment somebody is struck: a short cry, no words
  const fem = !!(o.fig && o.fig.userData.female), tag = (o.voice && o.voice.tag) || pick(fem ? ['a', 't', 'g'] : ['x', 'y', 'z']);
  if (lineOn()) return;
  hush(chOf(o));
  vox((fem ? 'hf' + pick([1, 3]) : 'hm' + (1 + Math.floor(Math.random() * 3))) + tag, 1.7 * farVol(o.x, o.z, 50), rand(0.95, 1.06), false, o.ch, true);
}
// Santa himself: grunts when hit (no subtitle) and, now and then, a remark about how the night is going
const CRY_F = ['', '逃げて！', '助けて！', '', '', '逃げてーっ！', 'やめてーっ！', '誰か助けてーっ！'], CRY_M = ['', '逃げろ！', 'やばい！', '', '', '逃げろーーっ！', 'やめろーっ！', '助けてくれーっ！'];
const SANTA_RATE = 0.94;            // played a touch slow, for a lower voice
const SANTA = {
  crashPole: [['k1', '誰だ、ここに柱立てたの'], ['k3', 'トナカイなら避けてた'], ['k7', 'ソリより頑丈で助かった']],
  crashWall: [['k5', '今のは壁が悪い'], ['k6', 'この家、去年はなかったぞ'], ['k3', 'トナカイなら避けてた'], ['k7', 'ソリより頑丈で助かった']],
  late: [[21, 'やべえ、時間がねぇ'], [1, 'クソっ、間に合わねー'], [2, '時間がねえ…'], [3, '夜が明けちまう'], [22, 'あと10秒…くそっ'], [23, '急げ、急げ…！'], [24, '待て、太陽。まだだ']],
  shot: [[4, 'こんなに頑張ってるっていうのに、どいつもこいつも'], [5, 'プレゼント配ってるだけだろうが！'], [6, 'サンタを撃つな、バチ当たりが']],
  steal: [],
  done: [[9, '一丁あがり'], [11, '次だ、次'], [19, '来年は絶対、宅配便に頼む'], [20, '腰にくるな、この仕事']],
  cops: [[12, 'また警察かよ'], [13, '年に1度の仕事だぞ。邪魔すんな']],
  ranOver: [[14, '…見なかったことにしよう'], [15, '道路の真ん中、歩くなよ']],
  gun: [[16, 'いいプレゼントだ']],
  bleeding: [[17, 'くそ、血が止まらねえ']],
  fire: [[18, 'やべえ、燃えてる']],
};
const SANTA2 = {"rpg": [["s_rpg1", "今夜は打ち上げ花火だぜ。"], ["s_rpg2", "派手にいくか。"], ["s_rpg4", "特大のクリスマスクラッカーだ。"]], "gun": [["s_gun3", "これは悪い子用だ。"], ["s_gun4", "これは配らねえ。俺のだ。"], ["s_gun5", "弾丸も入ってる。気が利くな。"]], "hitCop": [["s_hitCop1", "邪魔だ、邪魔だ、邪魔だ！"], ["s_hitCop2", "どけ、配達中だ！"], ["s_hitCop3", "道をあけろ！"], ["s_hitCop4", "妨害してるのはそっちだ！"]], "hitCar": [["s_hitCar1", "悪いな、急いでる。"], ["s_hitCar2", "前見て走れ！"], ["s_hitCar3", "ウインカーぐらい出せ。"], ["s_hitCar4", "ソリなら飛び越えてた。"], ["s_hitCar6", "スタッドレス履いてねえのか。"], ["s_hitCar7", "これは煽り運転じゃねぇ。急いでるだけだ。"]], "steal": [["s_steal1", "暖房は効くのか、これ。"], ["s_steal5", "ガソリンは入ってるな。よし。"], ["s_steal6", "シートが冷てえ。"], ["s_steal7", "ノーマルタイヤかよ。雪だぞ。"], ["s_steal8", "クリスマスソングは切れ。聞き飽きた。"]], "done": [["s_done1", "あと何軒だ。"], ["s_done3", "いい子にしてたな。たぶん。"], ["s_done4", "配達完了！次！"], ["s_done5", "靴下ぐらい吊っとけ。"], ["s_done7", "メリークリスマス。寝てろ。"], ["s_done9", "よし、入った。"], ["s_done10", "受け取れ。"], ["s_done11", "星5レビュー、頼んだぞ"], ["s_done12", "置き配でいいよな"], ["s_done13", "再配達はしねえぞ"], ["s_done14", "ホールインワン！！"]], "cops": [["s_cops1", "サイレンがうるせえな。"], ["s_cops3", "星が増えたか。ツリーにでも飾っとけ。"], ["s_cops4", "また増えやがった。"], ["s_cops5", "追ってくるな、トナカイじゃあるまいし。"], ["s_cops6", "お巡りさんも悪い子か？"]], "shot": [["s_shot3", "撃つな、中身が割れる！"], ["s_list3", "痛！こいつもリストに追加してやろうか？"], ["s_shot4", "サンタを撃つ子は、悪い子だ。"]], "kill": [["s_kill1", "悪い子リスト、1人減った。"], ["s_kill3", "来年のプレゼントは無しだ。"], ["s_kill5", "いい子にしてりゃよかったんだ。"], ["s_kill6", "サンタは全部見てるんだよ。"], ["s_kill7", "クリスマス休戦は無しだ。"], ["s_kill8", "メリークリスマス。永遠にな。"], ["s_kill9", "悪い子、1人減った。"], ["s_kill10", "来年はいい子に生まれてこいよ。"], ["s_kill11", "死体は袋に入れて持って帰るか…"]], "boom": [["s_boom1", "メリークリスマス！"], ["s_boom3", "冬の花火もいいもんだ。"], ["s_boom4", "片付けは警察に任せる。"]], "high": [["s_high1", "いい眺めだ。"], ["s_high2", "高えな。ソリが恋しい。"]], "cache": [["s_cache1", "誰の忘れ物だ？もらっとく。"], ["s_cache2", "屋根の上に荷物か。助かる。"]], "medkit": [["s_medkit1", "生き返るぜ。"], ["s_medkit2", "絆創膏で十分だ。"], ["s_medkit3", "まだやれる。"]], "roof": [["s_roof1", "えっと、ここの家は何だっけな？"], ["s_list2", "この子はリストに載ってるかな？"]], "w_smg": [["s_wsmg1", "ウージーか。毎分600発。プレゼントより速く配れるぜ"]], "pump": [["s_pump1", "派手なイルミネーションだ"]], "fast": [["s_fast1", "トナカイより速ぇぜ"]], "sleighFast": [["s_sfast1", "やっぱりトナカイが一番速いぜ！"]], "ad": [["s_ad1", "システムアイ？なんか聞いたことある名前の会社だな"]], "start": [["s_start1", "20軒だ。夜明けまでに片付ける。"], ["s_start2", "さあ、仕事だ。"], ["s_start4", "こんな時間にUber走ってねぇしなぁ"]], "half": [["s_half1", "半分だ。悪くねえ。"], ["s_half2", "あと10軒。"]], "almost": [["s_almost1", "あと少しだ。"], ["s_almost2", "もうひと息だ。"]], "morning": [["s_morning1", "朝か。終わったな。"], ["s_morning2", "コーヒーが飲みてえ。"], ["s_morning3", "帰りはどうするかな。"], ["s_morning5", "静かな朝だ。"], ["s_morning6", "来年はもっと早く出る。"]], "copBoom": [["s_hitCop5", "パトカーってのは脆いな。"]], "jack": [["s_steal3", "クリスマスだ、譲り合え。"]], "killNear": [["s_shot1", "赤い服でよかった。血が目立たねえ。"]], "ranOver": [["s_ran1", "歩きスマホしてんじゃねぇよ。"], ["s_ran2", "車は急に止まれねえんだよ。"], ["s_ran3", "轢いたのは車だ。俺じゃねえ。"]], "hunt": [["s_list1", "悪い子はどこかな？"], ["s_hunt2", "隠れても無駄だぞ。サンタには分かる。"], ["s_hunt3", "出ておいで。プレゼントがあるぞ。"], ["s_hunt4", "いい子は寝てる時間だ。起きてるのは誰だ？"], ["s_hunt5", "悪い子の匂いがするな。"], ["s_hunt6", "悪い子にはお仕置きしないとな。"]], "found": [["s_found1", "悪い子みぃっけ！"], ["s_found2", "みーつけた。"], ["s_found3", "おっと、リストで見た顔だな。"], ["s_found4", "お前、去年も載ってたな。"], ["s_found5", "目が合ったな。悪い子だ。"]], "flee": [["s_flee1", "逃げる子は悪い子だ。"], ["s_flee2", "逃げるな。プレゼントだぞ。"], ["s_flee3", "走っても無駄だ。住所は知ってる。"]], "rev": [["s_rev1", "せっかくのレヴエルトなのに傷つけちまったぜ。"], ["s_rev2", "修理代は北極に請求してくれ。"], ["s_rev3", "修理代で船が買えそうだ。"]], "turbo": [["s_turbo1", "やっべぇ、加速がとまんねぇ！"], ["s_turbo2", "止まれねえ、止まれねえ！"]], "revIn": [["s_revin1", "V12か。トナカイ1000頭分だな。"], ["s_revin2", "今年の自分へのプレゼントだ。"], ["s_revin3", "こいつが俺の新しいルドルフだ。"]], "turboRun": [["s_turbo3", "これなら間に合う。全部間に合う。"]], "revCop": [["s_revcop1", "パトカーじゃ追いつけねえよ。"], ["s_revcop2", "悪いな、こっちはV12だ。"]], "revOut": [["s_revout1", "いい車だった。返す気はねえが。"]], "revBoom": [["s_revboom1", "俺のランボが…"]], "vest": [["s_vest1", "くそっ、防弾チョッキのベルトが閉まらねぇ。"]], "revSee": [["s_revsee1", "ウッヒョー、レヴエルトみっけ！"]], "copNear": [["s_copnear1", "チッ…サツが来た。"]], "fix": [["s_fix1", "まるで新車だぜ。"], ["s_fix2", "ピッカピカだ。"], ["s_fix3", "修理代払わなくて済みそうだ。"]], "bye": [["s_bye1", "あばよ、サツども！"]], "sleighIn": [["s_sleigh1", "俺のソリはな、V12を積んでんだ。"]], "uber": [["s_uber1", "Uberが来たようだ。"]]};
let santaQuiet = 0, gruntQuiet = 0;
// one of the later lines for the moment: each is heard once a night; `force` says it whatever else is going on
function santaLine(kind, chance = 1, force = false) {
  if (game.mode !== 'play' || !ac) return false;
  if (force && (voiceBusy() || santaTalking())) {      // it will be said, but not over anybody: wait for the floor
    if (typeof force !== 'number') force = 20;
    if (force > 1) setTimeout(() => santaLine(kind, chance, force - 1), 400);
    return false;
  }
  if (!force && (game.clock < santaQuiet || game.home || voiceBusy() || santaTalking() || Math.random() > chance * 1.5)) return false;
  const pool = SANTA2[kind], ix = draw1('s2_' + kind, pool.length);
  if (!ix) return false;
  const [f, text] = pool[ix - 1], len = vox(f, 1.4, SANTA_RATE, false, santaCh);
  if (!len) return false;
  santaQuiet = game.clock + rand(9, 15); gruntQuiet = game.clock + 2;
  voiceUntil = ac.currentTime + len + 0.3;
  toast('「' + text.replace(/。$/, '') + '」', 'say');
  return true;
}
let heaveNext = 0, heaveIx = 0;
function heave() {                   // climbing: once in a while a word of effort — no subtitle, never over his own words
  if (game.clock < heaveNext || game.clock < gruntQuiet || lineOn() || Math.random() > 0.15) return;
  heaveIx ^= 1;
  if (!once('heave' + heaveIx)) return;                       // the two take turns: よっこらしょ、っと / せーの
  if (vox('s_up1', 1.25, SANTA_RATE, false, santaCh)) { heaveNext = game.clock + 45; gruntQuiet = game.clock + 0.9; }
}
function santaSound(file, vol) {      // cuts off whatever he was saying: callers that should wait check santaTalking() first
  const buf = SND['voice/' + file];
  if (!VOICES || !ac || !buf || santaTalking()) return 0;
  const src = ac.createBufferSource(), g = ac.createGain();
  src.buffer = buf; src.playbackRate.value = SANTA_RATE; g.gain.value = vol;
  src.connect(g).connect(mix.voice); src.start();
  take(santaCh, src, buf.duration / SANTA_RATE); lineTake(src, buf.duration / SANTA_RATE);
  return buf.duration / SANTA_RATE;
}
function grunt(n) {                 // 1-6 pain, 7-8 effort, 9 dying
  if (game.clock < gruntQuiet || (lineOn() && n !== 9)) return;      // he does not grunt through his own sentence
  gruntQuiet = game.clock + 0.9;
  santaSound('n_g' + n, 1.3);
}
// chance is how often the moment produces a line at all; after one, he keeps quiet for a good while
function santaSays(kind, chance) {
  if (SANTA2[kind] && Math.random() < 0.65 && santaLine(kind, chance * CHATTY)) return;
  if (game.mode !== 'play' || game.clock < santaQuiet || game.home || voiceBusy() || santaTalking() || Math.random() > chance * CHATTY * 1.5) return;
  const pool = SANTA[kind], ix = draw1('santa_' + kind, pool.length);
  if (!ix) return;                        // he has already said everything he has to say about this
  const [n, text] = pool[ix - 1];
  if (!once('santa:' + n)) return;        // the same line can sit in two lists (pole and wall): still only once a night
  santaQuiet = game.clock + rand(11, 17);
  gruntQuiet = game.clock + 2.5;
  const len = santaSound(typeof n === 'string' ? 'n_' + n : 'n_s' + n, 1.35);
  if (len) voiceUntil = ac.currentTime + len + 0.3;
  toast('「' + text + '」', 'say');
}
function santaMust(n, text) {         // said whatever else is going on
  santaQuiet = game.clock + rand(8, 12); gruntQuiet = game.clock + 2.5;
  const len = santaSound('n_s' + n, 1.5);
  if (len) voiceUntil = ac.currentTime + len + 0.3;
  toast('「' + text + '」', 'say');
}
const SANTA_R = ['', '礼はいらねえ', 'いい子にしてろよ', '仕事だ', ''];      // to a child's thanks; the snorts need no subtitle
const SANTA_C = ['本物だよ', 'トナカイは休暇中だ', 'いい子にしてたらな', '…メリークリスマス', '急いでんだ、どけ', '防寒だ', '見るな', ''];      // to passers-by
const REPLY_F = [1, 6, 4, 1, 5, 2, 3, 7, 7, 6, 5, 8], REPLY_M = [8, 6, 4, 6, 3, 2, 3, 7, 7, 8, 5, 8];      // which answer fits each remark
function santaReply(file, text, delayMs) {      // he answers once the other voice has finished
  santaQuiet = Math.max(santaQuiet, game.clock + delayMs / 1000 + 18);
  if (ac) voiceUntil = Math.max(voiceUntil, ac.currentTime + delayMs / 1000 + 1.2);
  const say = (tries) => {
    if (game.mode !== 'play') return;
    if ((lineOn() || santaTalking()) && tries > 0) { if (ac) voiceUntil = Math.max(voiceUntil, ac.currentTime + 1); setTimeout(() => say(tries - 1), 300); return; }      // somebody still has the floor: wait, do not drop the answer
    const len = santaSound(file, 1.4);
    if (len) voiceUntil = Math.max(voiceUntil, ac.currentTime + len + 0.3);
    if (text && (len || !VOICES)) toast('「' + text + '」', 'say');
  };
  setTimeout(() => say(25), delayMs);
}
// the police, through a loudhailer: [file, text, Santa's answer, needs]
const MEGA = [['n1', 'そこ、止まりなさい！', 0, 'foot'], ['n2', 'そこの赤い服の男、止まりなさい！', 0, 'foot'], ['n3', '前の車、左に寄せて止まりなさい！', 0, 'car'],
  ['n4', '運転手さん、エンジンを切って降りてきなさい！', 0, 'car'], ['n5', '武器を捨てなさい！', 0, 'gun'], ['n6', 'これ以上逃げても無駄だ。止まりなさい！', 0],
  ['n7', '袋を置いて、両手を見えるところに出しなさい！', 0, 'foot'], ['n8', '付近の住民の方は、家から出ないでください', 0, 'hot'], ['n9', '不審者は赤い服、白いひげ、大きな袋を所持。現在も逃走中', 0],
  ['n10', '止まれ！止まらないと撃つぞ！', 0, 'hot'],
  // the banter: [file, text, which of Santa's answers, when, true]. These are heard from one star; the plain orders above start at two
  [1, 'そこのサンタ！免許証と、トナカイの登録証を見せなさい！', 1, '', true], [2, 'その車、ソリじゃないだろ！降りなさい！', 2, 'car', true],
  [6, '残業させるな！こっちもクリスマスなんだ！', 6, '', true],
  [7, 'お前のせいで、うちの子がサンタを信じなくなったぞ！', 7, '', true], [8, 'プレゼントを地面に置け！', 4, '', true], [9, 'なんで止まろうとしないんだ！', 9, '', true]];
const SANTA_P = ['トナカイに登録証なんかあるか！', '今夜はこれがソリだ！', '包囲？ 煙突から出るさ', 'これは子供のだ、触るな！', '1000年これでやってんだよ！', 'お互い様だ。帰って寝ろ！', 'それは自分のせいだろ！', '半分はぬいぐるみだ！', 'みんなに夢を届けてるんだよ！'];      // to the police
let megaBag = null, megaNext = 0, megaCurve = null;
function megaphone() {
  if (game.mode !== 'play' || game.clock < megaNext || voiceBusy() || game.home || wantedLevel() < 1 || !game.visible) return;
  let from = null, bd = 75;
  for (const c of police) if (c.police && !c.wreck && !c.tank) { const d = Math.hypot(c.x - player.x, c.z - player.z); if (d < bd) { bd = d; from = c; } }
  if (!from) return;
  megaBag ??= favShuffle(MEGA, (m) => 'm' + m[0]).reverse();
  const lv = wantedLevel();
  const ix = megaBag.findIndex((m) => !m[4] && lv < 2 ? false : m[3] === 'car' ? !!player.car : m[3] === 'foot' ? !player.car : m[3] === 'gun' ? !!player.weapon && !player.car : m[3] === 'hot' ? wantedLevel() >= 3 : true);
  megaNext = game.clock + rand(32, 55);
  if (ix < 0) return;
  const [f, text, ans] = megaBag.splice(ix, 1)[0], buf = SND['voice/m' + f];
  toast('《' + text + '》', 'say');
  let len = 1.5 + text.length * 0.08;
  if (VOICES && ac && buf) {             // squeezed into the band of a horn speaker and driven until it rasps
    const src = ac.createBufferSource(), hp = ac.createBiquadFilter(), pk = ac.createBiquadFilter(), ws = ac.createWaveShaper(), lp = ac.createBiquadFilter(), g = ac.createGain();
    hp.type = 'highpass'; hp.frequency.value = 650; pk.type = 'peaking'; pk.frequency.value = 1900; pk.Q.value = 1.1; pk.gain.value = 10; lp.type = 'lowpass'; lp.frequency.value = 3100;
    if (!megaCurve) { megaCurve = new Float32Array(512); for (let i = 0; i < 512; i++) megaCurve[i] = Math.tanh((i / 255.5 - 1) * 4.5); }
    ws.curve = megaCurve;
    src.buffer = buf; g.gain.value = 0.8 * Math.max(0.4, farVol(from.x, from.z, 90));
    src.connect(hp).connect(pk).connect(ws).connect(lp).connect(g).connect(mix.voice); src.start();
    voiceTake(buf, 1); lineTake(src, buf.duration); len = buf.duration;
  }
  if (ans) santaReply('n_p' + ans, SANTA_P[ans - 1], len * 1000 + 300);
}
// two passers-by near Santa exchange a couple of lines: [who speaks first, their voice, text, who answers, voice, text]
const CONVO = [[1, 'f', 'a', '今年もサンタ、来るかな', 'm', 'x', 'さあな。うち、煙突ないし'], [2, 'm', 'y', '雪、積もりそうだな', 'f', 't', 'あとで雪かき、お願いね'], [3, 'f', 't', 'ケーキ、買い忘れた！', 'm', 'x', 'この時間じゃ、もう無理だろ'],
  [4, 'm', 'x', 'さっき、パトカー多くなかったか？', 'f', 'a', '物騒ね、クリスマスなのに'], [5, 'f', 'a', 'プレゼント、もう隠した？', 'm', 'y', '車のトランクに入れてある']];
const CONVO2 = [[7, "f", "a", "ツリーの飾り、今年も派手ね", "m", "y", "電気代が心配になるな"], [8, "m", "x", "ガソリン、また値上がりしたぞ", "f", "t", "歩けばいいじゃない"], [10, "m", "y", "雪だるま、誰が作ったんだ？", "f", "a", "学校の子たちじゃない？"], [11, "f", "t", "屋台のホットワイン、飲んだ？", "m", "x", "3杯目だ"], [12, "m", "z", "給水塔、また落書きされてたぞ", "f", "g", "元気な子がいるのね"], [13, "f", "a", "サンタって、煙突ない家はどうするの？", "m", "z", "窓じゃないか。知らんけど"], [14, "m", "x", "教会の鐘、鳴らないな", "f", "g", "寒くて凍ってるのよ"], [15, "f", "t", "手袋、片方なくした", "m", "y", "雪が解けたら出てくるさ"], [16, "m", "y", "駐車場、いつも満車だな", "f", "t", "みんな買い物よ、プレゼントの"], [17, "f", "g", "ドーナツ屋、行列だったわ", "m", "x", "並ぶ価値はあるぞ、あそこは"], [18, "m", "z", "寒いな。帰って寝たい", "f", "a", "まだ用事が残ってるでしょ"], [19, "f", "a", "さっき、空に何か光らなかった？", "m", "x", "飛行機だろ。たぶんな"], [20, "m", "y", "子供がまだ起きてるんだ", "f", "g", "そりゃ楽しみで眠れないわよ"], [21, "f", "a", "ちょっと待って？サンタ爆走してんだけどw", "m", "y", "じじぃなのによくあんなに走れるよな"]];
const PED_F2 = ["その白いの、マスク？", "サンタって走るんだ", "握手してください", "ソリ、あそこで壊れてたわよ", "子供が見たら泣くわよ、それ", "ヒゲ、本物？", "今年は遅かったのね", "え、こっち来る", "あれ、不法侵入するって話題のTikTokで有名なサンタじゃない？", "え？ちょっと待って？今サンタが走ってんだけど、動画撮りたいんだけど"];
const PED_M2 = ["おう、派手にやってるな", "マスクの下、見せてくれよ", "ソリ、公園に落ちてたぞ", "サンタ、腹減ってないか？", "その袋、重そうだな", "いい体してんな、じいさん", "配達、間に合うのか？", "こっち見んなよ", "何でこいつコスプレしてんの？"];
const MUTTER_F = ["もしもし？今、帰るとこ", "寒っ…", "ケーキ、予約しといてよかった", "あ、雪", "プレゼント、どこに隠そう", "靴、濡れちゃった", "はあ、やっと終わった", "コーヒー飲みたい", "あのツリー、きれい", "早く帰ろ", "電話、出ないなあ", "手が冷たい"];
const MUTTER_M = ["もしもし？ああ、今向かってる", "さっむ…", "チキン、買い忘れた", "おっと、道が滑るな", "財布、どこやったかな", "腹減ったな", "バス、まだ来ないのか", "ああ、肩が凝る", "いい匂いがするな", "早く風呂に入りたい", "雪かき、面倒だな", "子供、喜ぶかな"];
const MORNING = [["mo1", "見て見て、外でサンタさんが歩いてるよ！", "k"], ["mo2", "サンタさーん！ありがとー！", "k"], ["mo3", "ママ、サンタさんまだいる！", "k"], ["mo4", "プレゼント、あったよー！", "k"], ["mo5", "サンタさん、朝ごはん食べてく？", "k"], ["mo6", "トナカイさんにもよろしくねー！", "k"], ["mo7", "あら、本当にいたのね", "f"], ["mo8", "こら、窓から乗り出さないの", "f"], ["mo9", "おい、あれ、ニュースに出てた…", "m"], ["mo10", "うちの車、どこ行った？", "m"], ["mo11", "屋根の雪、足跡だらけだぞ", "m"], ["mo12", "ありがとうね、サンタさん", "f"]];
const PED_MORNING = [["mp1", "おはよう、サンタさん", "f"], ["mp2", "昨日はお疲れさま", "f"], ["mp3", "サイン、もらえます？", "f"], ["mp4", "おはよう。派手な夜だったな", "m"], ["mp5", "あんた、有名人だぞ", "m"], ["mp6", "ゆうべはどうも。子供が喜んでた", "m"]];
CONVO.push(...CONVO2); PED_F.push(...PED_F2); PED_M.push(...PED_M2);
let convoBag = null, convoNext = 0, mutterNext = 0, mornNext = 0;
// somebody near Santa mutters to themselves or into a phone
function mutter() {
  if (game.mode !== 'play' || game.free || game.clock < mutterNext || voiceBusy() || game.home || wantedLevel() > 0) return;
  mutterNext = game.clock + 1.2;
  const q = peds.find((p) => !p.dead && !(p.panic > 0) && !p.photo && !talking(p) && game.clock > (p.said || 0) && Math.hypot(p.x - player.x, p.z - player.z) < 13);
  if (!q) return;
  const fem = !!q.fig.userData.female, list = fem ? MUTTER_F : MUTTER_M, n = draw1(fem ? 'mf' : 'mm', list.length);
  if (!n) return;
  const len = vox((fem ? 'mf' : 'mm') + n, 1.4 * Math.max(0.4, farVol(q.x, q.z, 40)), 1, false, chOf(q));
  if (!len) return;
  q.said = game.clock + 14; mutterNext = game.clock + rand(7, 12); nextChat = game.clock + 3; voiceUntil = ac.currentTime + len + 0.3;
  toast('「' + list[n - 1] + '」', 'say');
}
// flat out in a car for a few seconds: once a night, on the nights it happens at all
let fastT = 0;
function fastTalk(dt) {
  const c = player.car;
  if (!runRoll.fast || !c || c.heli || game.mode !== 'play') { fastT = 0; return; }      // not behind his own reindeer: there he says the opposite
  fastT = Math.hypot(c.vx, c.vz) > c.max * 0.86 ? fastT + dt : 0;
  if (fastT > 3.5 && santaLine('fast', 1)) runRoll.fast = false;
}
// the first time one of the big hoardings is in front of the camera, he reads it aloud: once a night
let adNext = 0;
const adV = new THREE.Vector3();
// passing the fried chicken shop: somebody on the pavement wonders about dinner. Once a night
let chickenNext = 8;
function chickenTalk() {
  if (!chickenSpot || game.mode !== 'play' || game.clock < chickenNext || usedLines.has('kfc')) return;
  chickenNext = game.clock + 1;
  if (voiceBusy() || santaTalking() || wantedLevel() >= 2 || Math.hypot(chickenSpot.x - player.x, chickenSpot.z - player.z) > 20) return;
  if (Math.random() < 0.5) {                 // a child and its mother
    const len = vox('kfc2k', 1.5, 1.04, true);
    if (!len) return;
    const l2 = VOX.idx.kfc2t ? VOX.idx.kfc2t[2] : 3.5;
    usedLines.add('kfc'); voiceUntil = ac.currentTime + len + 0.35 + l2 + 0.3;
    toast('「お母さん、チキン食べたい！」', 'say');
    setTimeout(() => { if (game.mode === 'play' && vox('kfc2t', 1.5, 1, true)) toast('「ダメ！帰ったらもう晩御飯用意してあるんだから」', 'say'); }, (len + 0.35) * 1000);
    return;
  }
  const len = vox(Math.random() < 0.5 ? 'kfc1a' : 'kfc1y', 1.5, 1, true);
  if (!len) return;
  usedLines.add('kfc'); voiceUntil = ac.currentTime + len + 0.3;
  toast('「KFCで買ってく？」', 'say');
}
// one star and the first patrol car closing in: he clicks his tongue. Once a night, and it waits for the floor
let copNearNext = 0;
function copNear() {
  if (game.mode !== 'play' || game.clock < copNearNext || usedLines.has('copNear')) return;
  copNearNext = game.clock + 0.5;
  if (wantedLevel() !== 1 || !police.some((c) => c.police && !c.wreck && Math.hypot(c.x - player.x, c.z - player.z) < 45)) return;
  usedLines.add('copNear'); santaLine('copNear', 1, true);
}
// he remarks on a hoarding only once the player has really looked at it: the whole panel on screen, near the middle, seen from in front rather than edge-on, and held there for a moment
let adHold = 0;
function adSeen() {
  if (game.mode !== 'play' || game.clock < adNext || usedLines.has('ad')) return;
  adNext = game.clock + 0.1;
  let looking = false;
  for (const p of adSpots) {
    const dx = camera.position.x - p.x, dz = camera.position.z - p.z, d = Math.hypot(dx, dz);
    if (d > 42 || d < 6) continue;
    if (Math.abs(p.alongX ? dz : dx) / d < 0.55) continue;                 // too far round to the side to read it
    adV.copy(p).project(camera);
    if (Math.abs(adV.x) > 0.42 || adV.y > 0.82 || adV.y < -0.5 || adV.z > 1) continue;      // they stand high, so they sit in the upper half of the picture
    let whole = true;
    for (const e of [-0.5, 0.5]) { adV.set(p.x + (p.alongX ? e * p.w : 0), p.y, p.z + (p.alongX ? 0 : e * p.w)).project(camera); if (Math.abs(adV.x) > 0.95 || adV.z > 1) whole = false; }
    if (whole) { looking = true; break; }
  }
  adHold = looking ? adHold + 0.1 : 0;
  if (adHold >= 0.9 && santaLine('ad', 1, true)) usedLines.add('ad');      // the one line he says every night: it waits for the floor if somebody is talking
}
// walking past a house, something overheard through the wall: each line once a night
const INDOOR = [['in2', 'M-1、今年は誰が優勝すると思う？'], ['in3', '有馬記念、どれ買う？'], ['in4', 'プレゼント、Amazonの箱のまま置いちゃダメだって']];
let indoorNext = 12;
function indoor() {
  if (!runRoll.indoor || game.mode !== 'play' || game.free || game.clock < indoorNext || voiceBusy() || game.home || wantedLevel() >= 2 || player.car || player.roof || player.climb) return;
  indoorNext = game.clock + 1.5;
  if (!houses.some((o) => o.home && Math.hypot(o.x - player.x, o.z - player.z) < 15)) return;
  const n = draw1('indoor', INDOOR.length);
  if (!n) { indoorNext = Infinity; return; }
  const [f, text] = INDOOR[n - 1], len = vox(f, 1.5, 1, true);
  if (!len) return;
  runRoll.indoor = false; voiceUntil = ac.currentTime + len + 0.3;      // one overheard line a night at most
  toast('「' + text + '」', 'say');
}
// once a night, as he comes up to a house still waiting for its present: a child inside, in tears
function waitingKid() {
  const h = game.target;
  if (game.free || game.mode !== 'play' || !h || !h.home || h.asked || usedLines.has('kidcry') || voiceBusy() || game.home) return;
  if (Math.hypot(h.x - player.x, h.z - player.z) > 24) return;
  h.asked = true;                          // one roll per house
  if (game.score < 1 || !runRoll.kid || Math.random() > 0.4) return;
  const len = vox('intro_cry', 1.3, 1.12, true);
  if (!len) return;
  usedLines.add('kidcry'); voiceUntil = ac.currentTime + len + 0.3;
  toast('「まだプレゼント届いてないよ〜」', 'say');
}
// the morning after: children at the windows have seen him, and he has a word to himself now and then
function morningCall() {
  if (!game.free || game.mode !== 'play' || game.clock < mornNext || voiceBusy() || wantedLevel() > 0) return;
  if (!player.car && !usedLines.has('deer') && DEER.some(([x, z]) => Math.hypot(blockPos(2) + x - player.x, blockPos(2) + z - player.z) < 5.5)) {      // back at the reindeer: time to go home
    const len = vox('s_morning4', 1.4, SANTA_RATE, false, santaCh);
    if (len) { usedLines.add('deer'); santaQuiet = game.clock + rand(24, 36); voiceUntil = ac.currentTime + len + 0.3; mornNext = game.clock + rand(9, 14); toast('「トナカイども、起きろ。帰るぞ」', 'say'); return; }
  }
  mornNext = game.clock + 2;
  if (Math.random() < 0.3) { if (santaLine('morning', 1)) mornNext = game.clock + rand(9, 14); return; }
  if (player.car || !houses.some((o) => o.home && Math.hypot(o.x - player.x, o.z - player.z) < 26)) return;
  const n = draw1('morning', MORNING.length);
  if (!n) return;
  const [f, text, who] = MORNING[n - 1], len = vox(f, 1.5, who === 'k' ? 1.12 : 1, true);
  if (!len) return;
  mornNext = game.clock + rand(8, 13); voiceUntil = ac.currentTime + len + 0.3;
  toast('「' + text + '」', 'say');
}
function pedLine(q, file, text, tag) {
  q.voice = { kind: q.fig.userData.female ? 'sf' : 'sm', tag, rate: 1 }; q.said = game.clock + 16;
  toast('「' + text + '」', 'say');
  const buf = SND['voice/' + file];
  if (!buf) { const len = vox(file, 1.5 * Math.max(0.35, farVol(q.x, q.z, 45)), 1, false, chOf(q)); if (len) return len; }
  if (!VOICES || !ac || !buf) return 1.2 + text.length * 0.09;
  const src = ac.createBufferSource(), g = ac.createGain();
  src.buffer = buf; g.gain.value = 1.5 * Math.max(0.35, farVol(q.x, q.z, 45));
  src.connect(g).connect(mix.ped); src.start();
  take(chOf(q), src, buf.duration); lineTake(src, buf.duration);
  return buf.duration;
}
function convo() {
  if (game.mode !== 'play' || game.clock < convoNext || voiceBusy() || game.home || wantedLevel() > 0) return;
  convoNext = game.clock + 1.5;
  convoBag ??= favShuffle(CONVO.filter((c) => !DEAD.v.includes(c[0])), (c) => 'v' + c[0] + 'a').reverse();
  const near = peds.filter((q) => !q.dead && !(q.panic > 0) && !q.photo && !talking(q) && Math.hypot(q.x - player.x, q.z - player.z) < 22);
  for (let i = 0; i < convoBag.length; i++) {
    const [n, ga, ta, textA, gb, tb, textB] = convoBag[i];
    const A = near.find((q) => !!q.fig.userData.female === (ga === 'f')), B = A && near.find((q) => q !== A && !!q.fig.userData.female === (gb === 'f') && Math.hypot(q.x - A.x, q.z - A.z) < 18);
    if (!B) continue;
    if (/爆走/.test(textA) && !(!player.car && !player.roof && keys.up)) continue;      // "he is tearing along": only while he is, on foot
    convoBag.splice(i, 1);
    convoNext = game.clock + rand(11, 18); nextChat = game.clock + 5;
    const lenA = pedLine(A, 'v' + n + 'a', textA, ta);
    if (ac) voiceUntil = ac.currentTime + lenA + 3.5;
    const answer = (tries) => {      // the second half always follows: it waits if somebody is still talking, and is only lost if the speaker is dead
      if (game.mode !== 'play' || B.dead) { if (ac) voiceUntil = ac.currentTime; return; }
      if ((talking(B) || lineOn()) && tries > 0) { if (ac) voiceUntil = Math.max(voiceUntil, ac.currentTime + 1); setTimeout(() => answer(tries - 1), 300); return; }
      const lenB = pedLine(B, 'v' + n + 'b', textB, tb); if (ac) voiceUntil = ac.currentTime + lenB + 0.3;
    };
    setTimeout(() => answer(20), lenA * 1000 + 350);
    return;
  }
}
// ---------- a photo with Santa: he says "just a moment", steps in beside her, she holds the phone out, flash ----------
// the photos taken this run: kept as pictures (a white-bordered print each) and shown on the result screen
const album = [];
function snapPhoto() {
  try {
    draw();                               // render now, so the canvas can be read back in the same breath
    const sw = canvas.width, sh = canvas.height, side = Math.min(sw, sh * 4 / 3), cw = side, ch = side * 3 / 4;      // a 4:3 crop from the middle
    const W = 960, H = 720, B = 34, c = document.createElement('canvas');
    c.width = W + B * 2; c.height = H + B * 2 + 70;
    const g = c.getContext('2d');
    g.fillStyle = '#f6f3ea'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(canvas, (sw - cw) / 2, (sh - ch) / 2, cw, ch, B, B, W, H);
    g.fillStyle = '#23201c'; g.font = 'italic 700 30px Georgia, "Times New Roman", serif'; g.textBaseline = 'middle';
    g.fillText('with Santa — Dec. 24', B + 6, B + H + 38);
    album.push(c.toDataURL('image/jpeg', 0.88));
  } catch (e) { console.warn('photo not kept:', e); }      // a picture is a nice extra, never a reason to stop the game
}
function showAlbum() {
  const box = $('album');
  box.innerHTML = '';
  album.forEach((src, i) => {
    const im = new Image(); im.src = src; im.alt = 'photo with Santa'; im.style.setProperty('--tilt', (i % 2 ? -4 : 5) + 'deg');
    im.addEventListener('click', () => { $('viewImg').src = src; $('viewSave').href = src; $('viewSave').download = 'santa-photo-' + (i + 1) + '.jpg'; $('viewer').classList.add('on'); });
    box.appendChild(im);
  });
}
$('viewer').addEventListener('click', (e) => { if (e.target.id !== 'viewSave') $('viewer').classList.remove('on'); });
function startPhoto(q, wait) {
  if (game.photo || player.car) return;
  q.photo = true;
  game.photo = { q, t: -wait - 0.25, stage: 0, tS: 0, tC: 0 };
  if (ac) voiceUntil = ac.currentTime + wait + 6;      // nobody else talks over the scene
  santaQuiet = game.clock + 12;
}
function endPhoto() {
  const ph = game.photo;
  if (!ph) return;
  ph.q.photo = false; ph.q.fig.userData.frozen = false; ph.q.said = game.clock + 25;
  if (ph.phone) ph.phone.visible = false;
  player.photo = false; santa.userData.frozen = false;
  if (ac) voiceUntil = Math.min(voiceUntil, ac.currentTime + 0.3);
  game.photo = null;
}
function updatePhoto(dt) {
  const ph = game.photo, q = ph.q;
  if (game.mode !== 'play' || q.dead || q.panic > 0 || player.car || wantedLevel() > 0 || (ph.stage === 0 && Math.hypot(q.x - player.x, q.z - player.z) > 10)) { endPhoto(); return; }
  ph.t += dt;
  const face = (fig, h) => { fig.rotation.set(0, h, 0); };
  q.fig.position.set(q.x, 0.22, q.z);
  if (ph.stage === 0) {                     // she is still asking: she has stopped and turned to him
    q.h = Math.atan2(player.x - q.x, player.z - q.z); face(q.fig, q.h); pose(q.fig, 0, 0, 0);
    if (ph.t < 0) return;
    ph.stage = 1; ph.t = 0;
    player.photo = true;                    // from here he is hers for a moment
    if (once('n_ph')) { ph.tS = santaSound('n_ph', 1.45) || 1.2; toast('「一瞬だけだぞ」', 'say'); } else ph.tS = 0.5;
    // they will both face the game camera, side by side, so the player sees the pose
    const dx = camera.position.x - q.x, dz = camera.position.z - q.z, dl = Math.hypot(dx, dz) || 1;
    ph.h = Math.atan2(dx, dz);
    ph.from = { x: player.x, z: player.z, h: player.h };
    ph.to = { x: q.x + (dz / dl) * 0.8, z: q.z - (dx / dl) * 0.8 };      // at her side
    ph.mid = new THREE.Vector3((q.x + ph.to.x) / 2, 1.25, (q.z + ph.to.z) / 2);
    ph.camTo = new THREE.Vector3(ph.mid.x + (dx / dl) * 3.7, 1.9, ph.mid.z + (dz / dl) * 3.7);      // close enough that the two of them fill the picture
    ph.cam = camera.position.clone(); ph.look = new THREE.Vector3(player.x, 1.4, player.z);
    return;
  }
  if (ph.stage === 1) {                     // he walks round to stand beside her while he grumbles
    const k = smooth(ph.t / 0.9);
    player.x = ph.from.x + (ph.to.x - ph.from.x) * k; player.z = ph.from.z + (ph.to.z - ph.from.z) * k;
    player.h = angleLerp(ph.from.h, ph.h, k);
    q.h = angleLerp(q.h, ph.h, Math.min(1, dt * 6)); face(q.fig, q.h); pose(q.fig, 0, 0, 0);
    pose(santa, k < 1 ? 1 : 0, 0, 0);
    santa.position.set(player.x, 0, player.z); face(santa, player.h);
    if (ph.t > Math.max(0.95, ph.tS + 0.15)) {
      ph.stage = 2; ph.t = 0;
      const tag = (q.voice && q.voice.tag) || 'a', buf = SND['voice/cheese_' + tag];
      if (once('cheese')) {
        toast('「はい、チーズ！」', 'say');
        ph.tC = 1.2;
        if (VOICES && ac && buf) { const src = ac.createBufferSource(), g = ac.createGain(); src.buffer = buf; g.gain.value = 1.5; src.connect(g).connect(mix.voice); src.start(); take(chOf(q), src, buf.duration); lineTake(src, buf.duration); ph.tC = buf.duration; }
      } else ph.tC = 0.6;
      // the phone, held out at arm's length
      const wb = q.fig.userData.bone && (q.fig.userData.bone.WristL || q.fig.userData.bone.LowerArmL);      // the hand that goes up
      if (wb) {
        ph.phone = wb.userData.phone ??= (() => {
          const h = new THREE.Group(); h.scale.setScalar(1 / wb.getWorldScale(new THREE.Vector3()).x); wb.add(h);
          const m = box(h, 0.085, 0.17, 0.014, lam(0x0d0e12), 0, 0.12, 0.035); box(m, 0.07, 0.14, 0.004, glow(0x9fc4ff), 0, 0, 0.009); return m;
        })();
        ph.phone.visible = true;
      }
    }
    return;
  }
  // stage 2: the pose, the flash, and off they go
  player.x = ph.to.x; player.z = ph.to.z; player.h = ph.h;
  santa.position.set(player.x, 0, player.z); face(santa, player.h);
  face(q.fig, ph.h);
  if (!q.fig.userData.frozen) { act(q.fig, 'Wave'); if (ph.t > 0.42) q.fig.userData.frozen = true; }      // arm up with the phone, held
  pose(santa, 0, 0, 0);
  if (!ph.shot && ph.t > ph.tC + 0.2) {
    ph.shot = true;
    play('shutter', 1);
    snapPhoto();
    const fl = $('flash'); fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on');
  }
  if (ph.shot && ph.t > ph.tC + 1.0) endPhoto();
}
let nextChat = 0;
// a passer-by Santa has walked up to says something, in that person's own voice
function chat(q) {
  if (wantedLevel() > 0) { nextChat = game.clock + 2; return; }      // nobody makes small talk with a man the police are chasing
  if (voiceBusy() || talking(q)) { nextChat = game.clock + 0.8; return; }
  nextChat = game.clock + rand(1.4, 2.6) / CHATTY; q.said = game.clock + rand(12, 18);
  if (Math.random() > 0.85 * CHATTY) return;              // some just walk on
  const fem = q.fig.userData.female, v = q.voice || (q.voice = { kind: fem ? 'sf' : 'sm', tag: pick(fem ? ['a', 't', 'g'] : ['x', 'y', 'z']), rate: rand(0.95, 1.05) });
  if (game.free) {                        // the morning after they greet him
    const pool = PED_MORNING.filter((l) => (l[2] === 'f') === !!fem && !usedLines.has(l[0]));
    if (!pool.length) return;
    const l = pick(pool), len = vox(l[0], 1.5, 1, false, chOf(q));
    usedLines.add(l[0]);
    if (len) { voiceUntil = ac.currentTime + len + 0.3; toast('「' + l[1] + '」', 'say'); }
    return;
  }
  const bagK = fem ? 'pf' : 'pm', held = [], running = !player.car && !player.roof && keys.up;
  let n;
  while ((n = draw1(bagK, (fem ? PED_F : PED_M).length)) && fem && (n === 12 || n === 22) && !running) held.push(n);      // "Santa is running!" only while he is: otherwise it goes back in the bag for later
  if (held.length) bags[bagK].unshift(...held);
  if (!n) return;                         // everything has been said already tonight
  toast('「' + (fem ? PED_F : PED_M)[n - 1] + '」', 'say');
  const buf = SND['voice/' + (fem ? 'pf' : 'pm') + n + v.tag], ans = (fem ? REPLY_F : REPLY_M)[n - 1];
  if (fem ? n === 5 : n === 13) startPhoto(q, buf ? buf.duration / v.rate : 1.5);      // "may I take a photo?" - he lets them; the voice is the asker's own, man or woman
  else if (ans && Math.random() < 0.25 && game.clock > santaQuiet && once('c' + ans)) santaReply('n_c' + ans, SANTA_C[ans - 1], (buf ? buf.duration / v.rate : 1.5) * 1000 + 300);
  if (!buf) { const len = vox((fem ? 'pf' : 'pm') + n, 1.5, v.rate, false, chOf(q)); if (len) voiceUntil = ac.currentTime + len + 0.3; return; }
  if (!VOICES || !ac || !buf) return;
  const src = ac.createBufferSource(), g = ac.createGain();
  voiceTake(buf, v.rate);
  src.buffer = buf; src.playbackRate.value = v.rate; g.gain.value = 1.5;
  src.connect(g).connect(mix.ped); src.start();
  take(chOf(q), src, buf.duration / v.rate); lineTake(src, buf.duration / v.rate);
}
// a side view of each gun, rendered once from its model, for the weapon display
const gunIcons = {};
function gunIcon(type) {
  if (gunIcons[type]) return gunIcons[type];
  const W = 360, H = 150, rt = new THREE.WebGLRenderTarget(W, H), sc = new THREE.Scene(), g = gunModel(type);
  sc.add(g, new THREE.HemisphereLight(0xffffff, 0x7a7f90, 3.2));
  const sun = new THREE.DirectionalLight(0xffffff, 3); sun.position.set(1, 2, 3); sc.add(sun);
  sc.environment = scene.environment;
  g.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(g), c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
  const half = Math.max(sz.x / 2, (sz.y / 2) * (W / H)) * 1.06;
  const cam = new THREE.OrthographicCamera(-half, half, half * H / W, -half * H / W, 0.01, 20);
  cam.position.set(c.x, c.y, c.z + 5); cam.lookAt(c);
  const oldTarget = renderer.getRenderTarget(), oldColor = renderer.getClearColor(new THREE.Color()), oldAlpha = renderer.getClearAlpha();
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(sc, cam);
  const px = new Uint8Array(W * H * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
  renderer.setRenderTarget(oldTarget); renderer.setClearColor(oldColor, oldAlpha);
  rt.dispose();
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d'), im = cx.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {            // flip top to bottom, and linear light -> screen values
    const i = ((H - 1 - y) * W + x) * 4, o = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) im.data[o + k] = 255 * Math.pow(px[i + k] / 255, 1 / 2.2);
    im.data[o + 3] = px[i + 3];
  }
  cx.putImageData(im, 0, 0);
  return (gunIcons[type] = cv.toDataURL());
}
const GUN_SOUND = { pistol: ['shot_pistol', 0.55, 1], smg: ['shot_smg', 0.45, 1], shotgun: ['shot_shotgun', 0.9, 1], ak: ['shot_ak', 0.65, 1], minigun: ['shot_smg', 0.32, 1.3], sniper: ['shot_shotgun', 1, 0.62] };

// ---------- physics ----------
// pushes a circle out of every box it overlaps; returns the last contact normal or null
function resolve(o, r) {
  let n = null;
  for (const b of colliders) {
    const cx = clamp(o.x, b.x0, b.x1), cz = clamp(o.z, b.z0, b.z1);
    let dx = o.x - cx, dz = o.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    const thin = b.x1 - b.x0 < 1.6 && b.z1 - b.z0 < 1.6;      // a pole or a tree trunk rather than a wall
    if (d2 > 1e-6) {
      const d = Math.sqrt(d2);
      dx /= d; dz /= d;
      o.x = cx + dx * r; o.z = cz + dz * r;
      n = { x: dx, z: dz, thin };
    } else {                       // centre is inside: leave through the nearest face
      const l = o.x - b.x0, rr = b.x1 - o.x, t = o.z - b.z0, bt = b.z1 - o.z, m = Math.min(l, rr, t, bt);
      if (m === l) { o.x = b.x0 - r; n = { x: -1, z: 0 }; }
      else if (m === rr) { o.x = b.x1 + r; n = { x: 1, z: 0 }; }
      else if (m === t) { o.z = b.z0 - r; n = { x: 0, z: -1 }; }
      else { o.z = b.z1 + r; n = { x: 0, z: 1 }; }
    }
  }
  return n;
}

const isRoad = (x, z) => [x, z].some((v) => { for (let k = 0; k <= N; k++) if (Math.abs(v - roadC(k)) < ROAD / 2) return true; return false; });
function turboTick(c, dt, want) {
  if (want && !c.boost && c.turbo > 0.25) { c.boost = true; play('rocket', 0.35); game.shake = Math.max(game.shake, 0.25); if (c === player.car) santaLine(wantedLevel() > 0 && Math.random() < 0.6 ? 'revCop' : !game.free && Math.random() < 0.3 ? 'turboRun' : 'turbo', 0.3); }
  if (c.boost && (!want || c.turbo <= 0)) c.boost = false;
  c.turbo = clamp(c.turbo + (c.boost ? -dt / 3.2 : dt / 8), 0, 1);
  for (const f of c.flames) { f.visible = c.boost; f.scale.z = 0.7 + Math.random() * 0.7; }
}
const CAR_R = 1.9;
const CAR_W = 1.1;          // half the width of a car, with a little clearance
// a helicopter Santa can fly (a cheat): it sits in the car list so getting in and out, the camera and the radio all work, but it moves by its own rules
// the highest roof under a point, if there is one
function roofUnder(x, z) {
  let best = null;
  for (const o of roofs) {
    if (Math.abs(x - o.x) > o.w / 2 || Math.abs(z - o.z) > o.d / 2) continue;
    const y = roofAt(o, x, z);
    if (y !== null && (!best || y > best.y)) best = { o, y };
  }
  return best;
}
function heliFly(c, dt, thr, steer) {
  const on = c === player.car && !c.wreck, up = on && !c.landing;
  if (on && (c.landing || c.alt < 14)) {      // coming down, or low: whatever roof is underneath is where it sets down (one that stands higher than it flies is a wall)
    const u = roofUnder(c.x, c.z), ok = u && u.y <= c.alt + 1;
    c.floor = ok ? u.y : 0; c.roofOn = ok ? u.o : null;
  }
  const fl = c.floor || 0;
  c.alt += ((up ? 22 : fl) - c.alt) * Math.min(1, dt * (up ? 0.9 : 1.4));
  if (!up && c.alt < fl + 0.06) c.alt = fl;
  const air = c.alt > fl + 1, fx = Math.sin(c.h), fz = Math.cos(c.h), lx = Math.cos(c.h), lz = -Math.sin(c.h);
  let vf = c.vx * fx + c.vz * fz, vl = c.vx * lx + c.vz * lz;
  if (air && on) {
    const tb = !!c.sleigh && keys.turbo && thr > 0, lim = tb ? 58 : 32;      // the sleigh has a turbo as well: Shift, for as long as it is held
    if (tb && !c.boost) { play('rocket', 0.35); game.shake = Math.max(game.shake, 0.25); }
    c.boost = tb;
    c.tbT = tb && vf > 34 ? (c.tbT || 0) + dt : 0;
    if (c.tbT > 1.2 && !c.tbSaid && c === player.car && santaLine('sleighFast', 1)) c.tbSaid = true;      // flat out behind the reindeer, and only then
    vf = Math.max(-12, vf + thr * (tb ? 46 : 18) * dt);
    if (vf > lim) vf = Math.max(lim, vf - 40 * dt);            // letting go of it, the speed comes back down gently
    if (tb && Math.random() < dt * 30) puff(c.x - fx * 2.4 + rand(-0.5, 0.5), c.alt + 0.6, c.z - fz * 2.4 + rand(-0.5, 0.5), 1, 0.7, 0.3, rand(0.5, 2), 0.35);
    c.h += steer * 1.6 * dt;
  } else c.boost = false;
  vf *= Math.exp(-(air ? 0.6 : 5) * dt); vl *= Math.exp(-2 * dt);
  c.vx = fx * vf + lx * vl; c.vz = fz * vf + lz * vl;
  c.x = clamp(c.x + c.vx * dt, -HALF - 25, HALF + 25); c.z = clamp(c.z + c.vz * dt, -HALF - 25, HALF + 25);
  if (c.alt < 9 && !fl) resolve(c, CAR_R);                      // low down, walls push it aside; higher it clears the roofs
  c.spin = (c.spin || 0) + dt * (on || air ? 24 : 0);
  if (c.rotor) { c.rotor.rotation.y = c.spin; c.tail.rotation.x = c.spin * 1.3; }
  if (c.mixers) for (const m of c.mixers) m.update(dt * (on || air ? 1.6 : 0.4));
  c.body.rotation.x = clamp(vf * 0.012, -0.2, 0.32) * (air ? 1 : 0); c.body.rotation.z = air && on ? -steer * 0.22 : 0;
  c.mesh.position.set(c.x, c.alt, c.z); c.mesh.rotation.y = c.h;
  if (on && c.landing && c.alt < fl + 0.4) {
    if (c.damage > 0 && pumps.some((q) => !q.dead && Math.hypot(q.x - c.x, q.z - c.z) < 9)) c.hold = true;      // set down at the pumps with damage to mend: he stays aboard while it is seen to
    else if (!c.hold) { c.landing = false; use(); }
  }      // touched down: he climbs out
}
// ---------- sliding tyres: black marks on the road, smoke off the rear wheels, and (for his own car) the howl ----------
const SKID_N = 1400, skidPos = new Float32Array(SKID_N * 18), skidGeo = new THREE.BufferGeometry();
skidGeo.setAttribute('position', new THREE.BufferAttribute(skidPos, 3));
const skidMesh = new THREE.Mesh(skidGeo, new THREE.MeshBasicMaterial({ color: 0x08080a, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
skidMesh.frustumCulled = false; skidMesh.renderOrder = 1; scene.add(skidMesh);
let skidI = 0, skidAmt = 0;
function skidQuad(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l * 0.14, nz = dx / l * 0.14, o = (skidI++ % SKID_N) * 18;
  const v = [a.x - nx, a.z - nz, a.x + nx, a.z + nz, b.x + nx, b.z + nz, a.x - nx, a.z - nz, b.x + nx, b.z + nz, b.x - nx, b.z - nz];
  for (let k = 0; k < 6; k++) { skidPos[o + k * 3] = v[k * 2]; skidPos[o + k * 3 + 1] = 0.04; skidPos[o + k * 3 + 2] = v[k * 2 + 1]; }
  skidGeo.attributes.position.needsUpdate = true;
}
function skidClear() { skidPos.fill(0); skidGeo.attributes.position.needsUpdate = true; }
function skidTick(c, dt, vf, vl, thr) {
  const on = !(c.y > 0.05) && !c.tank && !c.wreck && (Math.abs(vl) > 7.5 || (thr < 0 && vf > 13));      // the tail well out, or the brakes locked at speed
  if (!on) { c.skid = null; return; }
  const road = isRoad(c.x, c.z), L = carPoint(c, -0.82, -1.45), R = carPoint(c, 0.82, -1.45);
  if (Math.random() < dt * 45) { const q = Math.random() < 0.5 ? L : R; if (road) puff(q.x, 0.3, q.z, 0.82, 0.82, 0.85, 1.5, 1.2); else puff(q.x, 0.35, q.z, 1, 1, 1, 2.4, 0.6); }      // rubber smoke on tarmac, a spray of snow off it
  if (!road) { c.skid = null; return; }
  if (c === player.car) skidAmt = 1;
  if (!c.skid) { c.skid = [L, R]; return; }
  if (Math.hypot(L.x - c.skid[0].x, L.z - c.skid[0].z) > 0.4) { skidQuad(c.skid[0], L); skidQuad(c.skid[1], R); c.skid = [L, R]; }
}
function updateCar(c, dt, thr, steer) {
  if (c.heli) { heliFly(c, dt, thr, steer); return; }
  const fx = Math.sin(c.h), fz = Math.cos(c.h), lx = Math.cos(c.h), lz = -Math.sin(c.h);
  let vf = c.vx * fx + c.vz * fz, vl = c.vx * lx + c.vz * lz;
  const top = c.boost ? c.max * 1.42 : c.max;
  if (thr > 0) { if (vf < top) vf = Math.min(top, vf + c.accel * (c.boost ? 2.1 : 1) * thr * dt); }
  else if (thr < 0) vf -= (vf > 0.5 ? 30 : 11) * dt;
  else vf *= Math.exp(-0.9 * dt);
  vf = vf > top ? Math.max(top, vf - 14 * dt) : Math.max(vf, -9);      // above the limit (the turbo just cut out) it eases back instead of snapping
  vl *= Math.exp(-3.2 * dt);                  // snow: the tail slides out a bit
  c.h += steer * 2.1 * dt * clamp(vf / 7, -1, 1);
  c.vx = fx * vf + lx * vl; c.vz = fz * vf + lz * vl;
  c.x += c.vx * dt; c.z += c.vz * dt;
  let n = null;
  carHeight(c, dt);
  if (c.y > 1) { /* in the air or up on the deck: nothing down there is in its way */ }
  else if (c.tank) n = resolve(c, CAR_R);
  else {                                      // the body is as wide as a car, not as wide as it is long: three circles down its length
    const sx = Math.sin(c.h), sz = Math.cos(c.h), q = { x: 0, z: 0 };
    for (const off of [1.35, 0, -1.35]) {
      q.x = c.x + sx * off; q.z = c.z + sz * off;
      const ox = q.x, oz = q.z, hit = resolve(q, CAR_W);
      if (hit) { c.x += q.x - ox; c.z += q.z - oz; n = hit; }
    }
  }
  if (n) {
    const vn = c.vx * n.x + c.vz * n.z;
    if (vn < 0) {
      c.vx -= 1.4 * vn * n.x; c.vz -= 1.4 * vn * n.z;
      c.vx *= 0.7; c.vz *= 0.7;
      if (vn < -11) addDamage(c, Math.min(2, (-vn - 8) / 14));       // only hard hits count, harder ones count more
      if (vn < -6 && c === player.car) { game.shake = Math.min(1, -vn / 20); sfx.bump(); if (vn < -9) santaSays(n.thin ? 'crashPole' : 'crashWall', 0.4); }      // a hard knock against a house or a pole: now and then he has something to say about it
    }
  }
  if (!c.holdDoor && (!player.anim || player.anim.car !== c)) c.doorA = Math.max(0, c.doorA - dt * 4);
  c.door.rotation.y = c.doorA;
  c.body.rotation.z = clamp(vl * 0.03, -0.25, 0.25);
  if (c.sport) c.lift += ((isRoad(c.x, c.z) ? 0.07 : 0.235) - c.lift) * Math.min(1, dt * 12);      // so low that the kerb-high yards and pavements would swallow its wheels
  c.mesh.position.set(c.x, (c.lift || 0) + (c.y || 0), c.z);
  c.mesh.rotation.y = c.h;
  skidTick(c, dt, vf, vl, thr);
  if (!c.wreck && RAMP) c.body.rotation.x = c.wasRamp ? -0.45 * Math.sign(Math.cos(c.h - RAMP.head)) : c.y > 0.05 && c.y !== DECK.y ? clamp(-(c.vy || 0) * 0.02, -0.4, 0.4) : 0;
  for (const w of c.wheels) {
    w.rotation.x += (vf * dt) / (0.46 * CAR_S);
    if (w.name.includes('front')) w.rotation.y = steer * 0.45;
  }
  if (c.driver && !c.yanking) {
    seatFigure(c.driver, c);
    if (Math.random() < dt * 5) { const e = carPoint(c, -0.6, -2.4); puff(e.x, 0.5, e.z, 0.5, 0.5, 0.55, 1.2, 0.9); }   // engine running
  }
}

function carsCollide() {
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
    const a = cars[i], b = cars[j];
    let dx = b.x - a.x, dz = b.z - a.z;
    const d = Math.hypot(dx, dz), min = CAR_R * 1.8;
    if (d >= min || d < 1e-4 || (a.heli && a.alt > 2.5) || (b.heli && b.alt > 2.5) || Math.abs((a.y || 0) - (b.y || 0)) > 2) continue;
    dx /= d; dz /= d;
    const ma = a.tank ? 25 : 1, mb = b.tank ? 25 : 1, wa = mb / (ma + mb), wb = ma / (ma + mb);      // a tank barely notices a car
    a.x -= dx * (min - d) * wa; a.z -= dz * (min - d) * wa; b.x += dx * (min - d) * wb; b.z += dz * (min - d) * wb;
    const rel = (b.vx - a.vx) * dx + (b.vz - a.vz) * dz;
    if (rel < 0) {
      if (rel < -10) { const dm = Math.min(2, (-rel - 7) / 14); addDamage(a, dm); addDamage(b, dm); }
      const j2 = -rel * 1.6;
      a.vx -= dx * j2 * wa; a.vz -= dz * j2 * wa; b.vx += dx * j2 * wb; b.vz += dz * j2 * wb;
      if (a.tank !== b.tank && rel < -3) addDamage(a.tank ? b : a, 2);                    // being hit by a tank crushes a car
      if (rel < -6 && (a === player.car || b === player.car)) { game.shake = Math.min(1, -rel / 20); sfx.bump(); if (rel < -8) { const o = a === player.car ? b : a; if (player.car.sport && santaLine('rev', 0.4)) { /* said it about his own car */ } else if (o.police || o.driver) santaLine(o.police ? 'hitCop' : 'hitCar', o.police ? 0.3 : 0.2); } }
    }
  }
}

// ---------- stealing a car ----------
// run to the driver's door -> wrench it open -> drag the driver out -> climb in -> slam the door
// what Santa says on his way to the door, before he opens it: the first car of the night always, after that now and then, never the same line twice
const STEAL_LINES = ['ちょっと借りるぞ', '降りろ。配達だ', '悪いな、急ぎだ', 'サンタ特権だ', 'この車、徴用する', 'メリークリスマス。降りろ'];
function stealLine(c) {
  if (c.stolen || c.sport) return 0;      // already his: nothing to announce. The Revuelto has its own line, said once
  const crew = !!c.driver;                // "get out" only makes sense with somebody inside
  let n = 0;
  if (once('q1') && Math.random() < 0.3) n = 1;                  // the first car of the night: always "ちょっと借りるぞ", whatever else is going on
  else if (voiceBusy() || santaTalking() || game.home || (wantedLevel() > 0 && game.visible)) return 0;      // with the police closing in there is no time for talk: straight to the door
  else if (Math.random() < 0.3 * CHATTY) {
    const left = [2, 3, 4, 5, 6].filter((i) => !usedLines.has('q' + i) && (crew || (i !== 2 && i !== 6)));
    if (left.length) { n = pick(left); usedLines.add('q' + n); }
  }
  if (!n) { if (crew && Math.random() < 0.3) santaLine('jack', 1); else if (Math.random() < 0.25) santaLine('steal', 1); return 0; }      // pulling somebody out: "it is Christmas, share"
  const len = santaSound('n_q' + n, 1.45);
  toast('「' + STEAL_LINES[n - 1] + '」', 'say');
  santaQuiet = Math.max(santaQuiet, game.clock + 8);
  if (len) voiceUntil = ac.currentTime + len - 0.05;      // the driver may shout the moment he has finished
  return len || 1;
}
function beginSteal(c) {
  const d = !!c.driver;
  const T = { run: 0.35, open: 0.62, yank: d ? 1.3 : 0.62, sit: (d ? 1.3 : 0.62) + 0.38, end: (d ? 1.3 : 0.62) + 0.66 };
  player.anim = { car: c, t: 0, T, from: { x: player.x, z: player.z, h: player.h }, wait: stealLine(c) };
  player.anim.near = player.anim.wait > 0;      // wait: he finishes his line at the door before opening it
  c.vx = c.vz = 0; c.ai = null;
}
function updateSteal(dt) {
  const a = player.anim, c = a.car, T = a.T, t0 = a.t;
  if (a.wait > 0) { a.wait -= dt; a.t += Math.min(dt, Math.max(0, T.run - 0.02 - a.t)); } else a.t += dt;      // holds at the door while he is speaking
  const t = a.t, hit = (m) => t0 < m && t >= m;
  const doorSpot = carPoint(c, a.near ? -1.52 : -2.0, c.S.seatZ - 0.1), faceCar = c.h + Math.PI / 2;      // near: he speaks first, standing close enough to rest a hand on the door
  santa.scale.setScalar(1);
  if (a.wait > 0 && t >= T.run - 0.03) {             // at the door, saying his line: he stands still with a hand on the handle
    a.held = (a.held || 0) + dt;
    player.x = doorSpot.x; player.z = doorSpot.z; player.h = faceCar;
    pose(santa, 0, -1.2, -1.2);                      // reaches out...
    if (santa.userData.stout) santa.userData.poseNow = { name: 'Reach', until: game.clock + 0.12 };
    else if (a.held > 0.32 && !santa.userData.frozen) {   // ...then leans in and rests the hand on the door, and holds it there
      santa.userData.frozen = true;
      const b = (santa.userData.reach ??= (() => { const o = {}; santa.traverse((q) => { if (q.isBone && ['Abdomen', 'UpperArmR', 'LowerArmR'].includes(q.name)) o[q.name] = q; }); return o; })());
      if (b.Abdomen && b.UpperArmR && b.LowerArmR) { b.Abdomen.rotateX(0.5); b.UpperArmR.rotateY(-0.6); b.UpperArmR.rotateZ(0.3); b.LowerArmR.rotateX(-0.6); }
    }
    santa.position.set(player.x, 0, player.z);
    santa.rotation.set(0, player.h, 0);
    return;
  }
  santa.userData.frozen = false;
  if (t < T.run) {                                   // dash to the door
    const k = smooth(t / T.run);
    player.x = a.from.x + (doorSpot.x - a.from.x) * k; player.z = a.from.z + (doorSpot.z - a.from.z) * k;
    player.h = angleLerp(a.from.h, faceCar, k);
    const sw = Math.sin(t * 28) * 0.9;
    pose(santa, sw, -sw, sw);
    santa.position.set(player.x, 0, player.z);
  } else if (t < T.open) {                           // grab the handle and pull
    const k = smooth((t - T.run) / (T.open - T.run));
    player.x = doorSpot.x; player.z = doorSpot.z; player.h = faceCar;
    c.doorA = k * DOOR_OPEN;
    pose(santa, 0, -0.3, -1.5 + k * 0.6);
    santa.position.set(player.x, 0, player.z);
  } else if (t < T.yank) {                           // haul the driver out and throw them on the snow
    const k = (t - T.open) / (T.yank - T.open), v = c.driver;
    c.yanking = true; v.visible = true;
    const seat = carPoint(c, -0.42, c.S.seatZ), land = carPoint(c, -5.0, c.S.seatZ - 2.2);
    const grab = smooth(k / 0.3), fly = smooth((k - 0.3) / 0.7);
    pose(santa, 0, -1.6 + fly * 1.9, -1.6 + fly * 1.9);
    santa.rotation.set(-0.25 * grab + 0.45 * fly, player.h + fly * 0.9, 0);
    santa.position.set(player.x, 0, player.z);
    v.position.set(seat.x + (land.x - seat.x) * fly, c.S.seatY + (0.35 - c.S.seatY) * fly + Math.sin(fly * Math.PI) * 1.3, seat.z + (land.z - seat.z) * fly);
    v.scale.setScalar(SEAT_SCALE + (1 - SEAT_SCALE) * fly);
    v.rotation.set(-fly * Math.PI / 2, c.h + fly * 2.5, fly * 0.6);
    pose(v, 0.4, -2.6, -2.6);
  } else if (t < T.sit) {                            // climb in
    const k = smooth((t - T.yank) / (T.sit - T.yank)), seat = carPoint(c, -0.42, c.S.seatZ);
    player.x = doorSpot.x + (seat.x - doorSpot.x) * k; player.z = doorSpot.z + (seat.z - doorSpot.z) * k;
    player.h = angleLerp(faceCar, c.h, k);
    santa.position.set(player.x, c.S.seatY * k + Math.sin(k * Math.PI) * 0.25, player.z);
    santa.rotation.set(0, player.h, 0);
    santa.scale.setScalar(1 - (1 - SEAT_SCALE) * k);
    pose(santa, k * 1.3, -1.2 * k, -1.2 * k);
  } else {                                           // slam the door
    const k = smooth((t - T.sit) / (T.end - T.sit));
    c.doorA = (1 - k) * DOOR_OPEN;
    seatFigure(santa, c);
  }
  if (t < T.yank || t >= T.sit) santa.rotation.set(t >= T.open && t < T.yank ? santa.rotation.x : 0, player.h, 0);

  if (hit(T.run)) sfx.doorOpen();
  if (hit(T.open) && c.driver) { sfx.yelp(); { const sx = c.driver.userData.female ? 'f' : 'm', [f, t] = pick(SHOUTS_DRIVER.filter((l, i) => i === 0 || !usedLines.has(l[0] + sx))); speak([f + sx, t, 'm'], false); } }      // the yelp may recur, the sentences are said once
  if (hit(T.yank) && c.driver) {
    const v = c.driver;
    game.crime++;
    v.userData.runner = true;
    victims.push({ fig: v, x: v.position.x, z: v.position.z, h: v.rotation.y, t: 0, state: 'down' });
    c.driver = null; c.yanking = false;
    sfx.thud(); game.shake = 0.25;
  }
  if (hit(T.sit)) { sfx.doorShut(); play('start', 0.5); if (!c.driver && !c.occupied && !c.stolen && !c.sport && Math.random() < 0.35 * CHATTY && !voiceBusy() && !santaTalking() && once('s7')) santaMust(7, '借りるぞ。返さんけど'); }      // only for a parked car: nobody is shouting over him
  if (t >= T.end) {
    c.doorA = 0;
    player.anim = null;
    player.car = c;
    if (c.sport && !revInSaid) { revInSaid = true; if (wantedLevel() < 2) santaLine('revIn', 1, true); }      // only the first time he gets into it
    if (c.sleigh) santaLine('sleighIn', 1, true);      // once a night: what is under the sleigh's bonnet
    if (c.sport && once('sportHint')) toast(document.body.classList.contains('mobile') ? 'ターボボタンで加速' : 'SHIFT でターボ', 'say');
    game.stolen++; game.crime++;
    if (c.police) { c.police = false; c.ai = null; c.stolen = true; toast('パトカーを奪った', 'good'); }
    if (!c.stolen) { c.stolen = true; if (!c.occupied) { const left = SHOUTS_OWNER.filter((l) => !usedLines.has(l[0])); if (left.length) speak([...pick(left), 'm'], true, 0.8); } }
  }
}

function updateVictims(dt) {
  for (const v of victims) {
    if (v.dead) { flyBody(v, dt); continue; }
    v.t += dt;
    const f = v.fig, dx = player.x - v.x, dz = player.z - v.z, d = Math.hypot(dx, dz);
    if (v.state === 'down') {
      if (v.t > 1.1) {                               // scramble back up
        const k = smooth((v.t - 1.1) / 0.5);
        f.rotation.set(-(1 - k) * Math.PI / 2, v.h, 0);
        f.position.set(v.x, 0.35 * (1 - k), v.z);
        pose(f, 0, -1.2 * (1 - k), -1.2 * (1 - k));
        if (k >= 1) { v.state = 'chase'; v.t = 0; }
      }
      continue;
    }
    v.h = angleLerp(v.h, Math.atan2(dx, dz), 1 - Math.exp(-6 * dt));
    let sw = 0;
    if (v.state === 'chase') {
      if (v.t > 7 || d > 55) v.state = 'angry';
      else if (d > 3) {
        v.x += Math.sin(v.h) * 6.2 * dt; v.z += Math.cos(v.h) * 6.2 * dt;
        resolve(v, 0.5);
        sw = Math.sin(v.t * 14) * 0.9;
      }
    }
    f.position.set(v.x, sw ? Math.abs(Math.sin(v.t * 14)) * 0.12 : 0, v.z);
    f.rotation.set(0, v.h, 0);
    pose(f, sw, -sw, -2.7 + Math.sin(v.t * 16) * 0.35);          // shaking a fist
  }
}

// ---------- actions ----------
function nearestCar() {
  let best = null, bd = 5.2;
  for (const c of cars) {
    if (c.wreck || (c.tank && !c.cheat) || (c.y > 1 || (c.heli && c.floor > 1 && c.alt > 1)) !== !!(player.roof && player.y > 1)) continue;      // only cars on the level he is standing on
    const d = Math.hypot(c.x - player.x, c.z - player.z);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
function use() {
  if (game.mode !== 'play' || player.anim || player.climb) return;
  if (player.roof) {                    // up on the deck he can get back into the car that brought him; on any other roof there is no car to get into
    const c = player.y > 1 ? nearestCar() : null;
    if (c) { player.car = c; player.roof = null; player.y = 0; c.stolen = true; c.doorA = 0; sfx.doorShut(); }
    return;
  }
  if (player.car && player.car.heli && player.car.hold) { player.car.hold = false; player.car.landing = false; return; }      // sitting at the pumps: E takes it up again
  if (player.car && player.car.heli && player.car.alt > (player.car.floor || 0) + 0.6) { player.car.landing = !player.car.landing; return; }      // in the air: E brings it down (or cancels the landing), and he gets out once it has touched down
  if (player.car && player.car.y > 0.8 && (player.car.vy || !player.car.roofOn)) return;      // in the air: no getting out
  if (player.car) {
    const c = player.car;
    player.car = null;
    if (c.sport && !c.wreck && !(c.fuse > 0) && wantedLevel() < 2) santaLine('revOut', 0.3);
    const p = carPoint(c, -2.4, c.S.seatZ - 0.4);
    player.x = p.x; player.z = p.z; player.h = c.h;
    if (c.heli && c.floor > 1 && c.roofOn) {      // set down on a roof: he steps out onto that roof
      const o = c.roofOn, onIt = roofAt(o, p.x, p.z) !== null;
      if (!onIt) { player.x = c.x; player.z = c.z; }
      player.roof = o; player.y = roofAt(o, player.x, player.z) ?? c.floor; player.rx = player.x; player.rz = player.z;
    } else if (c.y > 0.8) {                    // on the school roof: he steps out onto it
      const o = c.roofOn;                // whichever roof the car came down on
      player.x = clamp(p.x, o.x - o.w / 2 + 0.8, o.x + o.w / 2 - 0.8); player.z = clamp(p.z, o.z - o.d / 2 + 0.8, o.z + o.d / 2 - 0.8);
      player.roof = o; player.y = c.y; player.rx = player.x; player.rz = player.z;
    } else resolve(player, 0.5);
    c.doorA = DOOR_OPEN;
    sfx.doorOpen();
    santa.scale.setScalar(1);
  } else {
    const c = nearestCar();
    if (c) beginSteal(c);
  }
}
// distance from the player to the walls of a house
function gapTo(h) {
  return Math.hypot(Math.max(Math.abs(player.x - h.x) - h.w / 2, 0), Math.max(Math.abs(player.z - h.z) - h.d / 2, 0));
}
// height of a roof under a point: eaves at the walls, rising to the top over the middle of the house
const _ray = new THREE.Raycaster(), _down = new THREE.Vector3(0, -1, 0), _from = new THREE.Vector3();
function roofAt(h, x, z) {           // null where there is no roof under the point
  if (h.flat !== undefined) return Math.abs(x - h.x) <= h.w / 2 && Math.abs(z - h.z) <= h.d / 2 ? h.flat : null;
  _ray.set(_from.set(x, 60, z), _down);
  const hit = _ray.intersectObject(h.mesh, true)[0];
  return hit && hit.point.y > 1.5 ? hit.point.y : null;
}
function roofY(h, x, z) { return roofAt(h, x, z) ?? h.eave; }
const nearChimney = (h) => Math.hypot(player.x - h.chimney.x, player.z - h.chimney.z) < 3.6;
// Space: beside a wall, climb it; on the target's roof by the chimney, drop the present in
// once the deliveries are done, Space is a jump wherever he stands (next to a wall it still takes him up onto the roof)
function jump() {
  if (player.jy > 0 || player.jv > 0) return;
  player.jv = 8.6; sfx.toss(); heave();
}
const airDrops = [];
function updateAirDrops(dt) {
  for (let i = airDrops.length - 1; i >= 0; i--) {
    const d = airDrops[i], h = d.h, k = Math.min(1, (d.t += dt) / 0.9), top = roofY(h, h.chimney.x, h.chimney.z) + 1.2;
    d.gift.position.set(d.x + (h.chimney.x - d.x) * k, d.y + (top - d.y) * k * k, d.z + (h.chimney.z - d.z) * k);
    d.gift.rotation.y += dt * 7;
    if (k >= 1 || game.mode !== 'play') { scene.remove(d.gift); airDrops.splice(i, 1); if (game.mode === 'play' && game.target === h) delivered(h); }
  }
}
function throwPresent() {
  if (game.mode !== 'play' || player.anim || player.climb) return;
  const done = game.free || game.won;
  if (done && player.jy > 0) return;
  if (player.roof && done && !(player.roof === game.target && nearChimney(player.roof))) { jump(); return; }      // after the night's work Space jumps, except by the chimney of the house that is waiting: there it still delivers
  if (player.roof) {
    const h = player.roof;
    if (h !== game.target) { toast('この家ではない', 'bad'); sfx.no(); return; }
    if (!nearChimney(h)) { toast('煙突のそばへ', 'bad'); sfx.no(); return; }
    player.climb = { mode: 'drop', house: h, t: 0, gift: null };
    return;
  }
  if (player.car && player.car.sleigh && player.car.alt > 3) {      // from the sleigh, over the house that is waiting: the present goes down the chimney from the air
    const h = game.target, c = player.car;
    if (!h || airDrops.some((d) => d.h === h)) return;
    if (Math.hypot(c.x - h.chimney.x, c.z - h.chimney.z) > 10) { sfx.no(); return; }
    airDrops.push({ h, gift: makePresent(), x: c.x, y: c.alt + 1, z: c.z, t: 0 });
    sfx.toss();
    return;
  }
  if (player.car && done) return;
  if (player.car) { toast(gapTo(game.target) < 14 ? '車を降りて壁へ' : '届け先はまだ先', 'bad'); sfx.no(); return; }
  // any house can be climbed, the nearest wall wins
  let h = null, best = 6.5, tall = false;
  for (const o of roofs) { const g = gapTo(o); if (g >= best) continue; if (o.flat > 6.2 && !o.ladder) { tall = true; continue; } best = g; h = o; }
  if (!h && done) { jump(); return; }
  if (!h) { toast(tall ? '高すぎる — 低い屋根から伝って登れ' : '壁まで近づけ', 'bad'); sfx.no(); return; }
  const wx = clamp(player.x, h.x - h.w / 2 - 0.55, h.x + h.w / 2 + 0.55), wz = clamp(player.z, h.z - h.d / 2 - 0.55, h.z + h.d / 2 + 0.55);
  let rx = clamp(wx, h.x - h.w / 2 + 1.4, h.x + h.w / 2 - 1.4), rz = clamp(wz, h.z - h.d / 2 + 1.4, h.z + h.d / 2 - 1.4);
  // the footprint is not always a full rectangle: move the landing inwards until there is roof under and around it
  const ex = rx, ez = rz, solid = (x, z) => roofAt(h, x, z) !== null && roofAt(h, x + 0.7, z) !== null && roofAt(h, x - 0.7, z) !== null && roofAt(h, x, z + 0.7) !== null && roofAt(h, x, z - 0.7) !== null;
  for (let i = 0; i <= 10; i++) {
    rx = ex + (h.x - ex) * i / 10; rz = ez + (h.z - ez) * i / 10;
    if (solid(rx, rz)) break;
  }
  heave();
  player.climb = { mode: 'up', house: h, t: 0, sx: player.x, sz: player.z, wx, wz, rx, rz, face: Math.atan2(rx - wx || h.x - wx, rz - wz || h.z - wz) };
  sfx.toss();
}
// another roof within a stride of the edge he is walking off, and not too far above
function hopTarget(v) {
  const r = player.roof, s0 = v < 0 ? -1 : 1, ux = Math.sin(player.h) * s0, uz = Math.cos(player.h) * s0;
  for (let s = 0.7; s <= 4.3; s += 0.3) {
    const x = player.x + ux * s, z = player.z + uz * s;
    for (const o of roofs) {
      if (o === r || Math.abs(x - o.x) > o.w / 2 - 0.45 || Math.abs(z - o.z) > o.d / 2 - 0.45) continue;
      const y = roofAt(o, x, z);
      if (y !== null && y - player.y < 4.3) return { o, x, z, y };
    }
  }
  return null;
}
function leaveRoof(v) {             // off the edge: across to the next roof if there is one, otherwise down
  const t = hopTarget(v);
  if (!t) return jumpDown();
  player.climb = { mode: 'hop', house: t.o, t: 0, sx: player.x, sy: player.y, sz: player.z, rx: t.x, rz: t.z, ry: t.y, T: 0.38 + Math.abs(t.y - player.y) * 0.09, face: Math.atan2(t.x - player.x, t.z - player.z) };
  player.roof = null;
}
// stepping past the edge of a roof: drop to the ground just outside the nearest wall
function jumpDown() {
  const h = player.roof, ex = h.w / 2 - Math.abs(player.x - h.x), ez = h.d / 2 - Math.abs(player.z - h.z);
  let gx = player.x, gz = player.z;
  if (ex < ez) gx = h.x + Math.sign(player.x - h.x || 1) * (h.w / 2 + 1.6); else gz = h.z + Math.sign(player.z - h.z || 1) * (h.d / 2 + 1.6);
  if (ex > 0.3 && ez > 0.3) {             // stepped off into a recess of the house: land clear of the nearest outer wall on the side he was walking towards
    const dx = player.x - (player.rx ?? player.x), dz = player.z - (player.rz ?? player.z);
    gx = player.x; gz = player.z;
    if (Math.abs(dx) > Math.abs(dz)) gx = h.x + Math.sign(dx) * (h.w / 2 + 1.6); else gz = h.z + Math.sign(dz || 1) * (h.d / 2 + 1.6);
  }
  player.climb = { mode: 'down', house: h, t: 0, sx: player.x, sy: player.y, sz: player.z, gx, gz, face: Math.atan2(gx - player.x, gz - player.z) };
  player.roof = null;
}
// up: two steps and a jump onto the roof.  drop: present into the chimney.  down: step off the edge.
function updateClimb(dt) {
  const c = player.climb, h = c.house;
  c.t += dt;
  let x = player.x, y = player.y, z = player.z;
  if (c.mode === 'up') {
    const ry = roofY(h, c.rx, c.rz), T1 = 0.3, T2 = T1 + 0.75 * Math.max(1, ry / 6);      // a ladder takes longer
    if (c.t < T1) {                                   // run-up to the wall
      const k = smooth(c.t / T1);
      x = c.sx + (c.wx - c.sx) * k; z = c.sz + (c.wz - c.sz) * k; y = 0;
    } else if (c.t < T2) {                            // the leap: up past the eaves and onto the roof
      const k = (c.t - T1) / (T2 - T1);
      x = c.wx + (c.rx - c.wx) * smooth(k); z = c.wz + (c.rz - c.wz) * smooth(k);
      y = ry * k + Math.sin(k * Math.PI) * 1.6;
    } else {                                          // landed: control returns
      Object.assign(player, { x: c.rx, z: c.rz, rx: c.rx, rz: c.rz, y: ry, h: c.face, roof: h, climb: null });
      game.shake = 0.12; sfx.thud();
      if (h.bld && !game.roofTip) { game.roofTip = true; toast('屋根の端から隣の屋根へ跳び移れる'); }
      return;
    }
    pose(santa, 1, -0.5, 0.5);
  } else if (c.mode === 'hop') {                      // from one roof across to the next
    const k = Math.min(1, c.t / c.T);
    x = c.sx + (c.rx - c.sx) * k; z = c.sz + (c.rz - c.sz) * k;
    y = c.sy + (c.ry - c.sy) * k + Math.sin(k * Math.PI) * (1.1 + Math.max(0, c.ry - c.sy) * 0.25);
    pose(santa, 1, -0.5, 0.5);
    if (k >= 1) { Object.assign(player, { x: c.rx, z: c.rz, rx: c.rx, rz: c.rz, y: c.ry, h: c.face, roof: h, climb: null }); game.shake = 0.1; sfx.thud(); if (h.flat > 9) { if (wantedLevel() < 1) santaLine('high', 0.3); } else if (h.home && !h.done && wantedLevel() < 2) santaLine('roof', 0.25); return; }
  } else if (c.mode === 'drop') {
    const k = c.t / 0.9;
    if (!c.gift) { c.gift = makePresent(); sfx.toss(); }
    c.gift.position.set(player.x + (h.chimney.x - player.x) * Math.min(1, k * 1.4), player.y + 1.3 + Math.sin(Math.min(1, k * 1.4) * Math.PI) * 0.8 - Math.max(0, k - 0.7) * 6, player.z + (h.chimney.z - player.z) * Math.min(1, k * 1.4));
    c.gift.rotation.y += dt * 7;
    pose(santa, 0, -1.4, -1.4);
    c.face = Math.atan2(h.chimney.x - player.x, h.chimney.z - player.z);
    if (k >= 1) { scene.remove(c.gift); player.climb = null; delivered(h); return; }
  } else {                                            // off the edge: a short drop and a landing
    const k = c.t / 0.55;
    x = c.sx + (c.gx - c.sx) * k; z = c.sz + (c.gz - c.sz) * k;
    y = c.sy * (1 - k * k);
    pose(santa, 1, -0.5, 0.5);
    if (k >= 1) { Object.assign(player, { x: c.gx, z: c.gz, y: 0, h: c.face, climb: null }); game.shake = 0.18; sfx.thud(); return; }
  }
  Object.assign(player, { x, y, z });
  santa.position.set(x, y, z);
  santa.rotation.set(0, c.face, 0);
}
function delivered(h) {
  h.done = true;
  const gold = game.gold, base = Math.max(9, 14 - Math.floor(game.score / 4));   // the bonus shrinks as the night goes on
  const bonus = gold ? base * 2 : base;
  game.score += gold ? 2 : 1;
  game.time += bonus;
  toast((gold ? '特急便 ×2' : '配達完了') + '　+' + bonus + 's', 'good');
  fireworks(h.chimney.x, h.chimney.y + 5, h.chimney.z); setTimeout(() => fireworks(h.chimney.x + rand(-3, 3), h.chimney.y + 8, h.chimney.z + rand(-3, 3)), 280);
  ringFx(h.x, 0.3, h.z, 0xffd45e, Math.max(h.w, h.d) * 0.9);
  play('boom2', 0.35, 1.9); setTimeout(() => play('boom1', 0.25, 2.1), 280);
  if (h.home && Math.random() < 0.45) setTimeout(thanks, 1100); else santaSays('done', 0.35);
  pop('score');
  const p = makePresent();
  p.position.set(h.door.x + rand(-1, 1), 0.55, h.door.z + rand(0, 0.6));
  p.rotation.y = rand(0, 3);
  dropped.push(p);
  pickTarget();
  if (!game.free && !game.won && game.score >= GOAL) missionDone();
  else if (!game.free && game.score >= GOAL - 3 && once('almost')) { if (Math.random() < 0.35) setTimeout(() => santaLine('almost', 1, true), 2200); }
  else if (!game.free && game.score >= GOAL / 2 && game.score < GOAL - 3 && once('half')) { if (Math.random() < 0.35) setTimeout(() => santaLine('half', 1, true), 2200); }
}

// ---------- input ----------
const KEYMAP = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', KeyF: 'fire', ShiftLeft: 'turbo', ShiftRight: 'turbo' };
addEventListener('keydown', (e) => {
  if (!e.repeat && /^Key[A-Z]$/.test(e.code) && game.mode === 'play' && !game.paused) cheatKey(e.code.slice(3));
  if (e.code === 'Escape' && !($('church').classList.contains('hidden') && $('qrView').classList.contains('hidden'))) { closeChurch(); qrView(false); escAt = performance.now(); }      // Esc puts the church or the tag away, and that press does not also open the settings
  if (e.code === 'KeyV' && !e.repeat) setScope(!scope.on);
  if (e.code === 'KeyZ' && !e.repeat) qrView($('qrView').classList.contains('hidden'));
  if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
  else if (e.code === 'KeyE' && !e.repeat) use();
  else if (e.code === 'KeyR' && !e.repeat) nextStation();
  else if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) nextWeapon(); }
  else if (e.code === 'Space' && !introOpen()) { e.preventDefault(); if (!e.repeat && game.mode === 'play') throwPresent(); }
  else if (introOpen()) { if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) { e.preventDefault(); introTap(); } }
  else if (e.code === 'Enter' && game.mode !== 'play' && $('menu').classList.contains('hidden')) begin();
});
addEventListener('keyup', (e) => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
addEventListener('contextmenu', (e) => { if (MOBILE) e.preventDefault(); });      // a long press must not open a menu

if (MOBILE) $('touch').classList.add('on');
if (MOBILE && !document.documentElement.requestFullscreen && !navigator.standalone && !matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches) $('a2hs').classList.add('on');      // iPhone: full screen only from a home-screen icon, so say how
// the left thumb: a stick that appears where the thumb lands; up is go, down is back, sideways turns (gently or hard, by how far it is pushed)
const stick = { on: false, id: -1, x: 0, y: 0, cx: 0, cy: 0 };
{
  const zone = $('stickZone'), base = $('stickBase'), knob = $('stickKnob'), R = 56;
  const set = (e) => {
    let dx = e.clientX - stick.cx, dy = e.clientY - stick.cy;
    const d = Math.hypot(dx, dy); if (d > R) { dx *= R / d; dy *= R / d; }
    stick.x = dx / R; stick.y = dy / R;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    keys.up = stick.y < -0.28; keys.down = stick.y > 0.6; keys.left = stick.x < -0.3; keys.right = stick.x > 0.3;
  };
  const end = (e) => {
    if (e.pointerId !== stick.id) return;
    stick.on = false; stick.id = -1; stick.x = stick.y = 0; base.classList.remove('on');
    keys.up = keys.down = keys.left = keys.right = false;
  };
  zone.addEventListener('pointerdown', (e) => {
    if (stick.on) return;
    e.preventDefault();
    stick.on = true; stick.id = e.pointerId; stick.cx = e.clientX; stick.cy = e.clientY;
    base.style.left = e.clientX + 'px'; base.style.top = e.clientY + 'px'; base.classList.add('on');
    try { zone.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
    set(e);
  });
  zone.addEventListener('pointermove', (e) => { if (stick.on && e.pointerId === stick.id) set(e); });
  for (const ev of ['pointerup', 'pointercancel']) zone.addEventListener(ev, end);
}
for (const b of document.querySelectorAll('#touch button')) {
  const k = b.dataset.k, a = b.dataset.a;
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); if (k) keys[k] = true; else if (a === 'use') use(); else if (a === 'swap') nextWeapon(); else if (a === 'radio') nextStation(); else throwPresent(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => { if (k) keys[k] = false; });
}

function start() {
  // phones that allow it: take the whole screen, sideways, so the browser's bars are out of the way.
  // a desktop window that already fills the screen (macOS full screen): there the tab bar slides down over the top of the page whenever the pointer goes up, so go properly full screen
  const filling = !MOBILE && outerHeight >= screen.height - 2 && outerWidth >= screen.width - 2;
  if ((MOBILE || filling) && !document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => MOBILE && screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {});
  }
  initAudio();
  if (ac && ac.state === 'suspended') ac.resume();
  reset();
  music(false);
  game.mode = 'play';
  document.body.classList.add('playing');
  $('title').classList.add('hidden');
  $('over').classList.add('hidden');
  closeMenu();
  clearTimeout(start.brief); start.brief = setTimeout(() => { if (game.mode === 'play' && !game.free) toast('MISSION — 夜明けまでにプレゼントを ' + GOAL + ' 個届けろ'); }, 700);
  if (Math.random() < 0.3) setTimeout(() => { if (game.mode === 'play' && !game.free) santaLine('start', 1, true); }, 3200);
}
// ---------- settings ----------
function openMenu() {
  if (introOpen() || game.mode === 'dawn') return;
  game.paused = game.mode === 'play';
  for (const k of ['master', 'music', 'voice', 'sfx']) $('set_' + k).value = Math.round(SET[k] * 100);
  $('set_subs').checked = SET.subs; $('set_police').checked = SET.cops; $('set_lite').checked = SET.lite || tier >= 3;
  $('menu').classList.toggle('ingame', game.mode === 'play'); $('menu').classList.toggle('free', !!game.free && game.mode === 'play');
  $('menu').classList.remove('hidden');
  if (game.paused && ac) ac.suspend();
}
function closeMenu() {
  if ($('menu').classList.contains('hidden')) return;
  $('menu').classList.add('hidden');
  game.paused = false;
  if (ac && ac.state === 'suspended' && game.mode !== 'title') ac.resume();
}
function toTitle() {
  closeMenu();
  reset();
  game.mode = 'title';
  document.body.classList.remove('playing');
  $('over').classList.add('hidden'); $('title').classList.remove('hidden');
  if (engGain) engGain.gain.value = 0;
  music(true, true);
}
for (const k of ['master', 'music', 'voice', 'sfx']) $('set_' + k).addEventListener('input', (e) => { SET[k] = e.target.value / 100; applySet(); });
$('set_subs').addEventListener('change', (e) => { SET.subs = e.target.checked; applySet(); });
$('set_lite').addEventListener('change', (e) => { SET.lite = e.target.checked; applySet(); slowFor = 0; setTier(SET.lite ? 3 : MOBILE ? 3 : 0); });
$('set_police').addEventListener('change', (e) => { SET.cops = e.target.checked; applySet(); if (!SET.cops && (game.free || game.won)) sendPoliceHome(); });
function sendPoliceHome() {           // the morning after, with the police switched off: everything of theirs leaves the streets
  game.crime = 0; game.lastLevel = 0;
  for (const c of police) { scene.remove(c.mesh); const i = cars.indexOf(c); if (i >= 0) cars.splice(i, 1); }
  police.length = 0;
  for (const o of officers) scene.remove(o.fig);
  officers.length = 0;
  if (game.bust) { scene.remove(game.bust.cop); game.bust = null; }
  if (heli) { scene.remove(heli.g, heli.spot, heli.spot.target); heli = null; }
  if (heliGain) heliGain.gain.value = 0;
  $('lights').classList.remove('on');
}
$('gear').addEventListener('click', () => ($('menu').classList.contains('hidden') ? openMenu() : closeMenu()));
$('menuResume').addEventListener('click', closeMenu);
$('menuRetry').addEventListener('click', () => { closeMenu(); start(); });
$('menuTitle').addEventListener('click', toTitle);
$('overTitleBtn').addEventListener('click', toTitle);
$('cont').addEventListener('click', freeRoam);
$('menuFull').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); });
addEventListener('keydown', (e) => { if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat && performance.now() - escAt > 80 && $('church').classList.contains('hidden') && $('qrView').classList.contains('hidden')) ($('menu').classList.contains('hidden') ? openMenu() : closeMenu()); });
applySet();
// ---------- enemies ----------
const police = [];        // every patrol car spawned this run (c.police is false once Santa has stolen it)
let bustT = 0, safeT = 0, sirenT = 0;
// stars follow the crimes committed: theft 1, dragging a driver out 1, wrecking a patrol car 2, killing someone 3
const STAR_AT = [3, 8, 16, 28, 44];      // crime points needed for each star: a stolen car is 1, a dead bystander 3, an officer 2 more
const wantedLevel = () => ((game.free || game.won) && !SET.cops ? 0 : STAR_AT.filter((n) => game.crime >= n).length);

function farCorner() {     // a junction out of sight but not far away
  const all = [];
  for (let k = 0; k <= N; k++) for (let l = 0; l <= N; l++) all.push({ x: roadC(k), z: roadC(l) });
  const dist = (p) => Math.hypot(p.x - player.x, p.z - player.z);
  const ok = all.filter((p) => dist(p) > 95 && dist(p) < 165);
  return pick(ok.length ? ok : all.filter((p) => dist(p) > 60));
}
function spawnPolice(kind) {
  const p = farCorner();
  if (kind === 'tank') return spawnTank(p);
  const c = makeCar(p.x, p.z, 0, kind === 'swat' ? 'swat' : 'police', false);
  const crew = kind === 'swat' ? 4 : wantedLevel() >= 2 ? 2 : 1;
  Object.assign(c, { police: true, swat: kind === 'swat', max: kind === 'swat' ? 27 : 30, accel: 21, stuck: 0, rev: 0, node: null, ai: null, lead: police.length % 2 === 1, alive: crew, out: 0 });
  c.bar = [box(c.body, 0.5, 0.2, 0.3, glow(0xff2020), -0.42, c.S.roof + 0.08, -0.1), box(c.body, 0.5, 0.2, 0.3, glow(0x2060ff), 0.42, c.S.roof + 0.08, -0.1)];
  police.push(c);
  return c;
}
// level 5: a tank. It drives like a patrol car, shrugs off small arms and shells Santa from a distance.
function spawnTank(p) {
  const g = new THREE.Group(), body = new THREE.Group(), olive = lam(0x46553a), dark = lam(0x262e20), track = lam(0x141518);
  g.add(body);
  box(body, 3.3, 1.0, 6.6, olive, 0, 1.3, 0); box(body, 3.0, 0.35, 5.4, dark, 0, 1.95, -0.2); box(body, 3.3, 0.5, 1.2, olive, 0, 1.0, 3.2).rotation.x = -0.5;
  for (const sx of [-1, 1]) {
    box(body, 0.85, 1.25, 7.0, track, sx * 1.75, 0.63, 0);
    for (let i = -3; i <= 3; i++) { const w = mesh(body, CYL, dark, sx * 2.2, 0.6, i * 1.0); w.rotation.z = Math.PI / 2; w.scale.set(0.5, 0.08, 0.5); }
  }
  const turret = new THREE.Group();
  mesh(turret, CYL, olive, 0, 0, 0).scale.set(1.45, 0.85, 1.45);
  box(turret, 1.6, 0.6, 1.4, olive, 0, 0, -1.3);
  box(turret, 0.34, 0.34, 4.4, dark, 0, 0.05, 3.0); box(turret, 0.5, 0.5, 0.7, dark, 0, 0.05, 5.2);
  box(turret, 0.5, 0.3, 0.5, dark, 0.6, 0.55, -0.2);
  turret.position.y = 2.5;
  body.add(turret);
  g.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  scene.add(g);
  const c = { mesh: g, body, door: new THREE.Group(), doorA: 0, wheels: [], S: { seatZ: 0, seatY: 0, roof: 3 }, x: p.x, z: p.z, h: 0, vx: 0, vz: 0, home: { x: p.x, z: p.z, h: 0 },
    occupied: false, driver: null, stolen: false, max: 12, accel: 9, police: true, tank: true, armor: 0.08, turret, fireT: 4, stuck: 0, rev: 0, node: null, ai: null, lead: false, alive: 0, out: 0,
    bar: [{ visible: true }, { visible: true }] };
  cars.push(c); police.push(c);
  return c;
}
// drives along the street grid towards the player, then straight at them when close
const drivingOff = () => !!player.car && (wantedLevel() > 1 || Math.hypot(player.car.vx, player.car.vz) > 6);      // at one star a parked Santa is still worth walking up to
function policeAI(c, dt) {
  const gx = game.seen.x, gz = game.seen.z;             // where Santa is, or was last seen
  const d = Math.hypot(gx - c.x, gz - c.z), sp = Math.hypot(c.vx, c.vz);
  const aligned = Math.abs(gx - c.x) < 6 || Math.abs(gz - c.z) < 6;        // on the same street as the target
  const direct = d < 16 || (d < 36 && aligned);         // otherwise stay on the road grid instead of cutting through gardens
  // every other patrol car aims ahead of the player to cut them off
  const lead = c.lead && player.car && game.visible ? 1.4 : 0;
  let tx = gx + (player.car ? player.car.vx : 0) * lead, tz = gz + (player.car ? player.car.vz : 0) * lead;
  if (!direct) {
    if (!c.node || Math.hypot(c.node.x - c.x, c.node.z - c.z) < 5) {
      const snap = (v) => roadC(clamp(Math.round((v + HALF - ROAD / 2) / PITCH), 0, N));
      const cx = snap(c.x), cz = snap(c.z);
      if (Math.hypot(cx - c.x, cz - c.z) > 7) c.node = { x: cx, z: cz };
      else {
        let bd = 1e9;
        for (const [ox, oz] of [[PITCH, 0], [-PITCH, 0], [0, PITCH], [0, -PITCH]]) {
          const nx = cx + ox, nz = cz + oz;
          if (Math.abs(nx) > HALF || Math.abs(nz) > HALF || edgeShut(cx, cz, nx, nz)) continue;
          const nd = Math.hypot(gx - nx, gz - nz);
          if (nd < bd) { bd = nd; c.node = { x: nx, z: nz }; }
        }
      }
    }
    tx = c.node.x; tz = c.node.z;
  } else c.node = null;
  let diff = Math.atan2(tx - c.x, tz - c.z) - c.h;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  const stop = { thr: sp > 2 ? -1 : 0, steer: 0 };
  if (!game.visible && d < 12) { c.ai = stop; return; }                              // reached the last known position: wait there
  const gentle = wantedLevel() <= 1 && game.visible;                                 // one star: no ramming - pull up short and let the crew walk over
  if (gentle && d < 22) { c.ai = stop; return; }
  if (!player.car && game.visible && d < (aligned ? 13 : 34)) { c.ai = stop; return; }   // Santa is on foot nearby: pull up so the crew can get out
  c.stuck = sp < 1.5 && d > 6 ? c.stuck + dt : 0;
  if (c.stuck > 1.2) { c.rev = 1.0; c.stuck = 0; }
  if (c.rev > 0) { c.rev -= dt; c.ai = { thr: -1, steer: -Math.sign(diff) }; return; }
  const corner = c.node && Math.hypot(c.node.x - c.x, c.node.z - c.z) < 24 && sp > 10;   // brake properly before turning at a junction
  const boxIn = d < 11 && sp > 5;                    // close: brake and box the player in
  const ease = gentle && d < 50 && sp > 11;          // and come in slowly enough to stop in time
  c.ai = { thr: corner || boxIn || ease ? -1 : Math.abs(diff) > 1.3 ? 0.35 : d < 11 ? 0.5 : 1, steer: clamp(diff * 2.5, -1, 1) };
}
function busted() {
  const arrest = officers.filter((o) => !o.dead).sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z))[0];
  if (arrest) { officers.splice(officers.indexOf(arrest), 1); arrest.car.out--; }

  santa.userData.frozen = false;
  if (player.climb) { Object.assign(player, { x: player.climb.sx ?? player.x, z: player.climb.sz ?? player.z, y: 0, climb: null, roof: null }); }      // dragged off the wall
  const dist = (c) => Math.hypot(c.x - player.x, c.z - player.z);
  const pc = police.filter((c) => c.police).sort((a, b) => dist(a) - dist(b))[0];
  game.mode = 'busted';
  if (engGain) engGain.gain.value = 0;
  if (player.car) {                       // dragged out of the stolen car
    const c = player.car;
    player.car = null;
    c.vx = c.vz = 0;
    const p = carPoint(c, -2.4, c.S.seatZ - 0.4);
    player.x = p.x; player.z = p.z; player.h = c.h + Math.PI / 2;
    resolve(player, 0.5);
    c.doorA = DOOR_OPEN; c.holdDoor = true;
  }
  santa.scale.setScalar(1);
  const cop = arrest ? arrest.fig : makeFigure(0x1f2a4a, false);
  const s = carPoint(pc, -2.0, pc.S.seatZ);
  Object.assign(pc, { holdDoor: true, doorA: DOOR_OPEN, vx: 0, vz: 0 });
  if (arrest) { s.x = arrest.x; s.z = arrest.z; }
  game.bust = { t: 0, cop, x: s.x, z: s.z, h: pc.h, sh: player.h, down: 0, cuffed: false, clicked: false, done: false, pc };
  clearTimeout(toastTimer); $('toast').className = '';
  $('lights').classList.add('on');
  sfx.doorOpen(); sfx.no(); game.shake = 0.5;
}
// hands up -> the officer runs over from the patrol car -> Santa is shoved face down and cuffed
function updateEscort(b) {
  const dt = game.realDt ?? 0.016, pc = b.pc, e = b.esc;
  e.t += dt;
  const walk = (o, t, v) => { const dx = t.x - o.x, dz = t.z - o.z, d = Math.hypot(dx, dz); if (d < 0.15) return true; const st = Math.min(d, v * dt); o.x += (dx / d) * st; o.z += (dz / d) * st; o.h = angleLerp(o.h, Math.atan2(dx, dz), 1 - Math.exp(-9 * dt)); return false; };
  const sw = Math.sin(e.t * 9) * 0.55;
  if (e.stage === 0) {                        // hauled back onto his feet
    e.up = Math.min(1, e.up + dt / 0.8);
    const k = 1 - smooth(e.up);
    santa.position.set(player.x, 0.3 * k, player.z); santa.rotation.set(k * Math.PI / 2, e.s.h, 0); pose(santa, 0, 0.9, 0.9);
    b.cop.position.set(e.c.x, 0, e.c.z); b.cop.rotation.set(k * 0.55, e.c.h, 0); pose(b.cop, 0, -1.4 * k - 0.2, -1.4 * k - 0.2);
    if (e.up >= 1) e.stage = 1;
    return;
  }
  if (e.stage === 1) {                        // walked to the car, head down, the officer a step behind with a hand on him
    if (walk(e.s, e.way[0], e.v)) { e.way.shift(); if (!e.way.length) { e.stage = 2; e.t2 = 0; b.inCar = true; pc.holdDoor = false; sfx.doorShut(); } }
    walk(e.c, { x: e.s.x - Math.sin(e.s.h) * 0.85, z: e.s.z - Math.cos(e.s.h) * 0.85 }, e.v * 1.15);
    e.c.h = angleLerp(e.c.h, e.s.h, 1 - Math.exp(-6 * dt));
    player.x = e.s.x; player.z = e.s.z;
    santa.position.set(e.s.x, Math.abs(sw) * 0.05, e.s.z); santa.rotation.set(0.28, e.s.h, 0); pose(santa, sw, 0.9, 0.9);
    b.cop.position.set(e.c.x, Math.abs(sw) * 0.05, e.c.z); b.cop.rotation.set(0, e.c.h, 0); pose(b.cop, -sw, -1.25, sw);
    return;
  }
  if (e.stage === 2) {                        // the officer gets in behind the wheel
    const at = walk(e.c, e.seat, 3.2);
    b.cop.position.set(e.c.x, 0, e.c.z); b.cop.rotation.set(0, e.c.h, 0); pose(b.cop, at ? 0 : sw, at ? 0 : sw, at ? 0 : -sw);
    e.t2 += dt;
    if (at || e.t2 > 3) { b.cop.visible = false; e.stage = 3; e.t2 = 0; sfx.doorShut(); }
    return;
  }
  e.t2 += dt;
  if (e.t2 > 0.5 && e.t2 < 9) b.drive = true; else b.drive = false;      // and off to the station
}
function updateBust(dt) {
  const b = game.bust;
  if (b.esc) { updateEscort(b); return; }
  b.t += dt;
  // the officer ends up kneeling beside Santa's back, facing across him
  const tx = player.x + Math.sin(b.sh) * 0.9 + Math.cos(b.sh) * 1.0, tz = player.z + Math.cos(b.sh) * 0.9 - Math.sin(b.sh) * 1.0;
  const dx = tx - b.x, dz = tz - b.z, d = Math.hypot(dx, dz);
  let sw = 0;
  if (!b.cuffed && d > 0.2 && b.t < 2.2) {
    const st = Math.min(d, 10 * dt);
    b.x += (dx / d) * st; b.z += (dz / d) * st;
    b.h = Math.atan2(dx, dz);
    sw = Math.sin(b.t * 18) * 0.9;
  } else {
    if (!b.cuffed) { b.cuffed = true; b.rt = 0; b.x = tx; b.z = tz; sfx.thud(); game.shake = 0.45; startSlow('busted', 'BUSTED'); }
    b.h = angleLerp(b.h, b.sh - Math.PI / 2, 1 - Math.exp(-10 * dt));
    b.down = Math.min(1, b.down + dt / 0.35);
  }
  const k = smooth(b.down);
  if (k >= 1 && !b.clicked) { b.clicked = true; note(2100, 0, 0.05, 'square', 0.08); note(1700, 0.12, 0.06, 'square', 0.08); }
  const tremble = b.cuffed ? 0 : Math.sin(b.t * 40) * 0.06;
  santa.position.set(player.x, 0.3 * k, player.z);
  santa.rotation.set(k * Math.PI / 2, b.sh, 0);
  pose(santa, 0, -3.0 + tremble + k * 3.9, -3.0 - tremble + k * 3.9);          // hands up, then pinned behind the back
  b.cop.position.set(b.x, sw ? Math.abs(Math.sin(b.t * 18)) * 0.12 : 0, b.z);
  b.cop.rotation.set(k * 0.55, b.h, 0);
  pose(b.cop, sw, sw ? -sw : -1.4 * k - 0.2, sw ? sw : -1.4 * k - 0.2);
  player.h += dt * 0.35;                                                       // the camera circles the scene
  if (b.cuffed) b.rt += game.realDt ?? dt;
  if (b.cuffed && b.rt > 3.4 && !b.done) {
    b.done = true; finish(true);
    const pc = b.pc, cs = Math.cos(pc.h), sn = Math.sin(pc.h), dx = player.x - pc.x, dz = player.z - pc.z, lx = cs * dx - sn * dz, lz = sn * dx + cs * dz;
    const end = lz > 0 ? 3.9 : -3.9, way = [];
    if (lx > 1 && Math.abs(lz) < 3.4) way.push(carPoint(pc, 1.9, end));          // on the far side: round the end of the car, not through it
    if (lx > -1) way.push(carPoint(pc, -1.9, end));
    way.push(carPoint(pc, -1.5, pc.S.seatZ - 1.0));
    let len = 0, q = { x: player.x, z: player.z };
    for (const w of way) { len += Math.hypot(w.x - q.x, w.z - q.z); q = w; }
    b.esc = { t: 0, t2: 0, stage: 0, up: 0, way, v: Math.max(2.4, len / 6), s: { x: player.x, z: player.z, h: b.sh }, c: { x: b.x, z: b.z, h: b.h }, seat: carPoint(pc, -1.5, pc.S.seatZ) };
  }
}
const officers = [];       // police on foot: they get out of the patrol car, chase Santa, arrest him or shoot
const shells = [];         // tank shells in flight
let heli = null, heliT = 6;
const ARREST_TIME = 0.35;  // an officer on foot who gets a hand on Santa has him almost at once
const LEVEL_NEWS = ['', '通報された', '警官が発砲を始めた', 'ヘリコプター出動', 'SWAT 出動', '戦車出動'];

// Santa takes a hit: on foot it costs health, in a car it damages the car instead
function hurt(n) {
  if (game.mode !== 'play') return;
  if (player.car) { addDamage(player.car, n / 14); n *= 0.3; }      // the car takes most of it, but rounds still come through the glass
  if (game.armor > 0) { const a = Math.min(game.armor, n); game.armor -= a; n -= a; if (game.armor <= 0) play('crash', 0.25, 1.6); }      // the vest takes it first, until it is shot to pieces
  game.hp -= n; game.hitT = 0; game.hurtA = n > 0 ? 0.8 : 0.25;
  game.shake = Math.max(game.shake, 0.25);
  note(120, 0, 0.12, 'sawtooth', 0.12, -60);
  if (game.hp > 0) { if (Math.random() < 0.6) grunt(1 + Math.floor(Math.random() * 6)); if (game.hp < 35) santaSays('bleeding', 0.3); else santaSays('shot', 0.12); return; }
  gruntQuiet = 0; grunt(9);
  game.hp = 0; game.mode = 'dead';
  game.death = { t: 0, rt: 0, done: false };
  startSlow('wasted', 'WASTED');
  player.climb = null;
  santa.userData.frozen = false; santa.rotation.set(0, player.h, 0);
  act(santa, 'Death');
  if (engGain) engGain.gain.value = 0;
}
function updateDeath(dt) {
  const d = game.death;
  d.t += dt;
  santa.position.set(player.x, player.y, player.z);
  player.h += dt * 0.25;                         // the camera drifts round the body
  d.rt += game.realDt ?? dt;
  if (d.rt > 3.6 && !d.done) { d.done = true; finish('shot'); }
}
// one round fired at Santa from (x, y, z): the chance to hit falls with distance and with how fast he is moving
function enemyShot(x, y, z, dmg, acc) {
  const d = Math.hypot(player.x - x, player.z - z);
  const speed = player.car ? Math.hypot(player.car.vx, player.car.vz) : keys.up ? 8.5 : 0;
  const hit = Math.random() < clamp(acc * (1 - d / 95) * (1 - speed / 55), 0.03, 0.9);
  const to = new THREE.Vector3(player.x + (hit ? 0 : rand(-3, 3)), player.y + (hit ? 1.1 : rand(0, 2.5)), player.z + (hit ? 0 : rand(-3, 3)));
  const m = box(scene, 0.06, 0.06, Math.hypot(to.x - x, to.y - y, to.z - z), glow(0xfff0a0), (x + to.x) / 2, (y + to.y) / 2, (z + to.z) / 2);
  m.lookAt(to);
  tracers.push({ m, t: 0 });
  play('shot_pistol', 0.5 * farVol(x, z, 90), rand(0.95, 1.1));
  if (hit) hurt(dmg);
}
function deployOfficers(c) {
  for (let i = 0; i < c.alive; i++) {
    const p = carPoint(c, -2.0 - (i % 2) * 1.2, c.S.seatZ - Math.floor(i / 2) * 1.6), fig = makeFigure(c.swat ? 0x101010 : 0x1f2a4a, false);
    const o = { fig, x: p.x, z: p.z, h: c.h, car: c, dead: false, cop: true, swat: c.swat, hp: c.swat ? 3 : 1, shootT: rand(0.4, 1.2) };
    resolve(o, 0.5);
    fig.position.set(o.x, 0, o.z);
    officers.push(o);
  }
  c.out = c.alive; c.deployT = 0; c.doorA = DOOR_OPEN;
  sfx.doorOpen();
}
const rings = [];
function ringFx(x, y, z, color, size = 6) {          // a ring of light spreading out along the ground
  const m = mesh(scene, new THREE.RingGeometry(0.82, 1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }), x, y, z);
  m.rotation.x = -Math.PI / 2;
  rings.push({ m, t: 0, size });
}
function fireworks(x, y, z) {                         // a burst of coloured sparks, as over a house that has had its present
  const n = 110, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), vel = [], c3 = new THREE.Color();
  for (let i = 0; i < n; i++) {
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    const a = rand(0, 6.28), e = rand(-0.6, 1.5), v = rand(6, 15);
    vel.push(Math.cos(a) * Math.cos(e) * v, Math.sin(e) * v + 4, Math.sin(a) * Math.cos(e) * v);
    c3.set(pick(BULB_COLORS)); col[i * 3] = c3.r; col[i * 3 + 1] = c3.g; col[i * 3 + 2] = c3.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.1, map: TEX.dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  pts.frustumCulled = false;
  scene.add(pts);
  bursts.push({ pts, vel, t: 0 });
}
const pop = (id) => { const el = $(id); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); };
const fires = [], debris = [];     // things left burning, and bits flung out of explosions
function wreckage(x, y, z, n) {
  for (let i = 0; i < n; i++) {
    const m = box(scene, rand(0.2, 0.7), rand(0.1, 0.3), rand(0.2, 0.9), lam(0x1a1a1e), x, y, z), a = rand(0, 6.28), v = rand(4, 13);
    debris.push({ m, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: rand(5, 13), t: 0 });
  }
}
function updateFires(dt) {
  for (let i = fires.length - 1; i >= 0; i--) {
    const f = fires[i];
    f.t += dt;
    if (f.again && f.t > f.again) { f.again = 0; explode(f.x + rand(-2, 2), f.z + rand(-2, 2)); }      // fuel goes up a moment later
    if (Math.random() < dt * 30) puff(f.x + rand(-1.2, 1.2), 0.6, f.z + rand(-1.2, 1.2), 1, rand(0.35, 0.7), 0.1, rand(2, 5), 0.6);
    if (Math.random() < dt * 14) puff(f.x + rand(-1, 1), 1.5, f.z + rand(-1, 1), 0.08, 0.08, 0.08, rand(2, 4), 1.6);
    if (f.t > f.life) fires.splice(i, 1);
  }
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.t += dt; d.vy -= 24 * dt;
    d.m.position.x += d.vx * dt; d.m.position.y += d.vy * dt; d.m.position.z += d.vz * dt;
    d.m.rotation.x += dt * 9; d.m.rotation.z += dt * 7;
    if (d.m.position.y < 0.1) { d.m.position.y = 0.1; d.vx *= 0.6; d.vz *= 0.6; d.vy = Math.abs(d.vy) * 0.3; if (d.t > 2.5) { d.vx = d.vz = d.vy = 0; } }
    if (d.t > 20) { scene.remove(d.m); debris.splice(i, 1); }
  }
}
function makeHeli() {
  const g = new THREE.Group(), dark = lam(0x18203a), glass = lam(0x5a7fb5), grey = lam(0x2a2f3a);
  mesh(g, BALL, dark, 0, 0, 0).scale.set(1.3, 1.15, 2.5);
  mesh(g, BALL, glass, 0, 0.12, 1.25).scale.set(1.02, 0.82, 1.25);
  box(g, 0.32, 0.32, 4.4, dark, 0, 0.3, -3.7); box(g, 0.1, 1.3, 0.8, dark, 0, 0.9, -5.7); box(g, 1.6, 0.08, 0.5, dark, 0, 0.4, -5.6);
  const rotor = new THREE.Group();
  box(rotor, 9.5, 0.06, 0.42, grey, 0, 0, 0); box(rotor, 0.42, 0.06, 9.5, grey, 0, 0, 0);
  rotor.position.y = 1.45; g.add(rotor); box(g, 0.2, 0.5, 0.2, grey, 0, 1.2, 0);
  const tail = new THREE.Group();
  box(tail, 0.06, 1.9, 0.18, grey, 0, 0, 0); tail.position.set(0.24, 0.9, -5.7); g.add(tail);
  for (const sx of [-1, 1]) { box(g, 0.12, 0.12, 3.4, grey, sx * 1.05, -1.45, 0.2); for (const z of [-0.7, 1.1]) box(g, 0.08, 0.6, 0.08, grey, sx * 0.85, -1.1, z); }
  box(g, 0.25, 0.18, 0.25, glow(0xff2020), 0, -1.0, -1.2); box(g, 0.4, 0.3, 0.4, glow(0xdfeaff), 0, -0.9, 1.6);
  scene.add(g);
  const spot = new THREE.SpotLight(0xd8e6ff, 5, 70, 0.2, 0.7, 0.5);       // a pale pool of light, not a floodlight
  scene.add(spot, spot.target);
  const p = farCorner();
  return { g, rotor, tail, spot, x: p.x, z: p.z, y: 24, hp: 26, a: rand(0, 6.28), burst: 0, pause: 2, shotT: 0, chop: 0, dead: false, vy: 0 };
}
function updateHeli(dt, lvl) {
  if (!heli) {
    if (lvl >= 3 && (heliT -= dt) <= 0) heli = makeHeli();
    return;
  }
  const h = heli;
  if (heliGain) heliGain.gain.value = h.dead ? 0.25 : 0.15 + 0.6 * farVol(h.x, h.z, 110);
  h.rotor.rotation.y += dt * 32; h.tail.rotation.x += dt * 40;
  if (h.dead) {                                  // shot down: spins into the ground and blows up
    h.vy -= 14 * dt; h.y += h.vy * dt; h.g.rotation.y += dt * 5; h.g.rotation.z = 0.5;
    puff(h.x, h.y, h.z, 0.1, 0.1, 0.1, 2, 1.2); puff(h.x + rand(-1, 1), h.y, h.z + rand(-1, 1), 1, rand(0.4, 0.7), 0.1, rand(2, 5), 0.5);
    if (h.y <= 1.5) {
      if (heliGain) heliGain.gain.value = 0;
      explode(h.x, h.z);
      scene.remove(h.spot, h.spot.target);
      h.g.position.set(h.x, 0.9, h.z); h.g.rotation.set(0.2, h.g.rotation.y, 1.1);          // the hulk stays where it fell, burning
      h.g.traverse((o) => { if (o.isMesh) o.material = lam(0x151517); });
      h.rotor.rotation.x = 0.5;
      fires.push({ x: h.x, z: h.z, t: 0, life: 14, again: 0.7, junk: h.g });
      wreckage(h.x, 1.5, h.z, 14);
      heli = null; heliT = 30;
      return;
    }
  } else {
    if (h.hp <= 0) { h.dead = true; game.crime += 4; toast('ヘリコプター撃墜', 'good'); h.spot.intensity = 0; return; }
    h.a += dt * 0.45;                              // circles Santa, keeping its distance
    const tx = player.x + Math.cos(h.a) * 17, tz = player.z + Math.sin(h.a) * 17, dx = tx - h.x, dz = tz - h.z, d = Math.hypot(dx, dz), v = Math.min(d * 1.5, 26);
    if (d > 0.01) { h.x += (dx / d) * v * dt; h.z += (dz / d) * v * dt; }
    h.y += (24 + player.y * 0.5 + Math.sin(game.clock * 0.8) * 1.2 - h.y) * Math.min(1, dt * 2);
    h.g.rotation.set(0.12, Math.atan2(player.x - h.x, player.z - h.z), 0);
    h.spot.position.set(h.x, h.y - 1, h.z);
    h.spot.target.position.set(player.x, player.y, player.z);
    if (h.burst > 0) {                             // bursts from the door gun
      h.burst -= dt;
      if ((h.shotT -= dt) <= 0) { h.shotT = 0.16; enemyShot(h.x, h.y - 1, h.z, 5, 0.34); }
      if (h.burst <= 0) h.pause = rand(1.8, 2.8);
    } else if ((h.pause -= dt) <= 0) h.burst = 1.1;
  }
  h.g.position.set(h.x, h.y, h.z);
}
function updateEnemies(dt, playing, speed) {
  // health: a red flash when hit, slow recovery once nobody has hit Santa for a while
  game.hurtA = Math.max(0, game.hurtA - dt * 1.6);
  $('hurt').style.opacity = game.hurtA;
  $('hpbar').style.width = game.hp + '%';
  $('hp').classList.toggle('low', game.hp < 35);
  $('armor').style.display = game.armor > 0 ? 'block' : 'none'; $('armorbar').style.width = game.armor + '%';
  for (let i = shells.length - 1; i >= 0; i--) {   // tank shells keep flying even after the game ends
    const sh = shells[i];
    sh.t += dt / sh.T;
    sh.m.position.lerpVectors(sh.from, sh.to, Math.min(1, sh.t));
    puff(sh.m.position.x, sh.m.position.y, sh.m.position.z, 0.5, 0.5, 0.5, 0.4, 0.3);
    if (sh.t >= 1) { explode(sh.to.x, sh.to.z); scene.remove(sh.m); shells.splice(i, 1); }
  }
  if (!playing) return;
  safeT -= dt;
  game.hitT += dt;
  if (game.hitT > 6) game.hp = Math.min(100, game.hp + 7 * dt);
  const active = police.filter((c) => c.police);
  if (police.length - active.length > 5) {          // tow away the oldest wreck
    const old = police.find((c) => !c.police && c !== player.car && !c.out);
    if (old) { scene.remove(old.mesh); police.splice(police.indexOf(old), 1); cars.splice(cars.indexOf(old), 1); }
  }
  // each star brings something new: 1 patrol cars, 2 they open fire, 3 helicopter, 4 SWAT, 5 tank
  const lvl = wantedLevel();
  if (lvl > game.lastLevel) { santaSays('cops', 0.35); game.lastLevel = lvl; game.calmT = 0; if (!game.visible) Object.assign(game.seen, { x: player.x, z: player.z }); }
  game.visible = (heli && !heli.dead) || active.some((c) => !(c.disabled > 0) && Math.hypot(c.x - player.x, c.z - player.z) < 80)
    || officers.some((o) => !o.dead && Math.hypot(o.x - player.x, o.z - player.z) < 60);
  if (game.visible || !lvl) { game.seen.x = player.x; game.seen.z = player.z; game.calmT = 0; }
  else if (!active.length) game.calmT = 0;            // nobody has arrived yet: the call still stands
  else if ((game.calmT += dt) > 16) {                 // lost them: one star less, and the furthest car is called off
    game.crime = lvl > 1 ? STAR_AT[lvl - 2] : 0; game.lastLevel = lvl - 1; game.calmT = 0;
    const far = active.filter((c) => !c.out).sort((a, b) => Math.hypot(b.x - player.x, b.z - player.z) - Math.hypot(a.x - player.x, a.z - player.z))[0];
    if (far) { scene.remove(far.mesh); police.splice(police.indexOf(far), 1); cars.splice(cars.indexOf(far), 1); }
  }
  $('stars').classList.toggle('cool', lvl > 0 && !game.visible);
  if (active.length < lvl) {
    game.copT += dt;
    if (game.copT > (police.length ? 8 : 15)) {
      game.copT = 0;
      spawnPolice(lvl >= 5 && !active.some((c) => c.tank) ? 'tank' : lvl >= 4 && !active.some((c) => c.swat) ? 'swat' : 'police');
      toast('パトカー接近', 'bad');
    }
  } else game.copT = 0;
  updateHeli(dt, lvl);
  updateFires(dt);
  for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.t += dt / 0.55; r.m.scale.setScalar(1 + r.t * r.size); r.m.material.opacity = Math.max(0, 0.9 * (1 - r.t)); if (r.t >= 1) { scene.remove(r.m); rings.splice(i, 1); } }
  for (const st of stains) if (st.t < 3) { st.t += dt; st.m.scale.setScalar(Math.min(1, st.t / 3) * st.r + 0.02); }
  let near = false;
  for (const c of active) {
    const dx = player.x - c.x, dz = player.z - c.z, d = Math.hypot(dx, dz);
    if (d < 75) near = true;
    c.bar[0].visible = Math.floor(game.clock * 6) % 2 === 0; c.bar[1].visible = !c.bar[0].visible;
    if (c.tank) {                                   // turret tracks Santa; a shell every few seconds
      c.turret.rotation.y = Math.atan2(dx, dz) - c.h;
      if ((c.fireT -= dt) <= 0 && d < 85 && d > 8) {
        c.fireT = 4.2;
        const from = new THREE.Vector3(c.x + (dx / d) * 5.5, 2.6, c.z + (dz / d) * 5.5), m = mesh(scene, BALL, lam(0x23262c), from.x, from.y, from.z);
        m.scale.setScalar(0.3);
        shells.push({ m, from, to: new THREE.Vector3(player.x, player.y + 0.5, player.z), t: 0, T: Math.max(0.45, d / 55) });
        for (let i = 0; i < 8; i++) puff(from.x, from.y, from.z, 1, 0.7, 0.3, rand(0.5, 3), 0.25);
        play('cannon', 0.4 + 0.6 * farVol(c.x, c.z, 90), 0.8); if (d < 50) game.shake = Math.max(game.shake, 0.3);
      }
      continue;
    }
    // from two stars up, the crew shoot from the moving car
    if (lvl >= 2 && !c.out && !(c.disabled > 0) && d < 32 && (c.shootT = (c.shootT ?? 1) - dt) <= 0) { c.shootT = rand(0.9, 1.7); enemyShot(c.x, 1.2, c.z, 6, 0.32); }
    // once the car has pulled up next to Santa on foot, the crew climb out
    if (!c.out && c.alive > 0 && !drivingOff() && game.visible && !(c.disabled > 0) && !c.wreck && d < 37 && Math.hypot(c.vx, c.vz) < 5) {
      c.deployT = (c.deployT || 0) + dt;
      if (c.deployT > 1.3) deployOfficers(c);
    } else if (!c.out) c.deployT = 0;
  }
  let held = false;
  for (let i = officers.length - 1; i >= 0; i--) {
    const o = officers[i];
    if (o.dead) { flyBody(o, dt); continue; }
    const c = o.car, armed = lvl >= 2 || o.swat;
    const back = drivingOff() || !c.police || c.wreck || Math.hypot(player.x - o.x, player.z - o.z) > 60;   // give up and return to the car
    const dx = (back ? c.x : player.x) - o.x, dz = (back ? c.z : player.z) - o.z, d = Math.hypot(dx, dz);
    o.h = Math.atan2(dx, dz);
    o.stun = Math.max(0, (o.stun || 0) - dt);
    let aimX = player.x, aimZ = player.z, moving = d > (armed && !back ? (o.swat ? 13 : 10) : 1.5);             // armed officers stop short and fire
    if (armed && !back && !c.wreck && d > 7 && Math.hypot(c.x - o.x, c.z - o.z) < 26) {       // armed and near their car: get behind it and shoot from cover
      const cd = Math.hypot(c.x - player.x, c.z - player.z) || 1, px = c.x + ((c.x - player.x) / cd) * 2.6, pz = c.z + ((c.z - player.z) / cd) * 2.6;
      const gap = Math.hypot(px - o.x, pz - o.z);
      moving = gap > 1.0;
      if (moving) o.h = Math.atan2(px - o.x, pz - o.z);
    }
    if (o.stun > 0) moving = false;
    if (back && d < 2.8) {
      if (c.police && !c.wreck) { scene.remove(o.fig); officers.splice(i, 1); c.out--; c.doorA = DOOR_OPEN; continue; }
      moving = false;
    }
    if (moving) { const v = o.swat ? 7.2 : 6.4; o.x += Math.sin(o.h) * v * dt; o.z += Math.cos(o.h) * v * dt; resolve(o, 0.5); }
    else if (!back && !armed && !player.roof && !(player.climb && player.y > 1.2)) held = true;
    if (!moving && !back) o.h = Math.atan2(aimX - o.x, aimZ - o.z);          // square up to Santa when standing
    if (armed && !back && !o.stun && d < 40 && (o.shootT -= dt) <= 0) {
      o.shootT = o.swat ? rand(0.22, 0.4) : rand(0.9, 1.5);
      enemyShot(o.x, 1.3, o.z, o.swat ? 7 : 9, o.swat ? 0.5 : 0.4);
    }
    o.fig.userData.gun = armed && !back ? 2 : 0;
    o.fig.position.set(o.x, 0, o.z);
    o.fig.rotation.set(0, o.h, 0);
    pose(o.fig, moving ? 1 : 0, moving ? -0.5 : armed ? 0 : -1.4, moving ? 0.5 : armed ? 0 : -1.4);
  }
  // an unarmed officer has to keep hold of Santa for a moment; breaking away, or shooting him, stops the arrest
  if (held && safeT <= 0 && !player.anim && !(player.car && player.car.heli && player.car.alt > 2)) { bustT += dt; if (bustT > ARREST_TIME) busted(); }
  else bustT = Math.max(0, bustT - dt * 1.2);
  sirenT -= dt;
  if (sirenGain) sirenGain.gain.value += ((near ? 0.2 : 0) - sirenGain.gain.value) * Math.min(1, dt * 2.5);
}

// ---------- pedestrians ----------
const peds = [];
const PED_R = 20.4;       // they walk round the blocks on the pavement
const PED_BLOCKS = [];      // more people about where the shops and flats are; nobody walks round the school, its building stands across the old street
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const n = { s: 4, a: 2, p: 3, S: 0 }[PLAN[j][i]] ?? 1; for (let k = 0; k < n; k++) PED_BLOCKS.push([i, j]); }
function spawnPeds() {
  for (const p of peds) scene.remove(p.fig);
  peds.length = 0;
  for (let i = 0; i < (MOBILE ? 18 : 36); i++) {
    const [pi, pj] = pick(PED_BLOCKS);
    const fig = makeFigure(pick([0x3b5f8a, 0x6a4a7a, 0x4a6a4a, 0x8a5a3a, 0x555c6a, 0xa04040, 0xc0a040]), false);
    peds.push({ fig, bx: blockPos(pi), bz: blockPos(pj), s: rand(0, 4), dir: pick([-1, 1]), v: rand(1.6, 2.6), t: rand(0, 9), x: 0, z: 0, h: 0, dead: false });
  }
}
const stains = [];
function blood(x, z) {
  const onRoad = [x, z].some((v) => { for (let k = 0; k <= N; k++) if (Math.abs(v - roadC(k)) < ROAD / 2 - 1.2) return true; return false; });
  const m = mesh(scene, POOL, bloodMat, x + rand(-0.4, 0.4), onRoad ? 0.075 : 0.26, z + rand(-0.4, 0.4));
  m.rotation.x = -Math.PI / 2; m.scale.setScalar(0.02);
  stains.push({ m, t: 0, r: rand(0.16, 0.28) });
  if (stains.length > 40) scene.remove(stains.shift().m);
}
const bloodMat = new THREE.MeshBasicMaterial({ color: 0x4a070c, transparent: true, opacity: 0.85, depthWrite: false });
function killPerson(o, vx, vz, how) {
  if (o.dead) return;
  if (o.hp > 1) { o.hp--; o.stun = 0.45; o.fig.userData.cur = ''; act(o.fig, 'HitRecieve'); return; }          // armoured: takes more than one hit, but staggers
  blood(o.x, o.z); hitCry(o);
  for (let i = 0; i < 5; i++) puff(o.x + rand(-0.3, 0.3), rand(0.9, 1.5), o.z + rand(-0.3, 0.3), 0.55, 0.02, 0.04, rand(0.5, 2.5), 0.3);
  if (o.cop) { const c = o.car; game.crime += 2; c.out--; c.alive--; if (c.alive <= 0) { c.police = false; c.ai = null; } }      // his patrol car is left standing, free to take
  o.dead = true;
  if (how === 'shot') {                 // shot: collapses on the spot
    o.fly = { t: -1 };
    o.fig.userData.frozen = false; o.fig.userData.cur = ''; act(o.fig, 'Death');
  } else {                              // hit by a car or a blast: goes rigid and is thrown
    o.fig.userData.frozen = true;
    o.fly = { vx: vx * 0.9 + rand(-2, 2), vz: vz * 0.9 + rand(-2, 2), vy: rand(7, 11), y: 0.3, t: 0 };
  }
  game.kills++; game.crime += 3;
  alarm(o.x, o.z, 28);
  if (game.mode === 'play') toast('ひき逃げ ×' + game.kills, 'bad');
  sfx.body(); game.shake = Math.max(game.shake, 0.35); if (how !== 'shot' && player.car) santaSays('ranOver', 0.3); else if (how === 'shot') santaLine(Math.hypot(o.x - player.x, o.z - player.z) < 5 && !(bags.s2_killNear && !bags.s2_killNear.length) ? 'killNear' : 'kill', 0.25);      // up close: the red suit hides the blood
}
function flyBody(o, dt) {       // thrown through the air, then left lying in the snow
  const f = o.fly;
  if (f.t < 0) return;
  f.t += dt;
  o.x += f.vx * dt; o.z += f.vz * dt; f.vy -= 26 * dt; f.y += f.vy * dt;
  o.fig.rotation.x += dt * 11;
  if (f.y <= 0.3 && f.vy < 0) {         // landed: lie as a body lies, not as a plank
    f.y = 0; f.t = -1;
    const u = o.fig.userData;
    o.fig.rotation.set(0, o.fig.rotation.y, 0);
    u.frozen = false; u.cur = ''; act(o.fig, 'Death'); u.mixer.update(4); u.frozen = true;
    if (u.rig && !u.rig.death) { u.fall = 1; u.inner.rotation.x = -Math.PI / 2; u.inner.position.y = u.innerY + 0.22; }      // no falling clip: laid down directly
    blood(o.x, o.z);
  }
  o.fig.position.set(o.x, f.y, o.z);
}
function updatePeds(dt, playing, speed) {
  const car = playing && player.car && speed > 7 && !(player.car.heli && player.car.alt > 2.5) && !(player.car.y > 2) ? player.car : null;
  for (const p of peds) {
    if (p.dead) { flyBody(p, dt); continue; }
    if (p.panic > 0) {
      p.panic -= dt;
      if (p.flip) {                // start of the panic: turn round if carrying on would lead towards the danger
        p.flip = false;
        const at = (sv) => { const k2 = Math.floor(sv), f2 = (sv - k2) * 2 - 1, u = [[f2, -1], [1, f2], [-f2, 1], [-1, -f2]][k2]; return Math.hypot(p.bx + u[0] * PED_R - p.src.x, p.bz + u[1] * PED_R - p.src.z); };
        if (at((p.s + p.dir * 0.05 + 4) % 4) < at(p.s)) p.dir = -p.dir;
      }
    }
    if (p.photo && !(p.panic > 0)) continue;          // posing with Santa: the scene moves her
    const near = Math.hypot(p.x - player.x, p.z - player.z);
    if (playing && p.panic > 0 && near < 16 && game.clock > (p.nextCry || 0)) { p.nextCry = game.clock + rand(2.2, 3.8); cry(p); }      // keeps screaming while he is close
    if (playing && !(p.panic > 0) && near < 7 && !player.car && !player.roof && !player.climb) {
      if (wantedLevel() > 0) { p.flip = true; p.src = { x: player.x, z: player.z }; p.panic = 6; cry(p); if (wantedLevel() < 3) santaLine('flee', 0.12); }      // they know the face from the news
      else if (player.weapon && near < 4.5 && !p.seen) { p.seen = true; santaLine('found', 0.12); }      // gun in hand, face to face: "found one"
      else if (!game.home && game.clock > nextChat && game.clock > (p.said || 0)) chat(p);
    }
    const scared = p.panic > 0 || (player.car && speed > 8 && near < 16), m = scared ? 3 : 1;
    p.t += dt * m;
    p.s = (p.s + (p.dir * p.v * m * dt) / (2 * PED_R) + 4) % 4;
    const k = Math.floor(p.s), f = (p.s - k) * 2 - 1;
    const [ux, uz, hd] = [[f, -1, Math.PI / 2], [1, f, 0], [-f, 1, -Math.PI / 2], [-1, -f, Math.PI]][k];
    p.x = p.bx + ux * PED_R; p.z = p.bz + uz * PED_R; p.h = hd + (p.dir < 0 ? Math.PI : 0);
    const sw = Math.sin(p.t * 5) * 0.6;
    pose(p.fig, sw, scared ? -2.8 : -sw, scared ? -2.8 : sw);
    p.fig.position.set(p.x, 0.22, p.z);
    p.fig.rotation.set(0, p.h, 0);
    if (car && Math.hypot(p.x - car.x, p.z - car.z) < 2.5) killPerson(p, car.vx, car.vz);
  }
  if (car) for (const v of victims.concat(officers)) if (!v.dead && v.state !== 'down' && Math.hypot(v.x - car.x, v.z - car.z) < 2.5) killPerson(v, car.vx, car.vz);
}

// ---------- car damage: dents -> smoke -> fire -> explosion ----------
const FX_N = 500, fxPos = new Float32Array(FX_N * 3).fill(-100), fxCol = new Float32Array(FX_N * 3), fxVel = new Float32Array(FX_N * 3), fxLife = new Float32Array(FX_N);
let fxI = 0;
const fxGeo = new THREE.BufferGeometry();
fxGeo.setAttribute('position', new THREE.BufferAttribute(fxPos, 3));
fxGeo.setAttribute('color', new THREE.BufferAttribute(fxCol, 3));
const fx = new THREE.Points(fxGeo, new THREE.PointsMaterial({ size: 1.5, map: TEX.dot, vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false }));
fx.frustumCulled = false;
scene.add(fx);
function puff(x, y, z, r, g, b, up, life) {
  const i = (fxI++ % FX_N) * 3;
  fxPos[i] = x; fxPos[i + 1] = y; fxPos[i + 2] = z;
  fxCol[i] = r; fxCol[i + 1] = g; fxCol[i + 2] = b;
  fxVel[i] = rand(-0.6, 0.6); fxVel[i + 1] = up; fxVel[i + 2] = rand(-0.6, 0.6);
  fxLife[i / 3] = life;
}
const MAX_DAMAGE = 14;       // a car takes roughly a dozen hard crashes before it catches fire
// ---------- cheats: typed during play (the letters avoid every key the game uses), or tapped on the board inside the church ----------
// the codes are not written here: each is known only by its hash (and, for the ones on the board in the church, in a scrambled spelling the board unscrambles)
const codeHash = (s) => { let h = 0x811c9dc5; for (let r = 0; r < 1500; r++) { for (const ch of s + '|noel') { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } h ^= r; } return h >>> 0; };
const unscramble = (s) => s.replace(/[A-Z]/g, (c) => String.fromCharCode((c.charCodeAt(0) - 52) % 26 + 65));
const CHEATS = [['OHYY', 'レヴエルトを元の場所に戻す', cheatLambo, 1524736549, 4], ['OBBZ', '戦車を出す', cheatTank, 859642289, 4], ['UBUBUB', 'ヘリコプターを出す', cheatHeli, 1675901981, 6], ['NZZB', '全ての武器と弾を補充する', cheatAmmo, 3567796689, 4]];
let cheatBuf = '', escAt = 0;
function cheatKey(ch) {
  cheatBuf = (cheatBuf + ch).slice(-16);
  const seen = {};
  for (const c of CHEATS.concat(SECRET)) {
    if (cheatBuf.length < c[4]) continue;
    if ((seen[c[4]] ??= codeHash(cheatBuf.slice(-c[4]))) === c[3]) { cheatBuf = ''; runCheat(c); return; }
  }
}
function cheatSleigh() {
  if (!dropCheat((c) => c.sleigh)) return false;
  const q = cheatSpot(4), g = new THREE.Group(), body = new THREE.Group();
  const s = prop('sleigh', 4.4, 'x'); s.rotation.y = SLEIGH_FACE; body.add(s);
  const bb = new THREE.Box3().setFromObject(MODELS.elk), k = 2.05 / (bb.max.y - bb.min.y), mixers = [];
  const clip = Object.keys(CLIPS_ELK).find((n) => /gallop|run/i.test(n)) || Object.keys(CLIPS_ELK).find((n) => /trot|walk/i.test(n)) || Object.keys(CLIPS_ELK)[0];
  for (const [x, z] of [[-0.8, 3.6], [0.8, 3.6], [-0.8, 6.0], [0.8, 6.0]]) {
    const m = cloneSkinned(MODELS.elk); m.scale.setScalar(k); m.position.set(x, -bb.min.y * k, z);
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    body.add(m);
    const mx = new THREE.AnimationMixer(m), a = mx.clipAction(CLIPS_ELK[clip]); a.play(); a.time = x + z; mixers.push(mx);
  }
  for (const x of [-0.8, 0.8]) box(body, 0.04, 0.04, 5.2, lam(0x5a3a1c), x, 1.25, 3.6);      // the traces
  s.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.add(body); scene.add(g);
  const c = { mesh: g, body, door: new THREE.Group(), doorA: 0, wheels: [], S: { seatZ: 0, seatY: 0, roof: 2 }, x: q.x, z: q.z, h: player.h, vx: 0, vz: 0, home: { x: q.x, z: q.z, h: 0 },
    occupied: false, driver: null, stolen: true, max: 32, accel: 18, heli: true, sleigh: true, cheat: true, alt: 0, landing: false, mixers, armor: 0.3 };
  g.position.set(q.x, 0, q.z); g.rotation.y = c.h;
  cars.push(c);
  return true;
}
const SLEIGH_FACE = -Math.PI / 2, SLEIGH_SEAT = 0.45;                // which way the sleigh model points
const SECRET = [['', 'ソリで空を飛ぶ', cheatSleigh, 2446200213, 4, true], ['', 'SYSTEMI CO., LTD.', cheatLogo, 3960193857, 7, true]];      // not on the board in the church: the code on its back wall leads here
// the company's name typed in: a rocket goes up beyond the houses and opens into its logo, as wide as the town, with ordinary bursts all round it
const logoShows = [], usedCheats = new Set();
let revInSaid = false;
let logoDots = null;
let logoAt = -1e9;
function cheatLogo() {
  if (performance.now() - logoAt < 180000) return false;      // one show, then nothing for three minutes
  logoAt = performance.now();
  const go = () => {
    const fx = Math.sin(game.camH), fz = Math.cos(game.camH), rx = -fz, rz = fx;
    const show = { cx: player.x + fx * 300, cz: player.z + fz * 300, cy: 45, rx, rz, t: -1.6, W: 62, pts: null, trail: null };
    show.trail = mesh(scene, BALL, glow(0xfff0c0), show.cx, 0, show.cz); show.trail.scale.setScalar(1.6);
    logoShows.push(show);
    play('rocket', 0.5, 0.7);
  };
  if (logoDots) { go(); return true; }
  const im = new Image();
  im.onload = () => {
    // find the logo in the picture, then sample just that part: the dots are kept in units of its height
    const bright = (d, i) => d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] > 380;
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    c.width = 256; c.height = 128; g.drawImage(im, 0, 0, 256, 128);
    let d = g.getImageData(0, 0, 256, 128).data, x0 = 256, x1 = 0, y0 = 128, y1 = 0;
    for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) if (bright(d, y * 256 + x)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    x0 = Math.max(0, x0 - 5); x1 = Math.min(255, x1 + 5); y0 = Math.max(0, y0 - 3); y1 = Math.min(127, y1 + 3);      // thin strokes at the edges are too faint at this size to have been counted
    const k = im.width / 256, asp = (x1 - x0 + 1) / (y1 - y0 + 1), h = 110, w = Math.round(h * asp);
    c.width = w; c.height = h; g.drawImage(im, x0 * k, y0 * k, (x1 - x0 + 1) * k, (y1 - y0 + 1) * k, 0, 0, w, h);
    d = g.getImageData(0, 0, w, h).data; logoDots = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (bright(d, y * w + x)) logoDots.push((x / w - 0.5) * asp, 0.5 - y / h);
    if (game.mode === 'play') go();
  };
  im.src = './assets/ads/si_black.jpg';
  return true;
}
function updateLogoShows(dt) {
  for (let i = logoShows.length - 1; i >= 0; i--) {
    const s = logoShows[i]; s.t += dt;
    if (s.t < 0) {                                  // the rocket climbing
      s.trail.position.y = s.cy * (1 + s.t / 1.6);
      if (Math.random() < dt * 40) puff(s.cx + rand(-1, 1), s.trail.position.y - 2, s.cz + rand(-1, 1), 1, 0.8, 0.4, rand(3, 6), 0.7);
      continue;
    }
    if (!s.pts) {
      scene.remove(s.trail);
      const n = logoDots.length / 2, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) { const gold = Math.random() < 0.25; col[k * 3] = 1; col[k * 3 + 1] = gold ? 0.8 : 1; col[k * 3 + 2] = gold ? 0.35 : 1; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      s.pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 2.4, map: TEX.dot, vertexColors: true, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
      s.pts.frustumCulled = false; scene.add(s.pts);
      play('boom1', 1, 0.6); play('boom2', 0.9, 0.8); game.quake = Math.max(game.quake || 0, 0.8);
      for (let k = 0; k < 10; k++) setTimeout(() => { if (game.mode !== 'play') return; fireworks(s.cx - Math.sin(game.camH) * 120 + s.rx * rand(-110, 110), rand(20, 80), s.cz - Math.cos(game.camH) * 120 + s.rz * rand(-110, 110)); play(k % 2 ? 'boom1' : 'boom2', 0.3, rand(1.4, 2.1)); }, 500 + k * 380);
    }
    const a = s.pts.geometry.attributes.position, e = 1 - Math.pow(1 - Math.min(1, s.t / 0.7), 3), sag = Math.max(0, s.t - 1.5) * 2.2;      // out to its shape fast, hang, then sink
    for (let k = 0, j = 0; k < logoDots.length; k += 2, j += 3) {
      const u = logoDots[k] * s.W * e, v = logoDots[k + 1] * s.W * e;
      a.array[j] = s.cx + s.rx * u; a.array[j + 1] = s.cy + v - sag * (0.6 + ((k * 7) % 10) / 12); a.array[j + 2] = s.cz + s.rz * u;
    }
    a.needsUpdate = true;
    s.pts.material.opacity = 0.5 * (s.t < 3.4 ? 0.8 + 0.2 * Math.sin(s.t * 30) : Math.max(0, 1 - (s.t - 3.4) / 1.6));      // kept low: the dots lie thick and add up
    if (s.t > 5) { scene.remove(s.pts); s.pts.geometry.dispose(); logoShows.splice(i, 1); }
  }
}
function runCheat(c) {
  if (game.mode !== 'play' || !(hasKey || c[5] || game.free) || usedCheats.has(c[2])) return;      // past CONTINUE the codes work for anybody, key or no key
  if (!c[2]()) return;
  if (c[2] === cheatSleigh) santaLine('uber', 1, true);
  if (c[2] !== cheatLogo && c[2] !== cheatAmmo) usedCheats.add(c[2]);      // each of the others is good for one vehicle a night      // the codes mean nothing to anybody who has not been inside the church (the company's name needs no key)
  play('pickup', 0.9); game.shake = Math.max(game.shake, 0.2);
  toast('《CHEAT：' + c[1] + '》', 'say');
}
function cheatSpot(r) {                 // open ground a little ahead of Santa
  const q = { x: player.x + Math.sin(player.h) * 10, z: player.z + Math.cos(player.h) * 10 };
  for (let k = 0; k < 4; k++) resolve(q, r);
  return q;
}
function dropCheat(test) { for (const c of cars.filter((c) => c.cheat && test(c))) { if (c === player.car) return false; scene.remove(c.mesh); cars.splice(cars.indexOf(c), 1); } return true; }
function cheatLambo() {
  const c = cars.find((c) => c.sport);
  if (!c) return false;
  Object.assign(c, { damage: 0, fuse: 0, wreck: false, emit: 0, turbo: 1, boost: false });
  c.body.scale.z = 1; c.body.rotation.x = 0;
  c.mesh.traverse((o) => { if (o.userData.mat) { o.material = o.userData.mat; o.userData.mat = null; } });
  if (c !== player.car) Object.assign(c, { x: c.home.x, z: c.home.z, h: c.home.h, vx: 0, vz: 0, y: 0, vy: 0 });      // if he is sitting in it, it is simply made new where it is
  return true;
}
function cheatTank() {
  if (!dropCheat((c) => c.tank)) return false;
  const c = spawnTank(cheatSpot(4));
  police.splice(police.indexOf(c), 1);
  Object.assign(c, { police: false, cheat: true, stolen: true, h: player.h, fireT: 0, max: 15, accel: 11 });
  return true;
}
// every gun, full: the rifle only for whoever has already fetched it from the water tower this night
function cheatAmmo() {
  const rifle = (sniperBox && sniperBox.taken) || player.arsenal.some((a) => a.type === 'sniper');
  for (const type of Object.keys(WEAPONS)) {
    if (type === 'sniper' && !rifle) continue;
    const have = player.arsenal.find((a) => a.type === type);
    if (have) have.ammo = Math.max(have.ammo, WEAPONS[type].ammo); else player.arsenal.push({ type, ammo: WEAPONS[type].ammo, cd: 0 });
  }
  if (!player.weapon) player.weapon = player.arsenal[0];
  game.infAmmo = true;                     // and from here to the end of the night nothing runs dry
  ringFx(player.x, player.y + 0.15, player.z, 0xffd45e, 6); play('pickup', 0.9); pop('weapon');
  return true;
}
function cheatHeli() {
  if (!dropCheat((c) => c.heli && !c.sleigh)) return false;
  const q = cheatSpot(4), g = new THREE.Group(), body = new THREE.Group(), red = lam(0xb01822), glass = lam(0x5a7fb5), grey = lam(0x2a2f3a), white = lam(0xf2f2f2);
  mesh(body, BALL, red, 0, 0, 0).scale.set(1.3, 1.15, 2.5);
  mesh(body, BALL, glass, 0, 0.12, 1.25).scale.set(1.02, 0.82, 1.25);
  box(body, 1.34, 0.22, 2.6, white, 0, -0.35, -0.2);
  box(body, 0.32, 0.32, 4.4, red, 0, 0.3, -3.7); box(body, 0.1, 1.3, 0.8, white, 0, 0.9, -5.7); box(body, 1.6, 0.08, 0.5, red, 0, 0.4, -5.6);
  const rotor = new THREE.Group();
  box(rotor, 9.5, 0.06, 0.42, grey, 0, 0, 0); box(rotor, 0.42, 0.06, 9.5, grey, 0, 0, 0);
  rotor.position.y = 1.45; body.add(rotor); box(body, 0.2, 0.5, 0.2, grey, 0, 1.2, 0);
  const tail = new THREE.Group();
  box(tail, 0.06, 1.9, 0.18, grey, 0, 0, 0); tail.position.set(0.24, 0.9, -5.7); body.add(tail);
  for (const sx of [-1, 1]) { box(body, 0.12, 0.12, 3.4, grey, sx * 1.05, -1.45, 0.2); for (const z of [-0.7, 1.1]) box(body, 0.08, 0.6, 0.08, grey, sx * 0.85, -1.1, z); }
  body.position.y = 1.55; g.add(body);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(g);
  const c = { mesh: g, body, door: new THREE.Group(), doorA: 0, wheels: [], S: { seatZ: 0.6, seatY: 0, roof: 2.6 }, x: q.x, z: q.z, h: player.h, vx: 0, vz: 0, home: { x: q.x, z: q.z, h: 0 },
    occupied: false, driver: null, stolen: true, max: 32, accel: 18, heli: true, cheat: true, alt: 0, landing: false, rotor, tail, armor: 0.5 };
  g.position.set(q.x, 0, q.z); g.rotation.y = c.h;
  cars.push(c);
  return true;
}
// in the cheat tank: the gun follows the nearest patrol car ahead (or points straight on), and the fire key sends a shell
function tankFire(dt) {
  const c = player.car;
  if (!c || !c.tank || !c.cheat || game.mode !== 'play') return;
  c.fireT = Math.max(0, (c.fireT || 0) - dt);
  let ax = c.x + Math.sin(c.h) * 42, az = c.z + Math.cos(c.h) * 42, bd = 75;
  for (const o of police) {
    if (!o.police || o.wreck) continue;
    const dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz);
    if (d < bd && d > 9 && Math.abs(angleLerp(c.h, Math.atan2(dx, dz), 1) - c.h) < 3 && (dx * Math.sin(c.h) + dz * Math.cos(c.h)) / d > 0.7) { bd = d; ax = o.x; az = o.z; }
  }
  const dx = ax - c.x, dz = az - c.z, d = Math.hypot(dx, dz);
  c.turret.rotation.y = Math.atan2(dx, dz) - c.h;
  if (!keys.fire || c.fireT > 0) return;
  c.fireT = 1.6;
  const from = new THREE.Vector3(c.x + (dx / d) * 5.5, 2.6, c.z + (dz / d) * 5.5), m = mesh(scene, BALL, lam(0x23262c), from.x, from.y, from.z);
  m.scale.setScalar(0.3);
  shells.push({ m, from, to: new THREE.Vector3(ax, 0.5, az), t: 0, T: Math.max(0.4, d / 60) });
  for (let i = 0; i < 8; i++) puff(from.x, from.y, from.z, 1, 0.7, 0.3, rand(0.5, 3), 0.25);
  play('cannon', 1, 0.8); game.shake = Math.max(game.shake, 0.35); game.crime += 1;
}
// ---------- the church: step up to its door and you are inside, where somebody has scratched the cheats behind the altar ----------
let churchArmed = true, hasKey = false, keyMesh = null, keyBeam = null;
try { hasKey = !!localStorage.getItem('santaKey'); } catch (e) {}
// the key to the church: it hangs over the school roof, out of reach of anybody on foot, and whoever lands a car up there keeps it for good
function churchKey(dt) {
  if (!DECK) return;
  if (!keyMesh) {
    keyMesh = new THREE.Group(); const gold = new THREE.MeshBasicMaterial({ color: 0xff9400, fog: false, toneMapped: false });      // its own gold: the morning haze and the bright sky must not wash it out
    mesh(keyMesh, CYL, gold, 0, 0.5, 0).scale.set(0.34, 0.1, 0.34); keyMesh.children[0].rotation.x = Math.PI / 2;
    box(keyMesh, 0.12, 0.95, 0.1, gold, 0, -0.2, 0); box(keyMesh, 0.3, 0.12, 0.1, gold, 0.15, -0.5, 0); box(keyMesh, 0.22, 0.12, 0.1, gold, 0.11, -0.28, 0);
    keyMesh.scale.setScalar(2.6); scene.add(keyMesh);
    keyBeam = mesh(scene, CYL, new THREE.MeshBasicMaterial({ color: 0xffa200, transparent: true, opacity: 0.6, depthWrite: false, fog: false, toneMapped: false }), 0, 0, 0);      // a column of light over it, to be seen from the street
    keyBeam.scale.set(1.5, 34, 1.5); keyBeam.renderOrder = 2;
  }
  const shown = !hasKey && game.mode === 'play';      // there from the start of the night: a locked church with no key anywhere made no sense
  keyMesh.visible = keyBeam.visible = shown;
  if (!shown) return;
  const kx = DECK.x, kz = DECK.z;
  keyMesh.position.set(kx, DECK.y + 3.4 + Math.sin(game.clock * 2) * 0.15, kz); keyMesh.rotation.y += dt * 2;
  keyBeam.position.set(kx, DECK.y + 17, kz); keyBeam.material.opacity = 0.55 + 0.15 * Math.sin(game.clock * 3);
  const c = player.car;
  if (c && (c.sleigh ? Math.hypot(c.x - kx, c.z - kz) < 9 : !c.heli && c.y > DECK.y - 1 && Math.hypot(c.x - kx, c.z - kz) < 6)) {      // off the ramp in a car, or passing over in the sleigh
    hasKey = true; try { localStorage.setItem('santaKey', '1'); } catch (e) {}
    play('pickup', 1); ringFx(kx, DECK.y + 0.1, kz, 0xffd24a, 6); game.shake = Math.max(game.shake, 0.3);
    toast('《教会の鍵を手に入れた》', 'say');
  }
}
function churchCheck() {
  if (!churchDoor || game.mode !== 'play' || player.car || player.anim || player.climb || player.roof) { $('locked').classList.remove('on'); return; }
  const near = Math.abs(player.x - churchDoor.x) < 1.5 && Math.abs(player.z - churchDoor.z) < 1.3;
  $('locked').classList.toggle('on', near && !hasKey);
  if (!near) { if (Math.hypot(player.x - churchDoor.x, player.z - churchDoor.z) > 3.5) churchArmed = true; return; }
  if (!hasKey) { if (churchArmed) { churchArmed = false; sfx.no(); } return; }      // locked: the handle rattles
  if (!churchArmed || wantedLevel() >= 2) return;
  churchArmed = false;
  for (const k in keys) keys[k] = false;
  game.paused = true;
  $('church').classList.remove('hidden');
}
// by the tag on the tree a button offers a closer look (or the Z key): the tag fills the screen until it is put away
function qrCheck() {
  const near = !!qrSpot && game.mode === 'play' && !player.car && !player.roof && !player.anim && Math.hypot(player.x - qrSpot.x, player.z - qrSpot.z) < 3.5;
  $('qrBtn').classList.toggle('on', near);
  return near;
}
function qrView(open) {
  const v = $('qrView');
  if (open === !v.classList.contains('hidden')) return;
  if (open) { if (!qrCheck()) return; $('qrImg').src = qrCanvas.toDataURL(); for (const k in keys) keys[k] = false; }
  v.classList.toggle('hidden', !open);
  game.paused = open;
}
$('qrBtn').addEventListener('click', () => qrView(true));
$('qrView').addEventListener('click', () => qrView(false));
function closeChurch(cheat) {
  if ($('church').classList.contains('hidden')) return;
  $('church').classList.add('hidden');
  game.paused = false;
  if (cheat) runCheat(cheat);
}
$('churchOut').addEventListener('click', () => closeChurch());
{
  const list = $('churchCodes');
  for (const c of CHEATS) {
    const row = document.createElement('button');
    row.innerHTML = '<b>' + unscramble(c[0]) + '</b><span>' + c[1] + '</span>';
    row.addEventListener('click', () => closeChurch(c));
    list.append(row);
  }
}
// pulled up at the petrol station and standing still: after a moment the car is put right again, the bar filling back over about three seconds (not once it is on fire)
let repairT = 0;
function pumpRepair(dt) {
  const c = player.car, el = $('repair');
  for (const q of canopies) {            // under the canopy, on foot or in a car, it goes see-through
    const under = game.mode === 'play' && Math.abs(player.x - q.x) < q.w / 2 + 2.5 && Math.abs(player.z - q.z) < q.d / 2 + 2.5 && !player.roof;
    const k = clamp(q.k + (under ? -1 : 1) * dt * 4, 0.08, 1);
    if (k !== q.k) { q.k = k; for (const m of q.mats) { m.opacity = k; m.depthWrite = k > 0.95; } }
  }
  if (repairDone > 0) { repairDone -= dt; if (repairDone <= 0) el.className = ''; }
  const at = game.mode === 'play' && c && !c.wreck && !(c.fuse > 0) && c.damage > 0 && !(c.heli && c.alt > (c.floor || 0) + 1.5) && pumps.some((q) => !q.dead && Math.hypot(q.x - c.x, q.z - c.z) < 9);      // a thing that flies has to be set down first
  if (!at) { repairT = 0; if (!(repairDone > 0)) el.className = ''; return; }
  repairDone = 0;
  const bar = (MAX_DAMAGE - c.damage) / MAX_DAMAGE;
  $('repairBar').style.width = bar * 100 + '%';
  if (Math.hypot(c.vx, c.vz) > 1.5) { repairT = 0; el.className = 'on'; $('repairText').textContent = '停車で修理'; return; }
  el.className = 'on work'; $('repairText').textContent = '修理中';
  repairT += dt;
  if (repairT < 0.6) return;
  if (repairT - dt < 0.6) play('door_open', 0.6);
  if (Math.floor(repairT / 0.45) !== Math.floor((repairT - dt) / 0.45)) {      // the work shows: rings of green light and sparks round the car
    ringFx(c.x, 0.3, c.z, 0x5cff8a, 4);
    for (let k = 0; k < 6; k++) puff(c.x + rand(-1.6, 1.6), rand(0.4, 1.6), c.z + rand(-1.6, 1.6), 0.5, 1, 0.6, rand(1, 3), 0.3);
    note(520 + bar * 400, 0, 0.06, 'square', 0.04);
  }
  c.damage = Math.max(0, c.damage - (MAX_DAMAGE / 2.6) * dt);
  if (c.damage === 0) {
    play('pickup', 0.9); note(660, 0, 0.1, 'square', 0.07); note(990, 0.09, 0.1, 'square', 0.07); note(1320, 0.18, 0.2, 'square', 0.07);
    ringFx(c.x, 0.3, c.z, 0x5cff8a, 9); ringFx(c.x, 0.3, c.z, 0xffffff, 6);
    for (let k = 0; k < 22; k++) puff(c.x + rand(-2, 2), rand(0.3, 2.2), c.z + rand(-2, 2), 0.6, 1, 0.7, rand(2, 6), 0.5);
    repairT = 0; repairDone = 2.2;
    $('repairBar').style.width = '100%'; el.className = 'on done'; $('repairText').textContent = '修理完了';
    santaLine('fix', 1, true);
  }
}
let repairDone = 0;
function addDamage(c, n) {
  if (c.wreck) return;
  c.damage = (c.damage || 0) + n * (c.armor || 1);
  if (c.damage >= MAX_DAMAGE && !(c.fuse > 0)) {
    c.fuse = 4.5;
    if (c === player.car) toast('車両炎上 — 降りろ', 'bad');
  }
}
function blowUp(c) {
  Object.assign(c, { wreck: true, fuse: 0, vx: 0, vz: 0 });
  const cop = c.police && !(bags.s2_copBoom && !bags.s2_copBoom.length);      // a police car going up has its own remark
  if (c.police) { c.police = false; c.ai = null; game.crime += 2; }
  c.mesh.traverse((o) => { if (o.isMesh && o.material !== GLASS) { o.userData.mat ??= o.material; o.material = lam(0x151517); } });
  explode(c.x, c.z, cop ? 'copBoom' : c.sport && c !== player.car && Math.hypot(c.x - player.x, c.z - player.z) < 40 ? 'revBoom' : 'boom');
  wreckage(c.x, 1.2, c.z, 8); fires.push({ x: c.x, z: c.z, t: 0, life: 10 });
  const d = Math.hypot(player.x - c.x, player.z - c.z);
  if (game.mode === 'play' && (player.car === c || (!player.car && d < 6))) {      // Santa goes up with it
    game.mode = 'dead';
    player.car = null; player.anim = null;
    santa.scale.setScalar(1);
    game.blast = { t: 0, vx: rand(-6, 6), vz: rand(-6, 6), vy: 15, y: 1, done: false };
    startSlow('wasted', 'WASTED');
    clearTimeout(toastTimer); $('toast').className = '';
    if (engGain) engGain.gain.value = 0;
  }
}
function updateBlast(dt) {
  const b = game.blast;
  b.t += dt;
  b.vy -= 24 * dt; b.y += b.vy * dt;
  if (b.y > 0.3) { player.x += b.vx * dt; player.z += b.vz * dt; santa.rotation.x += dt * 12; }
  else { b.y = 0.3; santa.rotation.set(Math.PI / 2, santa.rotation.y, 0); }
  santa.position.set(player.x, b.y, player.z);
  pose(santa, 0.5, -2.5, -2.5);
  b.rt = (b.rt || 0) + (game.realDt ?? dt);
  if (b.rt > 3.6 && !b.done) { b.done = true; finish('burned'); }
}
function updateDamage(dt) {
  for (const c of cars) {
    const d = c.damage || 0;
    if (!d) continue;
    const k = Math.min(d, MAX_DAMAGE);
    c.body.scale.z = 1 - (k / MAX_DAMAGE) * 0.16; c.body.rotation.x = (k / MAX_DAMAGE) * 0.07;       // crumpled nose
    if (d >= MAX_DAMAGE * 0.65 && !c.wreck) c.doorA = Math.max(c.doorA, 0.35);          // door hangs open
    const p = carPoint(c, 0, 1.7), burning = c.fuse > 0;
    c.emit = (c.emit || 0) + dt * (burning ? 45 : c.wreck ? 6 : d >= MAX_DAMAGE * 0.65 ? 18 : d >= MAX_DAMAGE * 0.35 ? 7 : 0);
    while (c.emit >= 1) {
      c.emit--;
      if (burning && Math.random() < 0.6) puff(p.x + rand(-0.6, 0.6), 1.2, p.z + rand(-0.6, 0.6), 1, rand(0.35, 0.7), 0.1, rand(3, 6), 0.5);
      else { const g = d >= MAX_DAMAGE * 0.65 ? rand(0.04, 0.1) : rand(0.22, 0.32); puff(p.x, 1.3, p.z, g, g, g, rand(2, 4), 1.4); }
    }
    if (burning) { c.fuse -= dt; if (c.fuse <= 0) blowUp(c); }
  }
  for (let i = 0; i < FX_N; i++) {
    if (fxLife[i] <= 0) continue;
    fxLife[i] -= dt;
    const k = i * 3;
    if (fxLife[i] <= 0) { fxPos[k + 1] = -100; continue; }
    fxPos[k] += fxVel[k] * dt; fxPos[k + 1] += fxVel[k + 1] * dt; fxPos[k + 2] += fxVel[k + 2] * dt;
  }
  fxGeo.attributes.position.needsUpdate = true; fxGeo.attributes.color.needsUpdate = true;
  const hp = $('carhp'), pc = player.car;
  hp.style.display = pc ? 'block' : 'none';
  if (pc) {
    const d = Math.min(MAX_DAMAGE, pc.damage || 0);
    $('carbar').style.width = (100 * (MAX_DAMAGE - d)) / MAX_DAMAGE + '%';
    $('hplabel').textContent = pc.fuse > 0 ? '炎上 — 爆発まで ' + Math.ceil(pc.fuse) : '';
    hp.classList.toggle('low', d >= MAX_DAMAGE * 0.65);
  }
  const tb = $('turbo'), sp = pc && pc.sport;
  tb.style.display = sp ? 'block' : 'none'; document.body.classList.toggle('sportcar', !!sp); document.body.classList.toggle('incar', !!pc);
  if (sp) { $('turbobar').style.width = 100 * pc.turbo + '%'; tb.classList.toggle('on', pc.boost); }
}

// ---------- weapons ----------
// crates lie around the streets; drive or walk over one to pick it up, F to use it
// rate: seconds between shots (held down), dmg: damage to a car per hit (MAX_DAMAGE sets it on fire),
// pellets/spread: rounds per shot and their scatter in radians, w: how often the crate turns up
const WEAPONS = {
  pistol: { name: 'Glock 17', ammo: 24, rate: 0.26, dmg: 1.2, pellets: 1, spread: 0.015, range: 60, color: 0x9aa4b4, len: 0.42, hz: 260, w: 3 },
  smg: { name: 'Uzi', ammo: 90, rate: 0.06, dmg: 0.7, pellets: 1, spread: 0.05, range: 55, color: 0x5ec8ff, len: 0.62, hz: 210, w: 2 },
  shotgun: { name: 'Remington 870', ammo: 12, rate: 0.7, dmg: 1.4, pellets: 7, spread: 0.13, range: 34, color: 0xe07a3c, len: 0.95, hz: 90, w: 2 },
  ak: { name: 'AK-47', ammo: 60, rate: 0.1, dmg: 1.2, pellets: 1, spread: 0.025, range: 80, color: 0xd8a040, len: 1.0, hz: 150, w: 2 },
  minigun: { name: 'M134 Minigun', ammo: 250, rate: 0.03, dmg: 0.7, pellets: 1, spread: 0.06, range: 70, color: 0xb070ff, len: 1.15, hz: 180, w: 1 },
  rpg: { name: 'RPG-7', ammo: 3, rate: 1.0, rocket: true, color: 0xff4a4a, len: 1.3, hz: 60, w: 1 },
  sniper: { name: 'M24 Sniper', ammo: 10, rate: 1.3, dmg: 8, pellets: 1, spread: 0.004, range: 130, color: 0x7fffd4, len: 1.3, hz: 80, w: 0, scope: true },      // never in a crate: only from the top of the water tower
};
const WEAPON_POOL = Object.keys(WEAPONS).flatMap((k) => Array(WEAPONS[k].w).fill(k));
const PICKUP_N = 4;
const pickups = [], tracers = [], rockets = [], bursts = [];
const beamMats = {};
function roadSpot() {
  for (;;) {
    const c = roadC(Math.floor(rand(0, N + 1))), a = rand(-HALF + 12, HALF - 12), o = rand(-4, 4);
    const p = Math.random() < 0.5 ? { x: a, z: c + o } : { x: c + o, z: a };
    if (!shutAt(p.x, p.z)) return p;
  }
}
// a chunky model of each gun, lying along x, about a metre long
// [file, length in metres, turn about y, turn about x] so that the barrel points along +x with the sights on top
const GUN_FIT = { pistol: ['glock', 0.42, 0, 0], smg: ['uzi', 0.62, 0, 0], shotgun: ['shotgun', 1.15, 0, 0], ak: ['ak', 1.1, 0, 0], rpg: ['rpg', 1.3, 0, 0] };
function gunBase(type) {              // the real model, centred on the origin
  const [file, len, ry, rx] = GUN_FIT[type], m = cloneSkinned(MODELS['g:' + file]), a = new THREE.Group(), b = new THREE.Group(), g = new THREE.Group();
  a.add(m); b.add(a); g.add(b);
  let bb = new THREE.Box3().setFromObject(m);
  const sz = bb.getSize(new THREE.Vector3());
  if (sz.z >= sz.x && sz.z >= sz.y) a.rotation.y = -Math.PI / 2;            // lying along z -> along x
  else if (sz.y >= sz.x && sz.y >= sz.z) a.rotation.z = -Math.PI / 2;       // standing up -> along x
  b.rotation.set(rx, ry, 0);
  g.updateMatrixWorld(true);
  bb = new THREE.Box3().setFromObject(g);
  b.scale.setScalar(len / (bb.max.x - bb.min.x));
  g.updateMatrixWorld(true);
  bb = new THREE.Box3().setFromObject(g);
  bb.getCenter(sz); b.position.sub(sz);
  return g;
}
function gunModel(type) {
  if (GUN_FIT[type]) { const g = new THREE.Group(), m = gunBase(type); m.position.set(0.12, 0.05, 0); g.add(m); g.scale.setScalar(0.8); return g; }
  const g = new THREE.Group(), metal = lam(0x4a4e5a), dark = lam(0x1c1d22), wood = lam(0x8a5526), olive = lam(0x58633c);
  const b = (w, h, d, m, x, y, rz = 0) => { const o = box(g, w, h, d, m, x, y, 0); o.rotation.z = rz; return o; };
  const tube = (r, len, m, x, y, z = 0) => { const o = mesh(g, CYL, m, x, y, z); o.rotation.z = Math.PI / 2; o.scale.set(r, len, r); return o; };
  if (type === 'pistol') { b(0.5, 0.13, 0.09, metal, 0.05, 0.1); b(0.14, 0.3, 0.08, dark, -0.12, -0.08, 0.25); b(0.12, 0.05, 0.07, dark, 0.02, 0.02); }
  else if (type === 'smg') { b(0.55, 0.17, 0.1, metal, 0, 0.08); b(0.24, 0.07, 0.07, dark, 0.38, 0.08); b(0.1, 0.44, 0.08, dark, -0.02, -0.2); b(0.3, 0.05, 0.05, dark, -0.42, 0.13); b(0.05, 0.2, 0.05, dark, -0.56, 0.05); }
  else if (type === 'shotgun') { b(0.95, 0.07, 0.07, metal, 0.3, 0.1); b(0.6, 0.06, 0.06, dark, 0.36, 0.02); b(0.3, 0.1, 0.09, wood, 0.25, 0.02); b(0.36, 0.15, 0.09, metal, -0.2, 0.07); b(0.46, 0.14, 0.08, wood, -0.56, 0, 0.22); }
  else if (type === 'ak') {
    b(0.5, 0.13, 0.09, metal, 0, 0.08); b(0.34, 0.1, 0.09, wood, 0.38, 0.07); b(0.42, 0.04, 0.04, dark, 0.72, 0.09); b(0.06, 0.12, 0.04, dark, 0.86, 0.13);
    b(0.44, 0.12, 0.08, wood, -0.44, 0.03, 0.18); b(0.1, 0.22, 0.07, dark, 0.08, -0.1, -0.25); b(0.1, 0.18, 0.07, dark, 0.16, -0.25, -0.6); b(0.08, 0.2, 0.07, wood, -0.16, -0.08, 0.3);
  } else if (type === 'minigun') {
    for (let i = 0; i < 6; i++) tube(0.028, 0.95, metal, 0.42, 0.06 + Math.cos(i * 1.047) * 0.075, Math.sin(i * 1.047) * 0.075);
    tube(0.11, 0.06, dark, 0.8, 0.06); tube(0.11, 0.06, dark, 0.3, 0.06); b(0.5, 0.3, 0.26, dark, -0.25, 0.06); b(0.08, 0.26, 0.08, dark, -0.3, -0.2); b(0.3, 0.06, 0.06, dark, -0.1, 0.27);
  } else if (type === 'sniper') {
    tube(0.022, 0.95, dark, 0.62, 0.1); b(0.62, 0.11, 0.08, olive, 0, 0.08); b(0.5, 0.13, 0.08, olive, -0.5, 0.02, 0.14); b(0.07, 0.18, 0.06, dark, -0.12, -0.08, 0.3);
    tube(0.05, 0.42, dark, 0.02, 0.23); tube(0.065, 0.08, dark, 0.26, 0.23); tube(0.065, 0.08, dark, -0.22, 0.23); b(0.05, 0.08, 0.04, dark, 0.12, 0.16); b(0.05, 0.08, 0.04, dark, -0.1, 0.16);
    b(0.03, 0.2, 0.03, dark, 0.52, -0.04, 0.5); b(0.03, 0.2, 0.03, dark, 0.52, -0.04, -0.5);
  } else {
    tube(0.055, 1.15, olive, 0, 0.08); tube(0.09, 0.22, wood, -0.2, 0.08);
    const head = mesh(g, CONE, olive, 0.78, 0.08, 0); head.rotation.z = -Math.PI / 2; head.scale.set(0.13, 0.42, 0.13);
    const flare = mesh(g, CONE, olive, -0.66, 0.08, 0); flare.rotation.z = -Math.PI / 2; flare.scale.set(0.12, 0.2, 0.12);
    b(0.07, 0.22, 0.07, dark, 0.1, -0.1); b(0.07, 0.18, 0.07, dark, -0.12, -0.08);
  }
  return g;
}
function makePickup() {
  const type = pick(WEAPON_POOL), w = WEAPONS[type], g = new THREE.Group(), p = roadSpot();
  const crate = gunModel(type);          // the gun itself floats and turns above the road
  crate.scale.setScalar(2.3);
  g.add(crate);
  beamMats[type] ??= new THREE.MeshBasicMaterial({ color: w.color, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending });
  const disc = mesh(g, POOL, beamMats[type], 0, 0.08, 0);                // a pool of light on the road; only the house to deliver to gets a beam
  disc.rotation.x = -Math.PI / 2; disc.scale.setScalar(0.4);
  g.position.set(p.x, 0, p.z);
  scene.add(g);
  pickups.push({ g, crate, type, x: p.x, z: p.z, t: rand(0, 6) });
}
function disable(c, time, ix, iz) {
  c.disabled = Math.max(c.disabled || 0, time);
  c.vx += ix; c.vz += iz;
  c.spin = pick([-1, 1]) * rand(5, 9);
  c.node = null; c.ai = null;
  game.crime += 1;
}
function explode(x, z, say = 'boom') {
  let n = 0;
  for (const p of pumps) if (!p.dead && p.fuse < 0 && Math.hypot(p.x - x, p.z - z) < 9) p.fuse = rand(0.15, 0.6);      // petrol pumps nearby go up a moment later
  if (Math.hypot(x - player.x, z - player.z) < 45) setTimeout(() => santaLine(say, 0.45), 800);
  for (const c of police) {
    const dx = c.x - x, dz = c.z - z, d = Math.hypot(dx, dz);
    if (!c.police || d > 10) continue;
    disable(c, 8, (dx / (d || 1)) * 22, (dz / (d || 1)) * 22);
    n++;
  }
  if (n) toast('パトカー爆破 ×' + n, 'good');
  for (const c of cars) if (!c.wreck && Math.hypot(c.x - x, c.z - z) < 8) addDamage(c, 7);
  for (const o of peds.concat(victims, officers)) if (!o.dead && Math.hypot(o.x - x, o.z - z) < 8) killPerson(o, (o.x - x) * 1.5, (o.z - z) * 1.5);
  if (!player.car) { const pd = Math.hypot(player.x - x, player.z - z); if (pd < 8) hurt(25 + 70 * (1 - pd / 8)); }
  alarm(x, z, 45);
  // firework burst
  const N2 = 90, pos = new Float32Array(N2 * 3), vel = [], col = new Float32Array(N2 * 3), c3 = new THREE.Color();
  for (let i = 0; i < N2; i++) {
    pos[i * 3] = x; pos[i * 3 + 1] = 1.5; pos[i * 3 + 2] = z;
    const a = rand(0, 6.28), e = rand(0.1, 1.5), v = rand(8, 20);
    vel.push(Math.cos(a) * Math.cos(e) * v, Math.sin(e) * v, Math.sin(a) * Math.cos(e) * v);
    c3.set(pick([0xffb040, 0xff7020, 0xffe080, 0xff4010])); col[i * 3] = c3.r; col[i * 3 + 1] = c3.g; col[i * 3 + 2] = c3.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.3, map: TEX.dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  pts.frustumCulled = false;
  scene.add(pts);
  bursts.push({ pts, vel, t: 0 });
  { const qd = Math.hypot(x - player.x, z - player.z); if (qd < 70) { game.shake = Math.max(game.shake, 0.9 * (1 - qd / 70)); game.quake = Math.max(game.quake || 0, 1.2 * (1 - qd / 70)); } }      // the blast wave: a sharp jolt, then a slower rolling shudder
  play(pick(['boom1', 'boom2']), 0.2 + 0.9 * farVol(x, z, 100), rand(0.8, 1));
}
// one pull of the trigger: aims slightly towards the nearest target ahead, then marches each round down the street
// Everything that can be shot at. Hostile things are locked on to automatically; bystanders only when pointed at.
const _proj = new THREE.Vector3();
function lockTarget() {
  const w = player.weapon;
  if (!w || game.mode !== 'play') return null;
  const range = WEAPONS[w.type].range || 85, list = [];
  const add = (ref, x, y, z, kind) => { const d = Math.hypot(x - player.x, z - player.z); if (d < range && d > 1.2) list.push({ ref, x, y, z, kind, d }); };
  for (const o of officers) if (!o.dead) add(o, o.x, 1.2, o.z, 'cop');
  for (const c of police) if (c.police && !c.wreck && c !== player.car) add(c, c.x, 1.1, c.z, 'car');
  if (heli && !heli.dead) add(heli, heli.x, heli.y, heli.z, 'heli');
  for (const o of peds.concat(victims)) if (!o.dead) add(o, o.x, 1.2, o.z, 'ped');
  // 1. whatever is under the pointer, if the pointer has been used in the last few seconds
  if (mouse.used && performance.now() - mouse.at < 4000) {
    let best = null, bd = 0.2;
    for (const t of list) {
      _proj.set(t.x, t.y, t.z).project(camera);
      if (_proj.z > 1) continue;
      const sd = Math.hypot(_proj.x - mouse.ndc.x, (_proj.y - mouse.ndc.y) * (innerHeight / innerWidth));
      if (sd < bd) { bd = sd; best = t; }
    }
    if (best) return best;
  }
  // 2. otherwise the most pressing threat: officers on foot first, then the helicopter, then patrol cars, nearest first
  let best = null, bs = Infinity;
  for (const t of list) {
    if (t.kind === 'ped') continue;
    const sc = t.d * (t.kind === 'cop' ? 0.55 : t.kind === 'heli' ? 0.8 : 1);
    if (sc < bs) { bs = sc; best = t; }
  }
  if (best) return best;
  // 3. no police about: a bystander only if Santa is facing them and they are close
  for (const t of list) {
    let a = Math.atan2(t.x - player.x, t.z - player.z) - player.h;
    a = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    if (a < 0.3 && t.d < 28 && t.d < bs) { bs = t.d; best = t; }
  }
  return best;
}
function shoot() {
  alarm(player.x, player.z, 30);
  const w = player.weapon, W = WEAPONS[w.type], reach = player.car ? 2.6 : 1.0;
  // aim: the locked target; with nothing locked, the pointer if its button is doing the firing, else straight ahead
  const lock = game.lock, base = lock ? Math.atan2(lock.x - player.x, lock.z - player.z) : mouse.down ? aimAngle() : player.h;
  const ox = player.x + Math.sin(base) * reach, oz = player.z + Math.cos(base) * reach, aim = lock ? Math.atan2(lock.x - ox, lock.z - oz) : base;
  const people = peds.concat(victims, officers).filter((o) => !o.dead);
  const pc = player.car, oy = 1.35 + (pc ? (pc.alt || 0) + (pc.y || 0) + (pc.sleigh ? SLEIGH_SEAT : 0) : player.y || 0), high = oy > 3;      // the height the shot leaves from: the sleigh in the air, a roof, a car off a ramp
  game.aimH = aim;
  if (scope.on) scopeShot(W);
  else if (lock && lock.kind === 'heli' && !W.rocket) {          // shooting up at the helicopter: rounds go to it directly
    for (let n = 0; n < W.pellets; n++) {
      const hitIt = Math.random() < 0.75;
      const to = new THREE.Vector3(heli.x + (hitIt ? rand(-0.8, 0.8) : rand(-5, 5)), heli.y + (hitIt ? 0 : rand(-3, 3)), heli.z + (hitIt ? rand(-0.8, 0.8) : rand(-5, 5)));
      const m = box(scene, 0.07, 0.07, Math.hypot(to.x - ox, to.y - oy, to.z - oz), glow(0xffe08a), (ox + to.x) / 2, (oy + to.y) / 2, (oz + to.z) / 2);
      m.lookAt(to);
      tracers.push({ m, t: 0 });
      if (hitIt) { heli.hp -= W.dmg; puff(to.x, to.y, to.z, 1, 0.8, 0.3, rand(1, 4), 0.2); }
    }
    puff(ox, oy + 0.05, oz, 1, 0.75, 0.2, 0.5, 0.06);
    { const [snd, vol, rate] = GUN_SOUND[w.type]; play(snd, vol, rate * rand(0.96, 1.04)); }
    game.shake = Math.max(game.shake, W.pellets > 1 ? 0.25 : 0.07);
  } else
  if (W.rocket) {
    const m = new THREE.Group();
    box(m, 0.26, 0.26, 1.3, lam(0x4a5a3a), 0, 0, 0);
    mesh(m, CONE, lam(0x2a2f2a), 0, 0, 0.85).scale.set(0.2, 0.5, 0.2);
    m.children[1].rotation.x = Math.PI / 2;
    mesh(m, BALL, glow(0xffb040), 0, 0, -0.85).scale.setScalar(0.3);
    scene.add(m);
    m.rotation.order = 'YXZ';
    rockets.push({ m, x: ox, z: oz, y: oy, h: aim, t: 0, at: lock && lock.kind === 'heli' ? heli : null, fall: high ? (oy - 1.4) * 52 / Math.max(10, lock ? Math.hypot(lock.x - ox, lock.z - oz) : 32) : 0 });      // fired from the air it comes down on what it was aimed at
    play('rocket', 0.8, 1);
    game.shake = Math.max(game.shake, 0.3);
  } else {
    for (let n = 0; n < W.pellets; n++) {
      const ang = aim + rand(-W.spread, W.spread), dx = Math.sin(ang), dz = Math.cos(ang);
      let len = W.range;
      for (let d = 2; d < W.range; d += 1.5) {
        const x = ox + dx * d, z = oz + dz * d;
        const car = cars.find((c) => c !== player.car && !c.wreck && Math.hypot(c.x - x, c.z - z) < 2.0);
        const man = car ? null : people.find((o) => !o.dead && Math.hypot(o.x - x, o.z - z) < 0.9);
        const wall = !car && !man && !(high && d < 12) && colliders.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);
        const pm = pumps.find((p) => !p.dead && Math.hypot(p.x - x, p.z - z) < 1.2);
        if (pm) { hitPump(pm, W.dmg); len = d; break; }
        if (!car && !man && !wall) continue;
        if (car) { addDamage(car, W.dmg); if (car.police) game.crime += W.dmg / 5; }
        if (man) killPerson(man, dx * 6, dz * 6, 'shot');
        for (let i = 0; i < 2; i++) puff(x, 1.2, z, 1, 0.8, 0.3, rand(1, 4), 0.18);    // sparks where it lands
        len = d;
        break;
      }
      const ey = high ? 1.2 : oy, m = box(scene, 0.07, 0.07, Math.hypot(len, oy - ey), glow(0xffe08a), ox + dx * len / 2, (oy + ey) / 2, oz + dz * len / 2);
      if (high) m.lookAt(ox + dx * len, ey, oz + dz * len); else m.rotation.y = ang;
      tracers.push({ m, t: 0 });
    }
    puff(ox, oy + 0.05, oz, 1, 0.75, 0.2, 0.5, 0.06);                                        // muzzle flash
    { const [snd, vol, rate] = GUN_SOUND[w.type]; play(snd, vol, rate * rand(0.96, 1.04)); }
    game.shake = Math.max(game.shake, W.pellets > 1 ? 0.25 : 0.07);
  }
  if (!game.infAmmo && --w.ammo <= 0) {                     // empty: drop it and take the next gun, if there is one
    player.arsenal.splice(player.arsenal.indexOf(w), 1);
    player.weapon = player.arsenal[0] || null;
    toast(player.weapon ? '弾切れ — ' + WEAPONS[player.weapon.type].name : '弾切れ', 'bad');
  }
}
const rifle = new THREE.Group();     // held in Santa's right hand; the barrel runs along the arm
box(rifle, 0.1, 1.15, 0.13, lam(0x1c1c20), 0, -1.0, 0);
box(rifle, 0.11, 0.42, 0.16, lam(0x7a4a24), 0, -0.32, 0.02);
box(rifle, 0.08, 0.14, 0.36, lam(0x1c1c20), 0, -0.95, -0.22);
box(rifle, 0.11, 0.3, 0.15, lam(0x7a4a24), 0, -1.15, 0);
rifle.visible = false;
santa.userData.hand.add(rifle);
const held = {};                       // the real model of each weapon, in the hand with the barrel down the arm
for (const type of Object.keys(GUN_FIT)) {
  for (const o of [...rifle.children]) if (o.isMesh) o.visible = false;
  const m = gunBase(type), tilt = new THREE.Group(), h = new THREE.Group();
  m.rotation.z = -Math.PI / 2; tilt.add(m); tilt.rotation.y = -Math.PI / 2; h.add(tilt);
  h.position.y = -(0.25 + GUN_FIT[type][1] * 0.55);
  h.scale.setScalar(1.25);
  h.visible = false;
  rifle.add(h); held[type] = h;
}
// first-aid kits: only two in town at a time, and a new one turns up elsewhere a while after one is used
const medkits = [], MEDKIT_N = 2;
const medGlow = new THREE.MeshBasicMaterial({ color: 0x5cff8a, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending });
const vestGlow = new THREE.MeshBasicMaterial({ color: 0x6ab8ff, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending });
function makeMedkit(delay = 0, vest = false) {
  const g = new THREE.Group(), kit = new THREE.Group(), p = roadSpot(), white = lam(0xf4f1ea), red = lam(0xd7263d);
  if (vest) {                         // a bulletproof vest: dark body, chest plate, shoulder straps, side buckles
    const navy = new THREE.MeshBasicMaterial({ color: 0x33486e }), plate = new THREE.MeshBasicMaterial({ color: 0x7f97bd }), strap = new THREE.MeshBasicMaterial({ color: 0x161c28 });      // unlit, so it reads at night
    box(kit, 0.86, 0.9, 0.3, navy, 0, 0, 0); box(kit, 0.6, 0.5, 0.05, plate, 0, -0.05, 0.16); box(kit, 0.6, 0.5, 0.05, plate, 0, -0.05, -0.16);
    for (const sx of [-1, 1]) { box(kit, 0.2, 0.34, 0.3, navy, sx * 0.3, 0.6, 0); box(kit, 0.06, 0.16, 0.34, strap, sx * 0.44, -0.2, 0); }
    box(kit, 0.9, 0.08, 0.32, strap, 0, -0.3, 0);
  } else {
  box(kit, 1.0, 0.7, 0.45, white, 0, 0, 0); box(kit, 0.3, 0.1, 0.12, lam(0x8a8f9a), 0, 0.4, 0);          // a white case with a handle
  for (const zs of [-1, 1]) { box(kit, 0.46, 0.14, 0.03, red, 0, 0, zs * 0.235); box(kit, 0.14, 0.46, 0.03, red, 0, 0, zs * 0.235); }      // red cross on both faces
  }
  kit.scale.setScalar(1.5);
  g.add(kit);
  const disc = mesh(g, POOL, vest ? vestGlow : medGlow, 0, 0.08, 0);
  disc.rotation.x = -Math.PI / 2; disc.scale.setScalar(0.4);
  g.position.set(p.x, 0, p.z);
  g.visible = delay <= 0;
  scene.add(g);
  medkits.push({ g, kit, x: p.x, z: p.z, t: rand(0, 6), wait: delay, vest });
}
function updateMedkits(dt, playing) {
  for (let i = medkits.length - 1; i >= 0; i--) {
    const k = medkits[i];
    if (k.wait > 0) { if ((k.wait -= dt) <= 0) k.g.visible = true; continue; }
    k.t += dt;
    k.kit.position.y = 1.4 + Math.sin(k.t * 2.5) * 0.2;
    k.kit.rotation.y = k.t * 1.5;
    if (!playing || player.anim || (k.vest ? game.armor >= 100 : game.hp >= 100) || Math.hypot(k.x - player.x, k.z - player.z) > 3.2) continue;      // left where it is while Santa is unhurt
    if (k.vest) {
      game.armor = 100;
      ringFx(player.x, player.y + 0.15, player.z, 0x6ab8ff, 5); ringFx(player.x, player.y + 0.15, player.z, 0xffffff, 3);
      play('pickup', 0.9); pop('armor'); if (wantedLevel() < 3) santaLine('vest', 0.6);
      scene.remove(k.g); medkits.splice(i, 1);
      makeMedkit(60, true);
      continue;
    }
    game.hp = 100; game.hurtA = 0;
    ringFx(player.x, player.y + 0.15, player.z, 0x5cff8a, 5); ringFx(player.x, player.y + 0.15, player.z, 0xffffff, 3);
    for (let n = 0; n < 14; n++) puff(player.x + rand(-0.8, 0.8), player.y + rand(0.4, 1.8), player.z + rand(-0.8, 0.8), 0.4, 1, 0.55, rand(2, 6), 0.45);
    play('medkit', 0.9); pop('hp'); santaLine('medkit', 0.25);
    scene.remove(k.g); medkits.splice(i, 1);
    makeMedkit(30);
  }
}
function clearWeapons() {
  for (const k of medkits) scene.remove(k.g);
  medkits.length = 0;
  for (let i = 0; i < MEDKIT_N; i++) makeMedkit();
  makeMedkit(0, true);
  for (const o of [...pickups.map((p) => p.g), ...tracers.map((p) => p.m), ...rockets.map((p) => p.m), ...bursts.map((p) => p.pts)]) scene.remove(o);
  pickups.length = tracers.length = rockets.length = bursts.length = 0;
  for (const sh of logoShows) { scene.remove(sh.trail); if (sh.pts) scene.remove(sh.pts); }
  logoShows.length = 0; usedCheats.clear(); game.infAmmo = false; revInSaid = false; skidClear();
  player.weapon = null; player.arsenal = [];
  setScope(false); if (sniperBox) { sniperBox.taken = false; sniperBox.g.visible = true; }
  for (let i = 0; i < PICKUP_N; i++) makePickup();
}
// the present on the water tower: the helicopter (or the sleigh) passing close over it takes what is inside
function sniperPickup(dt, playing) {
  const b = sniperBox;
  if (!b || b.taken) return;
  b.g.rotation.y += dt * 1.2;
  const c = player.car;
  if (!playing || !c || !c.heli || c.alt < b.y - 4 || Math.hypot(c.x - b.x, c.z - b.z) > 7) return;
  b.taken = true; b.g.visible = false;
  const w = WEAPONS.sniper;
  let have = player.arsenal.find((a) => a.type === 'sniper');
  if (have) have.ammo += w.ammo; else { have = { type: 'sniper', ammo: w.ammo, cd: 0 }; player.arsenal.push(have); }
  if (!game.infAmmo || !player.weapon) player.weapon = have;      // with nothing running dry, what he picks up does not take the gun out of his hand
  fireworks(b.x, b.y + 3, b.z); play('pickup', 0.9); pop('weapon');
  toast(w.name, 'good');
  const t = $('teaser'); t.classList.remove('on'); void t.offsetWidth; t.classList.add('on');      // and word of what is coming
}
// the scope: with the rifle out and on foot, the right mouse button (held) or V puts his eye to it. The pointer then turns the view, and the shot goes where the cross is.
const scope = { on: false, yaw: 0, pitch: 0 };
const _sd = new THREE.Vector3(), _so = new THREE.Vector3();
const canScope = () => game.mode === 'play' && !game.paused && player.weapon && player.weapon.type === 'sniper' && !player.car && !player.anim && !player.climb;
function setScope(on) {
  on = !!on && canScope();
  if (on === scope.on) return;
  scope.on = on;
  $('scope').classList.toggle('on', on);
  if (on) {
    scope.yaw = game.lock ? Math.atan2(game.lock.x - player.x, game.lock.z - player.z) : player.h; scope.pitch = game.lock ? Math.atan2(game.lock.y - (player.y + 1.75), game.lock.d) : 0;
    try { const pr = canvas.requestPointerLock && canvas.requestPointerLock(); if (pr && pr.catch) pr.catch(() => {}); } catch (e) {}
  } else {
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    camera.fov = 58; camera.updateProjectionMatrix();
  }
}
canvas.addEventListener('mousedown', (e) => { if (e.button === 2) setScope(true); });
addEventListener('mouseup', (e) => { if (e.button === 2) setScope(false); });
canvas.addEventListener('contextmenu', (e) => { if (game.mode === 'play') e.preventDefault(); });
addEventListener('mousemove', (e) => { if (scope.on && document.pointerLockElement === canvas) { scope.yaw -= e.movementX * 0.00045; scope.pitch = clamp(scope.pitch - e.movementY * 0.00045, -1.2, 0.9); } });
function scopeTick(dt) {
  if (scope.on && !canScope()) setScope(false);
  $('scopeHint').classList.toggle('on', !scope.on && canScope() && !MOBILE);
  if (!scope.on) return;
  const kx = (keys.left ? 1 : 0) - (keys.right ? 1 : 0), ky = (keys.up ? 1 : 0) - (keys.down ? 1 : 0);      // the keys turn it too, slowly
  let mx = 0, my = 0;
  if (document.pointerLockElement !== canvas && mouse.used) { mx = Math.abs(mouse.ndc.x) > 0.25 ? -mouse.ndc.x : 0; my = Math.abs(mouse.ndc.y) > 0.25 ? mouse.ndc.y : 0; }      // no pointer lock: the pointer near an edge pans that way
  scope.yaw += (kx * 0.22 + mx * 0.3) * dt; scope.pitch = clamp(scope.pitch + (ky * 0.16 + my * 0.22) * dt, -1.2, 0.9);
  player.h = scope.yaw;
}
function scopeCamera() {
  if (!scope.on) return;
  const cp = Math.cos(scope.pitch);
  _sd.set(Math.sin(scope.yaw) * cp, Math.sin(scope.pitch), Math.cos(scope.yaw) * cp);
  camera.position.set(player.x + _sd.x * 0.6, player.y + (player.jy || 0) + 1.75, player.z + _sd.z * 0.6);
  camera.lookAt(camera.position.x + _sd.x, camera.position.y + _sd.y, camera.position.z + _sd.z);
  if (camera.fov !== 9) { camera.fov = 9; camera.updateProjectionMatrix(); }
  santa.visible = false;
}
// a shot through the scope: straight down the line of sight, whatever it meets first
function scopeShot(W) {
  const cp = Math.cos(scope.pitch);
  _sd.set(Math.sin(scope.yaw) * cp, Math.sin(scope.pitch), Math.cos(scope.yaw) * cp);
  _so.set(player.x, player.y + 1.75, player.z);
  let best = null, bt = 330;
  const tryAt = (x, y, z, r, hit) => {
    const px = x - _so.x, py = y - _so.y, pz = z - _so.z, t = px * _sd.x + py * _sd.y + pz * _sd.z;
    if (t < 2 || t > bt) return;
    if (Math.hypot(px - _sd.x * t, py - _sd.y * t, pz - _sd.z * t) < r) { bt = t; best = hit; }
  };
  for (const o of peds.concat(victims, officers)) if (!o.dead) { tryAt(o.x, 1.0, o.z, 0.55, () => killPerson(o, _sd.x * 6, _sd.z * 6, 'shot')); tryAt(o.x, 1.6, o.z, 0.4, () => killPerson(o, _sd.x * 6, _sd.z * 6, 'shot')); }
  for (const c of cars) if (!c.wreck && c !== player.car) tryAt(c.x, 0.9 + (c.y || 0) + (c.alt || 0), c.z, 1.6, () => { addDamage(c, W.dmg); if (c.police) game.crime += W.dmg / 5; });
  if (heli && !heli.dead) tryAt(heli.x, heli.y, heli.z, 3, () => { heli.hp -= 14; });
  for (const pm of pumps) if (!pm.dead) tryAt(pm.x, 1, pm.z, 1.1, () => hitPump(pm, W.dmg));
  for (let d = 2; d < bt; d += 1.2) {              // a wall or the ground in the way stops it short
    const x = _so.x + _sd.x * d, y = _so.y + _sd.y * d, z = _so.z + _sd.z * d;
    if (y < 0.1 || (y < 3 && colliders.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1))) { bt = d; best = null; break; }
  }
  const ex = _so.x + _sd.x * bt, ey = _so.y + _sd.y * bt, ez = _so.z + _sd.z * bt;
  const m = box(scene, 0.06, 0.06, bt, glow(0xffe08a), (_so.x + ex) / 2, (_so.y - 0.25 + ey) / 2, (_so.z + ez) / 2);
  m.lookAt(ex, ey, ez); tracers.push({ m, t: 0 });
  for (let i = 0; i < 3; i++) puff(ex, ey, ez, 1, 0.8, 0.3, rand(1, 4), 0.2);
  if (best) best();
  { const [snd, vol, rate] = GUN_SOUND.sniper; play(snd, vol, rate * rand(0.96, 1.04)); }
  game.shake = Math.max(game.shake, 0.12); scope.pitch += 0.006; scope.yaw += rand(-0.003, 0.003);
}
function updateWeapons(dt, playing) {
  sniperPickup(dt, playing);
  updateMedkits(dt, playing);
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.t += dt;
    p.crate.position.y = 1.5 + Math.sin(p.t * 2.5) * 0.2;
    p.crate.rotation.y = p.t * 1.5;
    if (playing && !player.anim && Math.hypot(p.x - player.x, p.z - player.z) < (player.car && player.car.sleigh ? 6 : 3.2)) {
      const w = WEAPONS[p.type];
      let have = player.arsenal.find((a) => a.type === p.type);            // every gun picked up is kept; the same gun tops up its ammunition
      if (have) have.ammo += w.ammo; else { have = { type: p.type, ammo: w.ammo, cd: 0 }; player.arsenal.push(have); }
      if (!game.infAmmo || !player.weapon) player.weapon = have;      // with nothing running dry, what he picks up does not take the gun out of his hand
      ringFx(player.x, player.y + 0.15, player.z, w.color, 5); ringFx(player.x, player.y + 0.15, player.z, 0xffffff, 3);       // a flash round Santa and a click as he takes it
      for (let k = 0; k < 14; k++) puff(player.x + rand(-0.8, 0.8), player.y + rand(0.4, 1.8), player.z + rand(-0.8, 0.8), 1, 0.85, 0.4, rand(2, 6), 0.45);
      play('pickup', 0.9); pop('weapon'); if (w.rocket) santaLine('rpg', 0.4); else if (Math.random() < 0.3) { if (!(SANTA2['w_' + p.type] && Math.random() < 0.2 && santaLine('w_' + p.type, 1))) santaSays('gun', 1); }      // the line about this very gun is one among the gun lines, no likelier than the rest
      toast(w.name, 'good');
      note(660, 0, 0.1, 'square', 0.07); note(990, 0.09, 0.16, 'square', 0.07);
      scene.remove(p.g); pickups.splice(i, 1);
      makePickup();
    }
  }
  // hold F: automatic fire, ten rounds a second
  const w0 = player.weapon;
  if (w0 && playing && !player.anim && keys.fire) {
    w0.cd -= dt;
    while (w0.cd <= 0 && player.weapon) { shoot(); w0.cd += WEAPONS[w0.type].rate; }
  } else if (w0) w0.cd = Math.min(w0.cd, 0);
  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    r.t += dt;
    const up = r.at && !r.at.dead ? r.at : null;                // fired at the helicopter: climbs towards it
    if (up) r.h = Math.atan2(up.x - r.x, up.z - r.z);
    r.x += Math.sin(r.h) * 52 * dt; r.z += Math.cos(r.h) * 52 * dt;
    r.y = up ? Math.min(up.y, (r.y || 1.4) + 30 * dt) : Math.max(1.4, (r.y || 1.4) - (r.fall || 0) * dt);
    r.m.position.set(r.x, r.y, r.z);
    if (up && Math.hypot(up.x - r.x, up.z - r.z) < 5) { up.hp -= 40; explode(r.x, r.z); scene.remove(r.m); rockets.splice(i, 1); continue; }
    r.m.rotation.y = r.h; r.m.rotation.x = r.y > 1.5 && r.fall ? Math.atan2(r.fall, 52) : 0;
    puff(r.x, r.y, r.z, 0.35, 0.35, 0.35, 0.5, 0.5);                       // smoke trail
    const car = cars.find((c) => c !== player.car && !c.wreck && Math.hypot(c.x - r.x, c.z - r.z) < 2.3);
    const man = peds.concat(victims, officers).some((o) => !o.dead && Math.hypot(o.x - r.x, o.z - r.z) < 1.2);
    const wall = colliders.some((b) => r.x > b.x0 && r.x < b.x1 && r.z > b.z0 && r.z < b.z1);
    if (r.y > 3.2 && r.t < 4) continue;                                    // still up in the air: nothing down there to hit yet
    if (!car && !man && !wall && r.t < 2) continue;
    if (car) addDamage(car, 10);
    if (heli && !heli.dead && Math.hypot(heli.x - r.x, heli.z - r.z) < 9) heli.hp -= 30;
    explode(r.x, r.z);
    scene.remove(r.m); rockets.splice(i, 1);
  }
  for (let i = tracers.length - 1; i >= 0; i--) {
    const t = tracers[i];
    if ((t.t += dt) > 0.05) { scene.remove(t.m); tracers.splice(i, 1); }
  }
  // Santa carries the rifle on foot and levels it while firing
  rifle.visible = !!player.weapon && !player.car && game.mode === 'play';
  canvas.style.cursor = player.weapon && game.mode === 'play' ? 'crosshair' : '';
  game.lock = player.anim || player.climb ? null : lockTarget();
  const mark = $('lock');
  if (game.lock) {
    _proj.set(game.lock.x, game.lock.y, game.lock.z).project(camera);
    mark.style.display = _proj.z < 1 ? 'block' : 'none';
    mark.style.left = ((_proj.x + 1) / 2) * innerWidth + 'px'; mark.style.top = ((1 - _proj.y) / 2) * innerHeight + 'px';
    const size = clamp(900 / game.lock.d, 26, 90) * (game.lock.kind === 'car' ? 1.5 : game.lock.kind === 'heli' ? 1.8 : 1);
    mark.style.width = mark.style.height = size + 'px';
    mark.classList.toggle('soft', game.lock.kind === 'ped');
  } else mark.style.display = 'none';
  if (scope.on) mark.style.display = 'none';
  if (rifle.visible && keys.fire && !player.anim && !player.climb) santa.rotation.y = game.lock ? Math.atan2(game.lock.x - player.x, game.lock.z - player.z) : mouse.down ? aimAngle() : player.h;      // turn to face what he is shooting at
  if (player.weapon) { const t0 = player.weapon.type; for (const t in held) held[t].visible = t === t0; for (const o of rifle.children) if (o.isMesh) o.visible = !held[t0]; rifle.scale.set(1, held[t0] ? 1 : WEAPONS[t0].len, 1); }
  santa.userData.gun = rifle.visible ? (keys.fire ? 2 : 1) : 0;
  const cops = police.filter((c) => c.police);
  for (const c of cops) {               // stopped patrol cars spin on the spot, lights off
    if (!(c.disabled > 0)) continue;
    c.disabled -= dt;
    c.h += c.spin * dt; c.spin *= Math.exp(-2 * dt);
    c.bar[0].visible = c.bar[1].visible = false;
  }
  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i], a = b.pts.geometry.attributes.position;
    b.t += dt;
    for (let k = 0; k < b.vel.length; k += 3) {
      b.vel[k + 1] -= 14 * dt;
      a.array[k] += b.vel[k] * dt; a.array[k + 1] += b.vel[k + 1] * dt; a.array[k + 2] += b.vel[k + 2] * dt;
    }
    a.needsUpdate = true;
    b.pts.material.opacity = Math.max(0, 1 - b.t / 1.1);
    if (b.t > 1.1) { scene.remove(b.pts); bursts.splice(i, 1); }
  }
  const w = player.weapon, el = $('weapon');
  el.style.display = w ? 'flex' : 'none';
  if (w && el.dataset.type !== w.type) { el.dataset.type = w.type; try { $('wicon').src = gunIcon(w.type); } catch (e) { console.warn('no gun picture:', e); } }
  if (w) { $('wname').textContent = WEAPONS[w.type].name + (player.arsenal.length > 1 ? '  ' + (player.arsenal.indexOf(w) + 1) + '/' + player.arsenal.length : ''); $('wammo').textContent = game.infAmmo ? '∞' : w.ammo; }
}

function hitPump(p, n) {
  if (p.dead) return;
  p.hp -= n;
  for (let i = 0; i < 3; i++) puff(p.x + rand(-0.4, 0.4), rand(0.8, 1.8), p.z + rand(-0.4, 0.4), 1, 0.8, 0.3, rand(1, 4), 0.2);
  if (p.hp <= 0) blowPump(p);
}
function blowPump(p) {
  if (p.dead) return;
  p.dead = true; p.fuse = -1; p.g.scale.y = 0.3;
  p.g.traverse((o) => { if (o.isMesh) { o.userData.mat ??= o.material; o.material = lam(0x151517); } });
  explode(p.x, p.z);
  wreckage(p.x, 1.2, p.z, 8); fires.push({ x: p.x, z: p.z, t: 0, life: 10 });
  game.crime += 1;
  if (Math.hypot(p.x - player.x, p.z - player.z) < 45) setTimeout(() => santaLine('pump', 0.5), 650);      // before the general remark about explosions gets its turn
}
// petrol pumps (shot, rammed or caught in a blast) and the parcels waiting on high roofs
function updateTown(dt) {
  updateAirDrops(dt);
  for (const p of pumps) {
    if (p.dead) continue;
    if (p.fuse >= 0) { p.fuse -= dt; if (p.fuse < 0) { blowPump(p); continue; } }
    if (p.hp < PUMP_HP * 0.6 && Math.random() < dt * 5) puff(p.x + rand(-0.3, 0.3), 2, p.z + rand(-0.3, 0.3), 0.25, 0.25, 0.25, rand(1.5, 3), 0.9);      // hurt: it smokes
    for (const c of cars) {             // driven into at speed (checked just before the bumper arrives: the collision itself stops the car)
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), sp = Math.hypot(c.vx, c.vz);
      if (d < 3.6 + sp * 0.05 && sp > 18 && game.clock > p.ram && c.vx * dx + c.vz * dz > 0.85 * sp * d) { p.ram = game.clock + 0.8; hitPump(p, 5.5); if (p.dead) break; }      // a hard ram hurts it; a bump does nothing
    }
  }
  for (const c of caches) {
    // once the night's work is done there is no clock to add to: what waits on the roofs then is a heavy gun, the kind the streets seldom give
    const done = game.free || game.won;
    if (done && !c.gun) {
      c.type = caches.indexOf(c) % 2 ? 'rpg' : 'minigun';
      c.gun = gunModel(c.type); c.gun.scale.setScalar(2.3); c.gun.position.set(c.x, c.g.position.y + 1.4, c.z); scene.add(c.gun);
    }
    if (c.wait > 0) c.wait -= dt;
    const here = c.wait <= 0;
    c.g.visible = here && !done; if (c.gun) c.gun.visible = here && done;
    if (!here) continue;
    c.g.rotation.y += dt * 1.5;
    if (c.gun) { c.gun.rotation.y += dt * 1.5; c.gun.position.y = c.g.position.y + 1.4 + Math.sin(game.clock * 2.5) * 0.2; }
    if (game.mode === 'play' && player.roof === c.roof && Math.hypot(player.x - c.x, player.z - c.z) < 1.8) {
      c.wait = 80; c.g.visible = false; if (c.gun) c.gun.visible = false;
      if (done) {
        const w = WEAPONS[c.type];
        let have = player.arsenal.find((a) => a.type === c.type);
        if (have) have.ammo += w.ammo; else { have = { type: c.type, ammo: w.ammo, cd: 0 }; player.arsenal.push(have); }
        if (!game.infAmmo || !player.weapon) player.weapon = have;      // with nothing running dry, what he picks up does not take the gun out of his hand
        ringFx(player.x, player.y + 0.15, player.z, w.color, 5);
        play('pickup', 0.9); pop('weapon'); toast(w.name, 'good');
        if (w.rocket) santaLine('rpg', 0.4); else santaSays('gun', 1);
      } else { game.time += 60; toast('屋根の荷物　+60s', 'good'); sfx.chime(); santaLine('cache', 0.3); }
      fireworks(c.x, c.g.position.y + 3, c.z);
    }
  }
}
// Santa on the roof of a lived-in house: the people inside hear him, talk about it, and eventually someone comes out to look.
function updateHome(dt) {
  const on = game.mode === 'play' && player.roof && player.roof.home && !player.roof.alerted && wantedLevel() < 2 ? player.roof : null;      // with sirens all over town nobody wonders about a noise on the roof
  let st = game.home;
  if (on && (!st || st.house !== on) && !(on.quiet > game.clock)) {
    const heard = Math.random() < 0.65;                 // they do not always notice the landing
    st = game.home = { house: on, t: 0, next: heard ? rand(0.4, 1.1) : rand(4, 8), said: 0, pool: TALK.more.slice().sort(() => Math.random() - 0.5), out: null, leave: rand(13, 18) };
  }
  if (!st) return;
  const h = st.house;
  if (st.out) {                                         // somebody has come out to look
    const r = st.out, fx = 0, fz = h.front;
    r.t += dt;
    if (r.phase === 'wait') { if (r.t > 2.6) { r.phase = 'out'; r.fig.visible = true; play('door_open', 0.7); } return; }      // still finding his torch
    if (r.phase === 'out') {                            // walks a few metres into the garden
      r.z += fz * 3.2 * dt;
      pose(r.fig, 1, -0.5, 0.5);
      r.fig.rotation.set(0, fz > 0 ? 0 : Math.PI, 0);
      if (Math.abs(r.z - h.door.z) > 7) { r.phase = 'look'; r.t = 0; }
    } else if (r.phase === 'look') {                    // turns round and looks up at the roof
      r.fig.rotation.set(0, Math.atan2(h.x - r.x, h.z - r.z), 0);
      pose(r.fig, 0, 0, 0);
      if (r.t > 1.1 && !r.seen) {
        r.seen = true;
        if (player.roof === h || (player.climb && player.climb.house === h)) {
          r.wait = speak(TALK.found[0], false) + 0.3; r.caught = true;
          const lvl = wantedLevel();
          if (lvl < 2) { game.crime = STAR_AT[lvl]; Object.assign(game.seen, { x: player.x, z: player.z }); }      // reported: one more star, but never past two
          h.alerted = true;
        } else r.wait = speak(TALK.nothing[0], false) + 0.4;
      }
      if (r.seen && r.t > 1.1 + r.wait) { if (r.caught) speak(TALK.found[1], false); r.phase = 'back'; r.fig.userData.runner = r.caught; }
    } else {                                            // back indoors, running if he saw someone
      r.z -= fz * (r.caught ? 7 : 3.2) * dt;
      pose(r.fig, 1, -0.5, 0.5);
      r.fig.rotation.set(0, fz > 0 ? Math.PI : 0, 0);
      if ((r.z - h.door.z) * fz < 0.2) { scene.remove(r.fig); h.quiet = game.clock + 25; game.home = null; play('door_close', 0.6); return; }
    }
    r.fig.position.set(r.x, 0.2, r.z);
    return;
  }
  if (!on) { game.home = null; return; }                 // Santa left before anyone came out
  st.t += dt;
  if (st.t < st.next) return;
  if (st.t > st.leave && st.said >= 2) {                  // enough talk: someone goes to check
    const d1 = speak(pick(TALK.go), true);
    if (Math.random() < 0.6) setTimeout(() => { if (game.home === st) speak(TALK.stay[0], true); }, d1 * 1000 + 300);
    const fig = makeFigure(0, false);
    st.out = { fig, x: h.door.x, z: h.door.z, t: 0, phase: 'wait', seen: false, wait: 0 };
    fig.visible = false;
    st.next = Infinity;
    return;
  }
  const fresh = (st.said === 0 ? TALK.first : st.pool).filter((l) => !usedLines.has(l[0]));
  if (!fresh.length) { st.said++; st.next = st.t + rand(2, 3.5); return; }      // nothing new left to say: they listen in silence, and may still come out
  if (voiceBusy()) { st.next = st.t + 0.8; return; }
  st.next = st.t + speak(st.said === 0 ? pick(fresh) : fresh[0], true) + rand(1.0, 3.2) / CHATTY;     // they keep talking for as long as he is up there
  st.said++;
}

// ---------- dawn: the night runs out and the sun comes up over the town ----------
const dawnSky = new THREE.Mesh(new THREE.SphereGeometry(560, 24, 16), new THREE.MeshBasicMaterial({ side: THREE.BackSide, transparent: true, opacity: 0, fog: false, depthWrite: false,
  map: canvasTex(256, (g, n) => {
    const gr = g.createLinearGradient(0, 0, 0, n);
    for (const [at, c] of [[0, '#22306a'], [0.3, '#5a5f9e'], [0.42, '#c9809a'], [0.48, '#ff9d6e'], [0.505, '#ffd08a'], [0.53, '#f39a6c'], [0.62, '#8a5f78'], [1, '#4a3a58']]) gr.addColorStop(at, c);
    g.fillStyle = gr; g.fillRect(0, 0, n, n);
  }, 0) }));
dawnSky.renderOrder = -10; dawnSky.visible = false; dawnSky.frustumCulled = false;
scene.add(dawnSky);
const sunDisc = mesh(scene, BALL, new THREE.MeshBasicMaterial({ color: 0xffe2a8, fog: false }), 0, -100, 0);
sunDisc.material.color.multiplyScalar(1.7); sunDisc.scale.setScalar(26); sunDisc.visible = false;
const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.dot, color: 0xff9a4a, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
sunGlow.scale.setScalar(330); sunGlow.visible = false;
scene.add(sunGlow);
const NIGHT = { hemi: hemi.color.clone(), hemiI: hemi.intensity, moon: moonLight.color.clone(), moonI: moonLight.intensity, fog: scene.fog.color.clone(), exp: renderer.toneMappingExposure };
const DAY = { hemi: new THREE.Color(0xffd2b4), hemiI: 2.2, moon: new THREE.Color(0xffb070), moonI: 2.8, fog: new THREE.Color(0xd08e7c), exp: 1.4 };
// all the presents are out: fireworks over the town, and the sun comes up on a job done
function missionDone() {
  game.won = true;
  santaLine('bye', 1, true);
  if (!SET.cops) sendPoliceHome();      // the job is done: whoever was after him gives up on the spot
  for (let k = 0; k < 9; k++) setTimeout(() => fireworks(player.x + rand(-22, 22), rand(12, 22), player.z + rand(-22, 22)), 200 + k * 260);
  setTimeout(() => { if (game.mode === 'play' && game.won) startDawn(); }, 1500);
}
// after MISSION COMPLETED: the morning after, no clock, the town to wander about in
// the sack on his back and the hand that holds it: off for the morning after, when the work is done
function setSack(on) { const s = santa.getObjectByName('sack'); if (s) s.visible = on; santa.userData.noSack = !on; }
function freeRoam() {
  setSack(false);
  game.free = true; game.mode = 'play'; game.dawn = null; game.time = 599; game.crime = 0;
  if (!SET.cops) sendPoliceHome();
  endSlow();
  hemi.color.copy(DAY.hemi); hemi.intensity = DAY.hemiI; moonLight.color.copy(DAY.moon); moonLight.intensity = DAY.moonI; scene.fog.color.copy(DAY.fog); renderer.toneMappingExposure = DAY.exp;
  dawnSky.material.opacity = 1; if (scene.userData.stars) scene.userData.stars.material.opacity = 0;
  document.body.classList.add('playing', 'free');
  $('over').classList.add('hidden');
  music(false);
  toast('夜が明けた — 好きに歩き回れ');
}
function startDawn() {
  game.mode = 'dawn';
  game.dawn = { t: 0, shown: false, pos: camera.position.clone(), at: new THREE.Vector3(player.x, player.y + 1.5, player.z) };
  if (engGain) engGain.gain.value = 0;
  $('alarm').classList.remove('on');
  startSlow('dawn', game.won ? 'MISSION\nCOMPLETED' : 'DAWN');
  if (!game.won) setTimeout(() => {      // the night is over and the sack is not empty: he says so, over nobody
    if (game.mode !== 'dawn' || !ac) return;
    hush(santaCh); hush(lineCh);
    const len = vox('s_dawn1', 1.4, SANTA_RATE, false, santaCh);
    if (len) { voiceUntil = ac.currentTime + len + 0.3; toast('「朝がきちまったぜ」', 'say'); }
  }, 900);
  dawnSky.visible = sunDisc.visible = sunGlow.visible = true;
}
function endDawn() {                  // back to night for the next run
  game.dawn = null;
  dawnSky.visible = sunDisc.visible = sunGlow.visible = false;
  dawnSky.material.opacity = 0;
  hemi.color.copy(NIGHT.hemi); hemi.intensity = NIGHT.hemiI; moonLight.color.copy(NIGHT.moon); moonLight.intensity = NIGHT.moonI;
  scene.fog.color.copy(NIGHT.fog); renderer.toneMappingExposure = NIGHT.exp;
  if (scene.userData.stars) scene.userData.stars.material.opacity = 1;
}
function updateDawn(dt) {             // called after the ordinary camera: lifts it over the roofs to watch the sun rise in the east
  const d = game.dawn;
  d.t += dt;
  const k = smooth(clamp(d.t / 7, 0, 1));
  dawnSky.material.opacity = k;
  hemi.color.lerpColors(NIGHT.hemi, DAY.hemi, k); hemi.intensity = NIGHT.hemiI + (DAY.hemiI - NIGHT.hemiI) * k;
  moonLight.color.lerpColors(NIGHT.moon, DAY.moon, k); moonLight.intensity = NIGHT.moonI + (DAY.moonI - NIGHT.moonI) * k;
  scene.fog.color.lerpColors(NIGHT.fog, DAY.fog, k);
  renderer.toneMappingExposure = NIGHT.exp + (DAY.exp - NIGHT.exp) * k;
  if (scene.userData.stars) scene.userData.stars.material.opacity = 1 - k;
  const e = 1 - Math.exp(-1.3 * dt);
  d.pos.lerp(_dv.set(player.x - 20, 12.5, player.z + 6), e);
  d.at.lerp(_dv.set(player.x + 70, 11, player.z - 6), e);
  camera.position.copy(d.pos); camera.lookAt(d.at);
  dawnSky.position.copy(camera.position);
  const rise = smooth(clamp(d.t / 11, 0, 1));
  sunDisc.position.set(player.x + 470, -34 + rise * 62, player.z - 30);
  sunGlow.position.copy(sunDisc.position); sunGlow.material.opacity = 0.75 * k;
  moonLight.position.set(game.camX + 120, 14 + rise * 30, game.camZ - 12);      // long shadows thrown from the east
  if (d.t > 3.6 && !d.shown) { d.shown = true; finish(); play('rooster', 0.9); }      // the cock crows as the word appears
}
const _dv = new THREE.Vector3();
function finish(arrested) {
  game.mode = 'over';
  showAlbum();
  if (arrested) setTimeout(() => { if (game.mode === 'over') music(true, true, 'sad'); }, 500);      // killed or arrested: something sad and fragile. At dawn the cock crows and nothing else
  clearTimeout(startSlow.timer);
  $('over').classList.toggle('dawn', !arrested);
  if (engGain) engGain.gain.value = 0;
  const s = game.score;
  const won = !arrested && game.won && !game.free;
  $('big').textContent = s + ' / ' + GOAL;
  $('overTitle').textContent = arrested === 'burned' || arrested === 'shot' ? 'WASTED' : arrested ? 'BUSTED' : won ? 'MISSION COMPLETED' : 'MISSION FAILED';
  $('over').classList.toggle('won', won);
  $('overSub').textContent = won ? '夜明けまでに全部届けた' : arrested ? '' : '夜が明けた — あと ' + Math.max(0, GOAL - s) + ' 個';
  $('busted').classList.remove('on');          // the stamp gives way to the end screen
  document.body.classList.remove('playing');
  $('over').classList.remove('hidden');
}
// ---------- the comic shown before the very first run ----------
// the panels come in one after another by themselves; a tap brings the next one at once, and the button comes last
const INTRO_GAP = [0.3, 2.7, 2.4, 2.9, 2.6];
let introN = 0, introT = 0;
const introOpen = () => !$('intro').classList.contains('hidden');
function introStep() {
  clearTimeout(introT);
  if (introN >= 5) return;
  introN++;
  if (introN === 5) { $('intro').classList.add('end'); return; }
  $('intro').querySelector('.pn[data-n="' + introN + '"]').classList.add('on');
  if (introN === 2) play('crash', 0.5);
  introT = setTimeout(introStep, INTRO_GAP[introN] * 1000);
}
function introTap() { if (introN >= 5) introDone(); else introStep(); }
function introDone() {
  clearTimeout(introT);
  try { localStorage.setItem('santaIntro', '1'); } catch (e) {}
  $('intro').classList.add('hidden');
  start();
}
function begin() {
  let seen = false;
  try { seen = !!localStorage.getItem('santaIntro'); } catch (e) {}
  if ($('start').disabled) return;
  if (seen && !/[?&]intro\b/.test(location.search)) return start();
  initAudio();
  if (ac && ac.state === 'suspended') ac.resume();
  const el = $('intro');
  el.classList.remove('hidden', 'end');
  for (const pn of el.querySelectorAll('.pn')) pn.classList.remove('on');
  $('title').classList.add('hidden');
  introN = 0;
  introT = setTimeout(introStep, INTRO_GAP[0] * 1000);
}
try { if (!localStorage.getItem('santaIntro') || /[?&]intro\b/.test(location.search)) for (let n = 1; n <= 4; n++) new Image().src = './assets/comic/p' + n + '.jpg' + ['', '', '?v=2', '?v=3', '?v=2'][n]; } catch (e) {}      // have the panels ready before START is pressed
$('intro').addEventListener('click', (e) => { if (e.target.id !== 'introSkip' && e.target.id !== 'introGo' && introN < 5) introStep(); });
$('introSkip').addEventListener('click', introDone);
$('introGo').addEventListener('click', introDone);
$('start').addEventListener('click', begin);
$('retry').addEventListener('click', start);

// ---------- menu music on the title and result screens ("Up on a Housetop" and "Silent Night", Kevin MacLeod, CC BY 3.0) ----------
const menuMusic = new Audio('./assets/audio/housetop.mp3');
menuMusic.loop = true; menuMusic.volume = 0; menuMusic.preload = 'auto';
let musicTarget = 0;
setInterval(() => {                    // gentle fades in and out
  menuMusic.volume = clamp(menuMusic.volume + clamp(musicTarget * SET.master * SET.music - menuMusic.volume, -0.04, 0.04), 0, 1);
  if (musicTarget === 0 && menuMusic.volume < 0.01 && !menuMusic.paused) menuMusic.pause();
}, 60);
let musicTrack = 'housetop';             // 'housetop' for the title and the dawn, 'sad' ("Silent Night") when the night ends badly
function music(on, restart, track = 'housetop') {
  musicTarget = on ? (track === 'sad' ? 0.6 : 0.5) : 0;
  if (!on) return;
  if (track !== musicTrack) { musicTrack = track; menuMusic.src = './assets/audio/' + track + '.mp3?v=2'; menuMusic.volume = 0; }
  else if (restart) menuMusic.currentTime = 0;
  menuMusic.play().catch(() => {});
}
music(true);                           // browsers only allow this before a click on sites the player has used before...
const kickMusic = (e) => { if (game.mode === 'title' && menuMusic.paused && !(e.target.closest && e.target.closest('#start'))) music(true); };
addEventListener('pointerdown', kickMusic); addEventListener('keydown', kickMusic);      // ...otherwise it starts with the first touch or key on the title screen

// ---------- frame ----------
function angleLerp(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function update(dt) {
  const playing = game.mode === 'play';
  game.clock += dt;
  const free = playing && !player.anim && !player.climb && !player.photo;
  scopeTick(dt);
  const thr = free && !scope.on ? (keys.up ? 1 : 0) - (keys.down ? 1 : 0) : 0;      // eye to the scope: he stands still, and the keys move the cross instead
  const steer = !free || scope.on ? 0 : stick.on ? -clamp((Math.abs(stick.x) - 0.15) / 0.7, 0, 1) * Math.sign(stick.x) : (keys.left ? 1 : 0) - (keys.right ? 1 : 0);

  for (const c of police) { if (playing && c.police && !(c.disabled > 0) && !c.out) policeAI(c, dt); else c.ai = game.bust && game.bust.drive && c === game.bust.pc ? { thr: 0.55, steer: 0 } : null; }
  for (const c of cars) if (c.route0) { if (c.driver && !c.wreck && c !== player.car && game.mode !== 'title') trafficAI(c, dt); else c.ai = null; }
  for (const c of cars) {
    const me = c === player.car;
    if (c.sport) turboTick(c, dt, me && thr > 0 && keys.turbo);
    if (c.sport && !c.seen && playing && !player.car && !c.wreck && wantedLevel() < 2 && Math.hypot(c.x - player.x, c.z - player.z) < 12 && santaLine('revSee', 1)) c.seen = true;      // on foot, first sight of it
    updateCar(c, dt, me ? thr : c.ai ? c.ai.thr : 0, me ? steer : c.ai ? c.ai.steer : 0);
  }
  carsCollide();

  let speed = 0;
  santa.visible = !player.car && game.mode !== 'title' && !(game.bust && game.bust.inCar);
  if (game.death) updateDeath(dt);
  else if (game.blast) updateBlast(dt);
  else if (game.bust) updateBust(dt);
  else if (player.climb) updateClimb(dt);
  else if (player.anim) updateSteal(dt);
  else if (player.photo) { /* the photo scene places him */ }
  else if (player.car) {
    const c = player.car;
    player.x = c.x; player.z = c.z; player.h = c.h;
    speed = Math.hypot(c.vx, c.vz);
    seatFigure(santa, c);
    if (c.sleigh) { santa.visible = true; santa.scale.setScalar(1); santa.position.set(c.x, c.alt + SLEIGH_SEAT, c.z); }      // an open sleigh: he is seen driving it
    santa.userData.arms[0].rotation.x = -1.2 + steer * 0.4; santa.userData.arms[1].rotation.x = -1.2 - steer * 0.4;
  } else {
    player.h += steer * 3.0 * dt;
    const v = thr > 0 ? 8.5 : thr < 0 ? -4 : 0;
    player.x += Math.sin(player.h) * v * dt; player.z += Math.cos(player.h) * v * dt;
    if (!player.roof) resolve(player, 0.5);
    for (const c of cars) {       // do not walk through cars
      const dx = player.x - c.x, dz = player.z - c.z, d = Math.hypot(dx, dz);
      if (!player.roof && !(c.y > 1) && d < 2.1 && d > 1e-4) { player.x = c.x + (dx / d) * 2.1; player.z = c.z + (dz / d) * 2.1; }
    }
    player.walk += Math.abs(v) * dt * 1.6;
    const sw = v ? Math.sin(player.walk) * 0.8 : 0;
    pose(santa, sw, -sw, sw);
    if (player.roof) {            // kept on the roof, standing on its slope
      const r = player.roof;
      if (Math.abs(player.x - r.x) > r.w / 2 - 0.3 || Math.abs(player.z - r.z) > r.d / 2 - 0.3) leaveRoof(v);      // walked off the edge
      else {
        const ry = roofAt(r, player.x, player.z);
        if (ry !== null) { player.y = ry; player.rx = player.x; player.rz = player.z; }
        else {                    // nothing underfoot: a seam in the roof if there is roof again just ahead, otherwise the edge
          const dx = player.x - (player.rx ?? player.x), dz = player.z - (player.rz ?? player.z), dl = Math.hypot(dx, dz) || 1;
          const ahead = (k) => roofAt(r, player.x + (dx / dl) * k, player.z + (dz / dl) * k) !== null;
          if (!(dl < 1.4 && (ahead(0.6) || ahead(1.2)))) leaveRoof(v);
        }
      }
    }
    if (player.jv || player.jy > 0) {      // in the air
      player.jy = (player.jy || 0) + player.jv * dt; player.jv -= 22 * dt;
      if (player.jy <= 0) { player.jy = 0; player.jv = 0; sfx.bump(); puff(player.x, player.y + 0.1, player.z, 1, 1, 1, 1.5, 0.4); }
      else pose(santa, -0.5, 2.6, -0.9);
    }
    santa.position.set(player.x, player.y + (player.jy || 0) + (v && !player.jy ? Math.abs(Math.sin(player.walk)) * 0.12 : 0), player.z);
    santa.rotation.set(0, player.h, 0);
  }
  updateVictims(dt);
  updateHome(dt);
  updateTown(dt);
  if (Math.abs(camera.position.x) + Math.abs(camera.position.z) < 90) for (const m of critters) m.update(dt);
  for (let i = figures.length - 1; i >= 0; i--) {          // advance the animation of everyone visible and nearby
    const f = figures[i];
    if (!f.parent) { figures.splice(i, 1); continue; }
    if (!f.visible || f.userData.frozen) continue;
    if (Math.abs(f.position.x - camera.position.x) + Math.abs(f.position.z - camera.position.z) < 110) { f.userData.mixer.update(dt); if (f.userData.stout || f.userData.rig) stoutPose(f, dt); }
  }
  updateEnemies(dt, playing, speed);
  updateWeapons(dt, playing);
  updatePeds(dt, playing, speed);
  megaphone(); convo(); mutter(); morningCall(); waitingKid(); indoor(); adSeen(); chickenTalk(); copNear(); pumpRepair(dt); tankFire(dt); updateLogoShows(dt); churchCheck(); churchKey(dt); qrCheck(); fastTalk(dt); if ((game.free || game.won) && !SET.cops && game.crime) game.crime = 0; updateAmbient(dt);
  if (game.photo) updatePhoto(dt);
  updateDamage(dt);

  // presents in the air
  for (let i = flying.length - 1; i >= 0; i--) {
    const f = flying[i];
    f.t += dt / 0.75;
    const t = Math.min(f.t, 1);
    f.mesh.position.lerpVectors(f.from, f.to, t);
    f.mesh.position.y += Math.sin(t * Math.PI) * 9;
    f.mesh.rotation.x += dt * 9; f.mesh.rotation.z += dt * 6;
    if (t >= 1) { scene.remove(f.mesh); flying.splice(i, 1); if (playing) delivered(f.house); }
  }

  if (playing && !game.free) {
    game.time -= dt;
    if (game.time <= 0 && !game.won) { game.time = 0; startDawn(); }
  }
  if (game.free) { game.time = 599; dawnSky.position.copy(camera.position); }

  // camera
  const kc = 1 - Math.exp(-14 * dt);
  game.camX += (player.x - game.camX) * kc; game.camZ += (player.z - game.camZ) * kc;
  const camTarget = player.anim ? player.anim.car.h : player.h;
  if (!player.photo) game.camH = angleLerp(game.camH, camTarget, 1 - Math.exp(-4 * dt));      // the camera holds still for the photo, so they can turn and face it
  const dist = player.car ? 12 + speed * 0.16 : player.anim ? 9.5 : 8.5, flyAlt = player.car ? (player.car.heli ? player.car.alt : player.car.y || 0) : 0, height = (game.bust ? 9.5 : player.car ? 6 : 4.6) + flyAlt * 0.95;   // look down on the arrest so cars do not block the view
  const sx = Math.sin(game.camH), sz = Math.cos(game.camH);
  game.shake *= Math.exp(-6 * dt);
  game.quake = (game.quake || 0) * Math.exp(-2.4 * dt);
  const sh = game.shake * 0.8 + game.quake * 0.45;
  camera.position.set(game.camX - sx * dist + rand(-sh, sh), height + player.y * 0.75 + rand(-sh, sh), game.camZ - sz * dist + rand(-sh, sh) * 0.5);
  if (camera.position.y < 9) {
    const cx = camera.position.x, cz = camera.position.z;
    let t = 1;
    for (let k = 2; k <= 12; k++) {
      const u = k / 12, x = game.camX + (cx - game.camX) * u, z = game.camZ + (cz - game.camZ) * u;
      // on the ground any building in the way pulls the camera in; up on a roof only one that stands higher than the camera does (he is inside the footprint of the one he stands on)
      const up = player.roof || (player.climb && player.y > 2), cy = camera.position.y;
      const hit = up ? roofs.some((o) => o !== player.roof && o !== (player.climb && player.climb.house) && (o.flat ?? o.eave * 2) > cy - 1 && Math.abs(x - o.x) < o.w / 2 + 0.5 && Math.abs(z - o.z) < o.d / 2 + 0.5)
        : colliders.some((b) => b.x1 - b.x0 > 3 && x > b.x0 - 0.5 && x < b.x1 + 0.5 && z > b.z0 - 0.5 && z < b.z1 + 0.5);
      if (hit) { t = Math.max(0.15, (k - 1) / 12); break; }
    }
    game.camT += (t - game.camT) * Math.min(1, dt * (t < game.camT ? 25 : 3));
    camera.position.set(game.camX + (cx - game.camX) * game.camT, camera.position.y + (1 - game.camT) * 3.2, game.camZ + (cz - game.camZ) * game.camT);
  } else game.camT = 1;
  camera.lookAt(game.camX + sx * 5, 1.5 + player.y * 0.85 + flyAlt * 0.8, game.camZ + sz * 5);
  if (game.quake > 0.02) camera.rotateZ(rand(-1, 1) * game.quake * 0.045);
  scopeCamera();
  if (game.freeCam) { camera.position.copy(game.freeCam.pos); camera.lookAt(game.freeCam.at); }   // debugging: hold a fixed view

  if (game.mode === 'title') {          // before the game starts the camera drifts round the park
    const a = game.clock * 0.05 + 0.9;
    game.camX = 0; game.camZ = 0;
    camera.position.set(Math.cos(a) * 62, 20, Math.sin(a) * 62);
    camera.lookAt(0, 7, 0);
  }

  // the moon's shadow box follows the player
  moonLight.position.set(game.camX - 55, 95, game.camZ + 38);
  moonLight.target.position.set(game.camX, 0, game.camZ);
  if (game.photo && game.photo.cam) {       // the photo is framed from the front
    const ph = game.photo, e = 1 - Math.exp(-5 * dt);
    ph.cam.lerp(ph.camTo, e); ph.look.lerp(ph.mid, e);
    camera.position.copy(ph.cam); camera.lookAt(ph.look);
  }
  if (game.dawn) updateDawn(game.realDt ?? dt);      // the sun keeps real time while the town moves in slow motion

  // headlight follows the driven car
  if (player.car) {
    const f = { x: Math.sin(player.h), z: Math.cos(player.h) };
    headlight.intensity = 110;
    headlight.position.set(player.x + f.x * 2, 1.4, player.z + f.z * 2);
    headlight.target.position.set(player.x + f.x * 22, 0, player.z + f.z * 22);
  } else headlight.intensity = 0;

  // snow drifts in a box that follows the camera
  const p = snowPos, cxm = camera.position.x - SNOW_BOX / 2, czm = camera.position.z - SNOW_BOX / 2;
  for (let i = 0; i < SNOW_N; i++) {
    const k = i * 3;
    p[k + 1] -= (5 + (i % 5)) * dt;
    p[k] += Math.sin(i + p[k + 1] * 0.3) * dt * 1.2;
    if (p[k + 1] < 0) p[k + 1] += 40;
    p[k] = cxm + ((((p[k] - cxm) % SNOW_BOX) + SNOW_BOX) % SNOW_BOX);
    p[k + 2] = czm + ((((p[k + 2] - czm) % SNOW_BOX) + SNOW_BOX) % SNOW_BOX);
  }
  snowGeo.attributes.position.needsUpdate = true;

  beacon.material.opacity = 0.26 + Math.sin(game.clock * 4) * 0.08;
  const tw = Math.abs(Math.floor(game.clock / 0.6)) % 2;        // fairy lights twinkle in turn
  bulbMats[tw].color.setScalar(1.7); bulbMats[1 - tw].color.setScalar(0.7);

  // engine sound
  if (skidGain) { const k = skidAmt > 0 && player.car && game.mode === 'play' ? 0.45 : 0; skidGain.gain.value += (k - skidGain.gain.value) * Math.min(1, dt * (k ? 16 : 8)); skidAmt = 0; if (skidSrc) skidSrc.playbackRate.value = 0.97 + 0.05 * Math.sin(game.clock * 2.3); }      // tyres howling: only while they are actually sliding on tarmac
  if (engGain) {
    const on = playing && player.car;
    engGain.gain.value += ((on ? 0.3 : 0) - engGain.gain.value) * Math.min(1, dt * 8);
    if (engSrc) engSrc.playbackRate.value = 0.75 + speed / 26;          // revs follow the speed
    if (eng12) { const v12 = !!(player.car && (player.car.sport || player.car.sleigh)); engA.gain.value = v12 ? 0 : 1; eng12.gain.value = v12 ? 0.8 : 0; eng12Src.playbackRate.value = 0.8 + speed / 30; }
    const tune = playing && !!player.car && station < STATIONS.length;      // radio on while Santa is in a car, unless he switched it off
    const hot = tune && wantedLevel() >= 2 && (police.some((c) => c.police && Math.hypot(c.x - player.x, c.z - player.z) < 55) || officers.some((o) => !o.dead && Math.hypot(o.x - player.x, o.z - player.z) < 40));      // the law close by: the radio drops back so the chase can be heard
    const duck = tune && !hot, kd = Math.min(1, dt * 3);
    mix.ped.gain.value += ((duck ? 0.4 : 1) - mix.ped.gain.value) * kd; mix.amb.gain.value += ((duck ? 0.2 : 0.6) - mix.amb.gain.value) * kd;      // the town's hum sits under the radio and the talk
    if (tune && radio.paused) { if (!radio.src) radio.src = './assets/audio/' + RADIO[radioIx] + '.mp3'; radio.play().catch(() => {}); showRadio(); }
    else if (!tune && !radio.paused && radioGain.gain.value < 0.02) { radio.pause(); $('radio').classList.remove('on'); }
    radioGain.gain.value += ((tune ? (hot ? 0.2 : 0.9) : 0) - radioGain.gain.value) * Math.min(1, dt * 4);
    if (!playing) { sirenGain.gain.value = 0; heliGain.gain.value = 0; }
  }

  // hud
  if (game.target) {
    const dx = game.target.x - player.x, dz = game.target.z - player.z, d = Math.hypot(dx, dz);
    const rel = Math.atan2(dx, dz) - game.camH;
    $('arrow').style.transform = 'rotate(' + (-rel * 180 / Math.PI).toFixed(1) + 'deg)';
    $('dist').textContent = Math.round(d) + ' M';
    const hint = $('hint');
    let text = '';
    if (free) {
      const gap = gapTo(game.target);
      if (player.roof) text = player.roof === game.target && nearChimney(player.roof) ? '<b>SPACE</b> 煙突にプレゼントを入れる' : '';
      else if (!player.car && gap <= 4) text = '<b>SPACE</b> 屋根に跳び乗る';
      else if (player.car && player.car.sleigh && player.car.alt > 3) text = Math.hypot(player.car.x - game.target.chimney.x, player.car.z - game.target.chimney.z) <= 10 ? '<b>SPACE</b> 煙突にプレゼントを落とす' : '';      // from the sleigh it goes down from the air
      else if (player.car && player.car.heli && player.car.alt > 3) text = '';
      else if (player.car && gap <= 14) text = '<b>E</b> 降りて壁へ';
      else if (!player.car && nearestCar()) text = nearestCar().stolen ? '<b>E</b> 車に乗る' : '<b>E</b> 車を奪う';
    }
    if (MOBILE) text = text.replace('<b>SPACE</b>', '<b>跳ぶ</b>').replace('<b>E</b>', '<b>乗降</b>');      // on a phone the hints name the buttons, not keys
    if (text) { if (hint.innerHTML !== text) hint.innerHTML = text; hint.classList.add('on'); }
    else hint.classList.remove('on');
  }
  if ((game.mapTick = (game.mapTick || 0) + 1) % 3 === 0) {
    const cv = $('map'), g2 = cv.getContext('2d'), S2 = cv.width, k = S2 / (HALF * 2 + 16), mx = (x) => (x + HALF + 8) * k, mz = (z) => (z + HALF + 8) * k;
    g2.clearRect(0, 0, S2, S2);
    g2.fillStyle = 'rgba(8, 10, 24, .62)'; g2.fillRect(0, 0, S2, S2);
    g2.strokeStyle = 'rgba(243, 238, 228, .3)'; g2.lineWidth = ROAD * k * 0.55;
    g2.beginPath();
    for (let i = 0; i <= N; i++) {
      const c = roadC(i);
      g2.moveTo(mx(-HALF), mz(c)); g2.lineTo(mx(HALF), mz(c));
      for (let l = 0; l < N; l++) if (!CLOSED.some((s) => s.k === i && s.l === l)) { g2.moveTo(mx(c), mz(roadC(l))); g2.lineTo(mx(c), mz(roadC(l + 1))); }
    }
    g2.stroke();
    g2.fillStyle = 'rgba(243, 238, 228, .17)';
    for (const r of roofs) if (r.bld && r.w > 5 && r.d > 5) g2.fillRect(mx(r.x - r.w / 2), mz(r.z - r.d / 2), r.w * k, r.d * k);
    const dot = (x, z, r, col) => { g2.fillStyle = col; g2.beginPath(); g2.arc(mx(x), mz(z), r, 0, 6.3); g2.fill(); };
    for (const pk of pickups) dot(pk.x, pk.z, 2.2, '#9aa4b4');
    for (const c of caches) if (c.wait <= 0) dot(c.x, c.z, 1.7, '#ffd45e');
    for (const k of medkits) if (k.wait <= 0) dot(k.x, k.z, 2.6, k.vest ? '#6ab8ff' : '#5cff8a');
    if (game.target) { g2.fillStyle = game.gold ? '#ff5ad0' : '#e6c170'; g2.fillRect(mx(game.target.x) - 4, mz(game.target.z) - 4, 8, 8); }
    const flash = Math.floor(game.clock * 4) % 2 ? '#ff3b3b' : '#4a7dff';
    for (const c of police) if (c.police) dot(c.x, c.z, c.tank ? 4.5 : 3, flash);
    for (const o of officers) if (!o.dead) dot(o.x, o.z, 2, flash);
    if (heli && !heli.dead) { g2.strokeStyle = flash; g2.lineWidth = 1.5; g2.beginPath(); g2.arc(mx(heli.x), mz(heli.z), 5, 0, 6.3); g2.stroke(); }
    g2.save(); g2.translate(mx(player.x), mz(player.z)); g2.rotate(-player.h + Math.PI);
    g2.fillStyle = '#fff'; g2.beginPath(); g2.moveTo(0, -7); g2.lineTo(5, 6); g2.lineTo(0, 3); g2.lineTo(-5, 6); g2.closePath(); g2.fill(); g2.restore();
  }
  const tm = $('time');
  const sec = Math.ceil(game.time);
  tm.textContent = game.free ? 'FREE' : Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  const crit = game.mode === 'play' && game.time <= 10;
  tm.classList.toggle('low', game.time < 15); tm.classList.toggle('crit', crit);
  $('alarm').classList.toggle('on', crit);
  if (crit) {                              // the last ten seconds: a tick and a jolt of the clock every second, and Santa notices
    if (sec !== game.tickSec) { game.tickSec = sec; play('tick', 0.9, sec <= 3 ? 1.25 : 1); tm.classList.remove('beat'); void tm.offsetWidth; tm.classList.add('beat'); }
    if (!game.lateSaid) {                  // the first time tonight he always says something; after that only now and then, and never the same line
      game.lateSaid = true;
      if (Math.random() < 0.3) { const ix = draw1('santa_late', SANTA.late.length); if (ix) santaMust(SANTA.late[ix - 1][0], SANTA.late[ix - 1][1]); }
    }
  } else { game.tickSec = -1; if (game.time > 14) game.lateSaid = false; }
  if (player.car && player.car.fuse > 0 && !player.car.warned) { player.car.warned = true; santaSays('fire', 0.7); }
  $('score').innerHTML = String(game.score).padStart(2, '0') + '<i>/' + GOAL + '</i>';
  const lv = String(wantedLevel()), st = $('stars');
  if (st.dataset.lv !== lv) { st.dataset.lv = lv; st.innerHTML = [0, 1, 2, 3, 4].map((i) => '<span' + (i < +lv ? ' class="on"' : '') + '>★</span>').join(''); }
}

// bloom so that windows, fairy lights and headlamps glow; dropped automatically on slow machines
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.38, 0.5, 1.0));
composer.addPass(new OutputPass());
// how much the picture costs, in steps: 0 everything; 1 fewer pixels; 2 no shadows; 3 no bloom; 4 fewer pixels still.
// It starts at the top (phones at 3) and steps down by itself when the frames come slowly; the menu's light mode starts it at 3.
let tier = MOBILE || SET.lite ? 3 : 0, fancy = tier < 3, slowFor = 0;
function setTier(n) {
  tier = clamp(n, 0, 4); fancy = tier < 3;
  moonLight.castShadow = tier < 2 && !MOBILE;
  let base = Math.min(devicePixelRatio, MOBILE ? 1.5 : 2);
  if (innerWidth * innerHeight * base * base > 4.2e6) base = Math.max(1, Math.sqrt(4.2e6 / (innerWidth * innerHeight)));      // a very large window is not drawn at twice its size
  const r = [base, Math.min(base, 1.25), 1, MOBILE ? base : 1, MOBILE ? 1 : 0.8][tier];
  if (renderer.getPixelRatio() !== r) renderer.setPixelRatio(r);
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(r);
  composer.setSize(innerWidth, innerHeight);
}
function draw() {
  if (fancy) composer.render(); else renderer.render(scene, camera);
  cullTick();
}
// people and animals are drawn with their bones, and those were always drawn, wherever the camera looked. Each gets a generous sphere round it
// (measured once, in the pose it has then), so the ones behind the camera or out of the shadow box are skipped like everything else.
let cullAt = 0;
function cullTick() {
  if (performance.now() < cullAt) return;
  cullAt = performance.now() + 1500;
  let n = 0;
  scene.traverse((o) => {
    if (!o.isSkinnedMesh || o.frustumCulled || n >= 8) return;
    let shown = true; for (let q = o; q; q = q.parent) if (!q.visible) { shown = false; break; }
    if (!shown) return;                // measured when it is on stage, never in a pose it does not have yet
    n++;
    o.skeleton.update(); o.computeBoundingSphere();
    const bs = o.boundingSphere;
    if (!bs || !(bs.radius > 1e-6) || !isFinite(bs.radius)) { o.boundingSphere = null; return; }
    bs.radius *= 2.2;
    o.frustumCulled = true;
  });
  if (n >= 8) cullAt = 0;              // more waiting: go on next frame
}
function resize() {
  setTier(tier);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
reset();

let last = performance.now(), last0 = last;
// the moment Santa is killed, arrested or beaten by the dawn, the world drops into slow motion before the word appears
function startSlow(kind, word) {
  game.slowmo = { t: 0 };
  document.body.classList.remove('fx-wasted', 'fx-busted');
  if (kind !== 'dawn') { document.body.classList.add('fx-' + kind); play('sting', 0.9); }
  const st = $('busted');
  st.classList.remove('on'); st.classList.toggle('dawn', kind === 'dawn'); st.classList.toggle('long', word.length > 8); st.classList.toggle('won', word.startsWith('MISSION')); st.textContent = word;
  clearTimeout(startSlow.timer);
  startSlow.timer = setTimeout(() => { if (game.slowmo) st.classList.add('on'); }, 520);
}
function endSlow() { game.slowmo = null; clearTimeout(startSlow.timer); document.body.classList.remove('fx-wasted', 'fx-busted'); $('busted').classList.remove('dawn', 'won'); }
function slowScale(dt) {
  const m = game.slowmo;
  if (!m) return 1;
  m.t += dt;
  return m.t < 0.15 ? 1 - 0.82 * (m.t / 0.15) : m.t < 2.3 ? 0.18 : Math.min(0.6, 0.18 + (m.t - 2.3) * 0.7);
}
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  const raw = (now - last0) / 1000;
  last0 = now;
  if (raw < 0.2 && game.mode === 'play' && !game.paused) slowFor = raw > 0.026 ? slowFor + raw : Math.max(Math.min(slowFor, 0), slowFor - raw);
  if (slowFor > 2 && tier < 4) { setTier(tier + 1); slowFor = -1.5; }      // two seconds' worth of slow frames: one step down, then a moment to see whether that was enough
  game.realDt = dt;
  if (!window.__pause && !game.paused && !(MOBILE && innerHeight > innerWidth && game.mode === 'play')) update(dt * slowScale(dt));      // debugging: freeze the world for a screenshot
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// for debugging in the console
$('start').disabled = false;
$('start').textContent = 'START';
window.__g = { explode, skid: () => ({ n: skidI, amt: skidAmt, gain: skidGain && skidGain.gain.value }), tier: () => tier, setTier, caches, scope, setScope, sniperBox: () => sniperBox, logoReset: () => { logoAt = -1e9; }, stunt: () => ({ RAMP, DECK }), key: (v) => (v === undefined ? hasKey : (hasKey = v)), adHold: () => adHold, CHEATS, runCheat, churchDoor: () => churchDoor, qrSpot: () => qrSpot, CLIPS_ELK, MAX_DAMAGE, chickenSpot: () => chickenSpot, lineCh, screams, adSpots, camera, usedLines, vox, santaLine, santaSays, santaSound, santaCh, grunt, chat, hitCry, peds, amb, VOX, cry, mutter, freeRoam, missionDone, delivered, openMenu, roofs, pumps, caches, colliders, makeFigure, figures, santa, STOUT_POSE, album, snapPhoto, startPhoto, startDawn, hurt, busted, gunModel, makeCar, held, medkits, MODELS, rockets, draw, isFancy: () => fancy, peds, addDamage, pickups, tracers, WEAPONS, game, player, cars, houses, victims, police, keys, use, throwPresent, start, update, renderer, scene, camera };
