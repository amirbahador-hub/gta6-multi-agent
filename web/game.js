// Palm Harbor — a small open-world crime-game-style city where every main character is a Claude agent.
// This file is only the "screen": the characters' brains are the Python agents (npc_server.py).
// What they decide to DO (follow, flee, fight, walk away, walk to someone) comes in via /api/state -> actions.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const loadTxt = (t) => ($("loadtxt").textContent = t);
const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const CHARS = await (await fetch("/api/characters")).json();
const FLOOR = 0.2; // top of the sidewalks

// ================= renderer, sky, light =================
const renderer = new THREE.WebGLRenderer({ canvas: $("c"), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 600);

scene.background = (() => {
  const c = document.createElement("canvas"); c.width = 4; c.height = 512;
  const g = c.getContext("2d"), grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, "#1d1b4f"); grd.addColorStop(0.35, "#7b3f8c"); grd.addColorStop(0.55, "#e0607e"); grd.addColorStop(0.72, "#ffa36c"); grd.addColorStop(1, "#ffd9a0");
  g.fillStyle = grd; g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
scene.fog = new THREE.Fog(0xf3a37a, 60, 230);
scene.add(new THREE.HemisphereLight(0xffd2b0, 0x3d3050, 1.15));
const sun = new THREE.DirectionalLight(0xffb070, 3.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 1, far: 200 });
sun.shadow.bias = -0.0004;
scene.add(sun, sun.target);
const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(14, 40), new THREE.MeshBasicMaterial({ color: 0xffe2a0, fog: false }));
sunDisc.position.set(260, 30, -40); sunDisc.lookAt(0, 20, 0); scene.add(sunDisc);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.45, 0.55, 0.82));
composer.addPass(new OutputPass());

// ================= helpers =================
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
function box(w, h, d, m, x, y, z, parent = scene) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m instanceof THREE.Material ? m : mat(m));
  mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh;
}
const shadowAll = (o) => o.traverse((c) => { if (c.isMesh) c.castShadow = c.receiveShadow = true; });
const FACE = { "+z": 0, "-z": Math.PI, "+x": Math.PI / 2, "-x": -Math.PI / 2 };

const gltf = new GLTFLoader(), gltfCache = {};
async function kit(path) {
  if (!gltfCache[path]) gltfCache[path] = gltf.loadAsync(`/web/assets/kenney/${path}.glb`).then((g) => g.scene);
  return (await gltfCache[path]).clone(true);
}

// ================= the city =================
const T = 8;                      // one road tile = 8 m
const ROADS = [-48, -16, 16, 48]; // road center lines (both directions)
const S = 6;                      // building scale
const solids = [];                // [minX, maxX, minZ, maxZ] — can't walk or drive through
const lots = [];                  // buildings, for the radar

async function place(path, x, z, face, scale = S, solid = true, y = 0.15) {
  const o = await kit(path);
  o.scale.setScalar(scale);
  o.rotation.y = FACE[face] ?? face;
  o.position.set(x, y, z);
  shadowAll(o); scene.add(o);
  if (solid) { const b = new THREE.Box3().setFromObject(o); const r = [b.min.x, b.max.x, b.min.z, b.max.z]; solids.push(r); lots.push(r); }
  return o;
}

function neonSign(text, color, x, y, z, face, w = 6) {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 192;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(10,8,14,.92)"; g.fillRect(0, 0, 1024, 192);
  g.font = "italic 900 104px Impact, 'Arial Black', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.shadowColor = color; g.shadowBlur = 30; g.fillStyle = color; g.fillText(text, 512, 100);
  g.shadowBlur = 0; g.fillStyle = "#fff"; g.globalAlpha = 0.5; g.fillText(text, 512, 100);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.1875), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.6 }));
  m.position.set(x, y, z); m.rotation.y = FACE[face]; scene.add(m); return m;
}

const leafGeo = (() => { const s = new THREE.Shape(); s.moveTo(0, 0); s.quadraticCurveTo(1.6, 0.6, 3.8, 0); s.quadraticCurveTo(1.6, -0.6, 0, 0); const g = new THREE.ShapeGeometry(s, 6); g.rotateX(-Math.PI / 2); return g; })();
const leafMat = mat(0x3c7d3a, { side: THREE.DoubleSide }), trunkMat = mat(0x8a6a4a, { roughness: 1 });
function palm(x, z, h = rnd(7, 10)) {
  const g = new THREE.Group(); g.position.set(x, FLOOR, z); scene.add(g);
  const lx = rnd(-0.3, 0.3), lz = rnd(-0.3, 0.3), pts = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(new THREE.Vector3(Math.sin(t * 1.4) * lx * h * 0.4, t * h, Math.sin(t * 1.4) * lz * h * 0.4)); }
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.2, 8), trunkMat); trunk.castShadow = true; g.add(trunk);
  for (let i = 0; i < 9; i++) {
    const pivot = new THREE.Group(); pivot.position.copy(pts[8]); pivot.rotation.y = (i / 9) * Math.PI * 2 + rnd(-0.2, 0.2);
    const leaf = new THREE.Mesh(leafGeo, leafMat); leaf.castShadow = true; leaf.rotation.z = -rnd(0.25, 0.7); pivot.add(leaf); g.add(pivot);
  }
}

async function buildCity() {
  loadTxt("paving the roads…");
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), mat(0x7d8a5a, { roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const walk = mat(0xb9b3aa, { roughness: 0.95 });
  for (const bx of [-32, 0, 32]) for (const bz of [-32, 0, 32]) box(24, FLOOR, 24, walk, bx, FLOOR / 2, bz).castShadow = false;
  for (const [x, z, w, d] of [[0, -56, 112, 8], [0, 56, 112, 8], [-56, 0, 8, 120]]) box(w, FLOOR, d, walk, x, FLOOR / 2, z).castShadow = false;
  const sand = new THREE.Mesh(new THREE.PlaneGeometry(60, 400), mat(0xe8cf9a, { roughness: 1 }));
  sand.rotation.x = -Math.PI / 2; sand.position.set(82, 0.05, 0); sand.receiveShadow = true; scene.add(sand);
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(500, 600, 80, 80), new THREE.MeshStandardMaterial({ color: 0x1f6f8b, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.93 }));
  ocean.rotation.x = -Math.PI / 2; ocean.position.set(345, 0.25, 0); scene.add(ocean); window._ocean = ocean;
  box(6, 0.4, 80, 0x8b5e3c, 58, 0.2, 0).castShadow = false; // boardwalk

  const jobs = [];
  for (let x = -56; x <= 56; x += T) for (let z = -56; z <= 56; z += T) {
    const onX = ROADS.includes(x), onZ = ROADS.includes(z);
    if (onX && onZ) jobs.push(place("roads/road-crossroad", x, z, "+z", T, false, 0));
    else if (onZ) jobs.push(place("roads/road-straight", x, z, "+z", T, false, 0));
    else if (onX) jobs.push(place("roads/road-straight", x, z, "+x", T, false, 0));
  }
  await Promise.all(jobs);

  loadTxt("building downtown…");
  const B = (n) => `commercial/building-${n}`, L = (n) => `commercial/${n}`, H = (n) => `suburban/building-type-${n}`;
  await Promise.all([
    // downtown
    place(B("skyscraper-d"), -5.5, -5.5, "-x"), place(B("skyscraper-b"), 5.5, -5.5, "+x"),
    place(B("skyscraper-c"), -5.5, 5.5, "-x"), place(B("skyscraper-e"), 5.5, 5.5, "+x"),
    // Ocean Ave block: Rosa's store
    place(B("a"), 26.5, 2, "-x"), place(B("h"), 26.5, -7, "-x"), place(B("g"), 37.5, 5.5, "+x"), place(B("b"), 37.5, -5.5, "+x"),
    // uptown: Tony
    place(B("d"), 2, -26.5, "+z"), place(B("f"), -7, -26.5, "+z"), place(B("l"), -5.5, -37.5, "-z"), place(B("m"), 5.5, -37.5, "-z"),
    // south: the Rusty Anchor
    place(B("c"), -5, 26.5, "-z"), place(B("i"), 6, 27.5, "-z"), place(B("e"), -5.5, 37.5, "+z"), place(B("a"), 5.5, 37.5, "+z"),
    // Jade's garage
    place(B("k"), 32, 27, "-z"), place(B("b"), 26.5, 37.5, "+z"), place(B("d"), 37.5, 37.5, "+z"),
    // north-east + south-west
    place(B("skyscraper-a"), 26.5, -26.5, "-x"), place(B("n"), 36, -31, "+x"), place(B("j"), 31, -38.5, "-z"),
    place(B("skyscraper-b"), -26.5, 26.5, "-x"), place(B("j"), -35, 31, "+x"), place(B("h"), -27, 37.5, "+z"),
    // Ray's corner
    place(`commercial/low-detail-building-c`, -27, -27, "+x"), place(`commercial/low-detail-building-f`, -37.5, -27, "-x"), place(`commercial/low-detail-building-wide-a`, -32, -38, "-z"),
    place("roads/dumpster", -22, -18.5, "+x", 4),
    // suburbs: Agnes
    place(H("b"), -27.5, 4, "+x"), place(H("c"), -27.5, -6.5, "+x"), place(H("d"), -37.5, 5.5, "-x"), place(H("e"), -37.5, -5.5, "-x"),
    // outer ring
    ...[-40, -24, -8, 8, 24, 40].map((x) => place(L(pick(["low-detail-building-a", "low-detail-building-b", "low-detail-building-d", "low-detail-building-g"])), x, -56.5, "+z")),
    ...[-40, -24, -8, 8, 24, 40].map((x) => place(L(pick(["low-detail-building-e", "low-detail-building-h", "low-detail-building-k", "low-detail-building-i"])), x, 56.5, "-z")),
    ...[-40, -24, -8, 8, 24, 40].map((z) => place(H(pick(["a", "f", "g", "h", "k"])), -56.5, z, "+x")),
  ]);

  loadTxt("planting palm trees…");
  for (const [x, z] of [[-22.5, 10], [-22.5, -1], [-22.5, -10], [-42, 10], [-42, -10], [-32, 0]]) place("suburban/tree-large", x, z, 0, 7, false);
  for (let z = -52; z <= 52; z += 9) palm(53.5, z);
  for (let i = 0; i < 18; i++) palm(rnd(62, 74), rnd(-70, 70));
  for (const z of [-28, -4, 20]) for (const x of [-20.6, 20.6]) palm(x, z, rnd(6, 8));
  const lights = [];
  for (const bx of [-32, 0, 32]) for (const bz of [-32, 0, 32]) {
    for (const [x, z, f, dx, dz] of [[bx - 11.3, bz + 3, "-x", -1, 0], [bx + 11.3, bz - 3, "+x", 1, 0], [bx - 3, bz - 11.3, "-z", 0, -1], [bx + 3, bz + 11.3, "+z", 0, 1]]) {
      lights.push(place("roads/light-curved", x, z, f, 6.5, false));
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe6b0 }));
      bulb.position.set(x + dx * 1.2, 4.3, z + dz * 1.2); scene.add(bulb);
    }
  }
  for (const x of ROADS) for (const z of ROADS) lights.push(place("roads/traffic-light", x + 4.6, z + 4.6, Math.PI * 0.25, 6, false));
  await Promise.all(lights);

  neonSign("ROSA'S 24/7", "#ff3b6b", 23.6, 4.4, 2, "-x", 5);
  neonSign("VITALE PAWN & LOANS", "#ffd23f", 2, 5.2, -23.5, "+z", 6);
  neonSign("THE RUSTY ANCHOR", "#3ddcff", -5, 4.4, 23.4, "-z", 6);
  neonSign("JADE'S GARAGE", "#ff2e88", 32, 6.6, 23.6, "-z", 8);
  neonSign("PALM HARBOR PD", "#4d7cff", 10.4, 3.2, 0.5, "+x", 4);
  neonSign("PALM HARBOR CLINIC", "#4cc9f0", 23.6, 4.4, -26.5, "-x", 6);
}

// ================= people =================
// Real people: Mixamo FBX files in web/assets/people/<key>.fbx + animations in web/assets/anims/<name>.fbx.
// Until those exist, a simple stand-in body is used.
const fbx = new FBXLoader();
async function tryFBX(url) { try { const r = await fetch(url, { method: "HEAD" }); return r.ok ? await fbx.loadAsync(url) : null; } catch { return null; } }

const ANIMS = {};
async function loadAnims() {
  loadTxt("loading animations…");
  await Promise.all(["idle", "walk", "run", "talk", "punch", "hit", "fall", "scared", "wave"].map(async (n) => {
    const f = await tryFBX(`/web/assets/anims/${n}.fbx`); if (f?.animations?.length) ANIMS[n] = f.animations[0];
  }));
}
function retarget(clip, model) {
  // Mixamo names bones "mixamorig:Hips", "mixamorigHips" or "mixamorig11Hips" depending on the export: compare the part after it
  const base = (n) => n.split(":").pop().replace(/^mixamorig\d*/, "");
  const bones = {}; model.traverse((o) => { if (o.isBone && !(base(o.name) in bones)) bones[base(o.name)] = o.name; });
  const c = clip.clone();
  c.tracks = c.tracks.map((t) => {
    const i = t.name.lastIndexOf("."), node = t.name.slice(0, i), prop = t.name.slice(i + 1);
    const target = bones[base(node)];
    if (!target || (prop === "position" && base(node) !== "Hips")) return null;
    t = t.clone(); t.name = `${target}.${prop}`;
    if (prop === "position") { const v = t.values; for (let k = 0; k < v.length; k += 3) { v[k] = v[0]; v[k + 2] = v[2]; } } // keep "in place"
    return t;
  }).filter(Boolean);
  return c;
}

function standIn(shirt, { skin = 0xd9a77e, hair = 0x2b1d14, pants = 0x2d3047, height = 1.8, hat = null, bulk = 1 } = {}) {
  const g = new THREE.Group(), k = height / 1.8, sm = (c) => mat(c, { roughness: 0.7 });
  const limb = (r, len, color) => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 12), sm(color)); m.castShadow = true; m.position.y = -len / 2 - r; const p = new THREE.Group(); p.add(m); return p; };
  const hips = new THREE.Group(); hips.position.y = 0.95 * k; g.add(hips); g.hipsY = hips.position.y;
  g.legs = [limb(0.085 * bulk, 0.72 * k, pants), limb(0.085 * bulk, 0.72 * k, pants)];
  g.legs[0].position.x = -0.11 * bulk; g.legs[1].position.x = 0.11 * bulk; hips.add(...g.legs);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2 * bulk, 0.38 * k, 6, 14), sm(shirt)); torso.position.y = 0.36 * k; torso.scale.z = 0.7; torso.castShadow = true; hips.add(torso);
  g.arms = [limb(0.06 * bulk, 0.56 * k, shirt), limb(0.06 * bulk, 0.56 * k, shirt)];
  g.arms[0].position.set(-0.29 * bulk, 0.62 * k, 0); g.arms[1].position.set(0.29 * bulk, 0.62 * k, 0); hips.add(...g.arms);
  for (const a of g.arms) { const hand = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), sm(skin)); hand.position.y = -0.62 * k; a.add(hand); }
  g.head = new THREE.Group(); g.head.position.y = 0.86 * k; hips.add(g.head);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 14), sm(skin)); head.scale.set(0.9, 1.08, 0.95); head.castShadow = true; g.head.add(head);
  const hr = new THREE.Mesh(new THREE.SphereGeometry(0.137, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), sm(hair)); hr.rotation.x = -0.25; g.head.add(hr);
  if (hat) { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.1, 16), sm(hat)); h.position.y = 0.12; const v = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.12), sm(0x111111)); v.position.set(0, 0.08, 0.15); g.head.add(h, v); }
  g.hips = hips; return g;
}

class Person {
  constructor(obj, { height = 1.8 } = {}) {
    this.root = new THREE.Group(); this.root.add(obj); scene.add(this.root);
    this.obj = obj; this.state = "idle"; this.t = rnd(0, 10);
    if (obj.isObject3D && obj.animations !== undefined && !obj.hips) {
      const b = new THREE.Box3().setFromObject(obj); obj.scale.multiplyScalar(height / (b.max.y - b.min.y)); shadowAll(obj);
      this.mixer = new THREE.AnimationMixer(obj); this.actions = {};
      for (const [n, clip] of Object.entries(ANIMS)) this.actions[n] = this.mixer.clipAction(retarget(clip, obj));
      for (const n of ["punch", "hit", "wave"]) this.actions[n]?.setLoop(THREE.LoopOnce);
      if (this.actions.fall) { this.actions.fall.setLoop(THREE.LoopOnce); this.actions.fall.clampWhenFinished = true; }
      this.cur = null; this.play("idle");
    }
  }
  get position() { return this.root.position; }
  play(n) {
    this.state = n;
    if (!this.actions) return;
    const a = this.actions[n] || this.actions[{ run: "walk", talk: "idle", scared: "run", wave: "idle" }[n]] || this.actions.walk && n === "scared" && this.actions.walk || this.actions.idle;
    if (!a || a === this.cur) return;
    a.reset().fadeIn(0.2).play(); if (this.cur) this.cur.fadeOut(0.2); this.cur = a;
  }
  oneShot(n, then = "idle") {
    clearTimeout(this._os);
    if (this.actions?.[n]) { this.play(n); this._os = setTimeout(() => this.play(then), this.actions[n].getClip().duration * 1000 - 150); }
    else { this.state = n; this._os = setTimeout(() => (this.state = then), 420); }
  }
  update(dt) {
    this.t += dt;
    if (this.mixer) return this.mixer.update(dt);
    const o = this.obj, s = this.state, fast = s === "run" || s === "scared";
    const sw = s === "walk" || fast ? Math.sin(this.t * (fast ? 13 : 8.5)) * (fast ? 0.95 : 0.55) : 0;
    o.legs[0].rotation.x = sw; o.legs[1].rotation.x = -sw;
    o.arms[0].rotation.x = -sw; o.arms[1].rotation.x = sw; o.arms[0].rotation.z = o.arms[1].rotation.z = 0;
    if (s === "punch") o.arms[1].rotation.x = -1.7;
    if (s === "hit") o.hips.rotation.x = -0.25; else o.hips.rotation.x = 0;
    if (s === "talk") { o.arms[1].rotation.x = -0.4 + Math.sin(this.t * 5) * 0.25; o.head.rotation.z = Math.sin(this.t * 6) * 0.05; } else o.head.rotation.z = 0;
    if (s === "wave") o.arms[1].rotation.z = 2.6 + Math.sin(this.t * 12) * 0.3;
    if (s === "scared") { o.arms[0].rotation.z = -0.9; o.arms[1].rotation.z = 0.9; }
    o.hips.position.y = o.hipsY + Math.abs(sw) * 0.04;
    o.rotation.x = THREE.MathUtils.lerp(o.rotation.x, s === "fall" ? -Math.PI / 2 : 0, 0.15);
    o.position.y = s === "fall" ? 0.15 : 0;
  }
}

function nameTag(text, color) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 80;
  const g = c.getContext("2d"); g.font = "bold 40px Arial, sans-serif"; g.textAlign = "center";
  g.lineWidth = 7; g.strokeStyle = "rgba(0,0,0,.8)"; g.strokeText(text, 256, 54); g.fillStyle = color; g.fillText(text, 256, 54);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, fog: false }));
  s.scale.set(2.6, 0.4, 1); s.position.y = 2.3; return s;
}
function dots() {
  const c = document.createElement("canvas"); c.width = 128; c.height = 64;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.beginPath(); g.roundRect(4, 4, 120, 48, 22); g.fill();
  g.fillStyle = "#333"; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(40 + i * 24, 28, 7, 0, 7); g.fill(); }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(0.8, 0.4, 1); s.position.y = 2.65; s.visible = false; return s;
}

const LOOKS = {
  rosa: { skin: 0xb5764a, hair: 0x1b1010, pants: 0x3a2e39, height: 1.62 },
  brooks: { skin: 0xe9b98d, hair: 0x6b5a48, pants: 0x1d2b4a, hat: 0x1d2b4a, height: 1.85, bulk: 1.15 },
  mikey: { skin: 0xe3b08a, hair: 0x111111, pants: 0x4a4a4a, height: 1.74, bulk: 1.1 },
  agnes: { skin: 0xf0d0b5, hair: 0xdedede, pants: 0x6d597a, height: 1.58 },
  tony: { skin: 0xd9a77e, hair: 0x0e0e0e, pants: 0x1f1f2a, height: 1.95, bulk: 1.3 },
  doc: { skin: 0x6b4226, hair: 0x111111, pants: 0x4cc9f0, height: 1.7 },
  earl: { skin: 0x7a4a2e, hair: 0x1a1a1a, pants: 0x3b3b3b, height: 1.85, bulk: 1.1 },
  jade: { skin: 0xf0c8a0, hair: 0x111111, pants: 0x222222, height: 1.66 },
  chloe: { skin: 0xf3cba5, hair: 0xe8c46a, pants: 0xf7f7f7, height: 1.68 },
  ray: { skin: 0xc99a6e, hair: 0x9a9a9a, pants: 0x5a4a3a, height: 1.76 },
};

const npcs = {}, byName = {};
async function spawnCast() {
  loadTxt("waking up the locals…");
  await Promise.all(Object.entries(CHARS).map(async ([key, c]) => {
    const look = LOOKS[key] || {};
    const model = (await tryFBX(`/web/assets/people/${key}.fbx`)) || standIn(new THREE.Color(c.color).getHex(), look);
    const p = new Person(model, { height: look.height || 1.8 });
    p.position.set(c.pos[0], FLOOR, c.pos[2]); p.root.rotation.y = rnd(0, 6);
    p.tag = nameTag(c.name.replace(/'.*?' /, ""), c.color); p.root.add(p.tag);
    p.dots = dots(); p.root.add(p.dots);
    Object.assign(p, { key, info: c, home: new THREE.Vector3(c.pos[0], FLOOR, c.pos[2]), action: { action: "stay" }, actT: 0, speaking: false, thinking: false });
    npcs[key] = p; byName[c.name] = p;
  }));
}

// ambient pedestrians (not agents — just life on the sidewalks)
const peds = [];
async function spawnPeds() {
  const shirts = [0xe9c46a, 0x264653, 0xf4a261, 0x8ab17d, 0xe76f51, 0x6d6875, 0xb5838d, 0x219ebc, 0xffb703, 0xfefae0];
  const files = []; for (let i = 1; i <= 8; i++) { const f = await tryFBX(`/web/assets/people/ped${i}.fbx`); if (f) files.push(f); }
  for (let i = 0; i < 18; i++) {
    const bx = pick([-32, 0, 32]), bz = pick([-32, 0, 32]), r = 10.7;
    const loop = [[bx - r, bz - r], [bx + r, bz - r], [bx + r, bz + r], [bx - r, bz + r]];
    if (Math.random() < 0.5) loop.reverse();
    const h = rnd(1.6, 1.9);
    const model = files.length ? SkeletonUtils.clone(pick(files)) : standIn(pick(shirts), { skin: pick([0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac]), hair: pick([0x111111, 0x3b2a20, 0x6b4f2a, 0xd9c27a]), height: h, pants: pick([0x22223b, 0x3a3a3a, 0x6b705c, 0x1d3557]) });
    if (files.length) model.animations = [];
    const p = new Person(model, { height: h });
    const k = Math.floor(rnd(0, 4)); p.position.set(loop[k][0], FLOOR, loop[k][1]);
    Object.assign(p, { loop, next: (k + 1) % 4, speed: rnd(1.2, 1.7), scared: 0, down: 0 });
    p.play("walk"); peds.push(p);
  }
}

// ================= cars =================
const cars = [], LANE = 2.1;
async function makeCar(type, x, z, heading, opts = {}) {
  const o = await kit(`cars/${type}`); o.scale.setScalar(1.4); shadowAll(o);
  const g = new THREE.Group(); g.add(o); g.position.set(x, 0.42, z); g.rotation.y = heading; scene.add(g);
  const car = { g, type, speed: 0, heading, traffic: false, stolen: false, ...opts }; cars.push(car); return car;
}
async function spawnCars() {
  loadTxt("starting traffic…");
  const types = ["sedan", "suv", "van", "hatchback-sports", "sedan-sports", "suv-luxury", "delivery", "truck", "sedan", "suv", "taxi"];
  const jobs = [];
  for (let i = 0; i < 14; i++) {
    const alongX = i % 2 === 0, road = pick(ROADS), sign = Math.random() < 0.5 ? 1 : -1, along = rnd(-40, 40);
    // right-hand traffic: +x drives at z+2, -x at z-2, +z at x-2, -z at x+2
    const x = alongX ? along : road + (sign > 0 ? -LANE : LANE), z = alongX ? road + (sign > 0 ? LANE : -LANE) : along;
    const dir = alongX ? new THREE.Vector3(sign, 0, 0) : new THREE.Vector3(0, 0, sign);
    jobs.push(makeCar(pick(types), x, z, Math.atan2(dir.x, dir.z), { traffic: true, dir, cruise: rnd(7, 11), lastCross: null }));
  }
  jobs.push(makeCar("taxi", -10.3, -0.5, 0, { owner: "mikey" }));
  jobs.push(makeCar("police", 10.3, 4.5, Math.PI, { owner: "brooks" }));
  jobs.push(makeCar("race", 37, 21.2, Math.PI / 2, { owner: "jade", sports: true }));
  await Promise.all(jobs);
}

// ================= player =================
let player, playerHP = 100, inCar = null;
async function spawnPlayer() {
  const m = (await tryFBX("/web/assets/people/player.fbx")) || standIn(0xc1121f, { skin: 0xd9a77e, hair: 0x2b1d14, pants: 0x22223b, height: 1.8 });
  player = new Person(m, { height: 1.8 });
  player.position.set(21.5, FLOOR, 9);
}

// ================= input =================
const keys = {}; let camZoom = 1, yaw = Math.PI / 2 + 0.5, pitch = 0.3, dragging = false;
addEventListener("keydown", (e) => {
  if (document.activeElement === $("typed")) { if (e.key === "Escape") closeType(); return; }
  const k = e.key.toLowerCase(); keys[k] = true;
  if (e.key === "Enter" && near && !inCar) { e.preventDefault(); openType(); }
  if (k === "v" && !e.repeat && near && !busy && !inCar) startRec();
  if (k === "f" && !e.repeat) toggleCar();
  if (k === "q" && !e.repeat && !inCar) punch();
  if (k === "r" && e.shiftKey && !e.repeat) resetAll();  // Shift+R: new take
});
addEventListener("keyup", (e) => { keys[e.key.toLowerCase()] = false; if (e.key.toLowerCase() === "v") stopRec(); });
$("c").addEventListener("mousedown", () => (dragging = true));
addEventListener("mouseup", () => (dragging = false));
addEventListener("mousemove", (e) => { if (dragging) { yaw -= e.movementX * 0.005; pitch = THREE.MathUtils.clamp(pitch + e.movementY * 0.003, 0.05, 1.5); } });

// ================= talking =================
let near = null, busy = false, rec = null, chunks = [], recording = false, lastNpc = null;
const subtitle = (html, color) => { $("subtitle").innerHTML = html; $("subtitle").style.setProperty("--c", color || "#ffd23f"); clearTimeout(subtitle.t); subtitle.t = setTimeout(() => ($("subtitle").innerHTML = ""), 14000); };
async function startRec() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    rec = new MediaRecorder(stream); chunks = []; recording = true;
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop()); recording = false;
      const blob = new Blob(chunks, { type: rec.mimeType }); if (blob.size < 2000) return;
      const fd = new FormData(); fd.append("audio", blob, "speech.webm"); subtitle("<i>…</i>");
      const r = await (await fetch("/api/stt", { method: "POST", body: fd })).json();
      if (r.text?.trim()) say(near?.key || lastNpc, r.text.trim());
    };
    rec.start();
  } catch (err) { subtitle("Mic blocked: " + esc(err.message)); }
}
function stopRec() { if (rec && rec.state === "recording") rec.stop(); }
function openType() { $("typebox").hidden = false; $("typed").value = ""; $("typed").focus(); }
function closeType() { $("typebox").hidden = true; $("typed").blur(); }
$("typebox").addEventListener("submit", (e) => { e.preventDefault(); const t = $("typed").value.trim(); closeType(); if (t && near) say(near.key, t); });

// one message to one character. `event` messages describe something that happened (punched, saw a car theft…)
// depth = how many "overheard" hops led to this message, so two characters can't chatter forever
const HEAR = 12, MAX_HEAR = 3;
async function say(key, text, { event = false, depth = 0, tries = 0 } = {}) {
  const npc = npcs[key]; if (!npc) return;
  if (npc.down) { if (!event) subtitle(`${esc(npc.info.name)} ${npc.down.kind === "dead" ? "is dead" : "can't talk right now"}.`); return; }
  if (event && npc.thinking) { if (tries < 6) setTimeout(() => say(key, text, { event, depth, tries: tries + 1 }), 2500); return; }
  if (!event) {
    if (busy) return; busy = true; lastNpc = key; subtitle(`<b style="color:#fff">You:</b> ${esc(text)}`);
    // people standing around hear what you say too
    seen(player.position, HEAR, (o, m) => `You overhear the newcomer in the red jacket, ${m} m from you, say to ${npc.info.name}: "${text}"`, [npc], 1);
  }
  npc.thinking = true;
  try {
    const r = await (await post("/api/talk", { npc: key, text: event ? `[event] ${text}` : text })).json();
    if (r.error) throw new Error(r.error);
    const reply = (r.reply || "").trim();
    if (!reply || /^[.…\s]+$/.test(reply)) { npc.thinking = false; if (!event) busy = false; release(npc); return; }  // chose to stay quiet
    const audio = await (await post("/api/tts", { npc: key, text: reply })).blob();
    npc.thinking = false;
    speak({ npc, reply, audio, event, depth });
  } catch (err) { npc.thinking = npc.speaking = false; if (!event) busy = false; release(npc); subtitle("⚠ " + esc(err.message)); }
}

// one voice at a time: the subtitle shows while it's heard, the body acts AFTER the line, and the people nearby overhear it
const voices = []; let voicePlaying = false;
function speak(v) { v.npc.queued = (v.npc.queued || 0) + 1; voices.push(v); if (!voicePlaying) nextVoice(); }
function nextVoice() {
  const v = voices.shift(); if (!v) { voicePlaying = false; return; }
  voicePlaying = true; const npc = v.npc; npc.queued--;
  if (npc.down) { if (!v.event) busy = false; release(npc); return nextVoice(); }
  const a = new Audio(URL.createObjectURL(v.audio));
  a.volume = Math.max(0.15, Math.min(1, 1.4 - npc.position.distanceTo(player.position) / 25));
  npc.speaking = true;
  subtitle(`<b>${esc(npc.info.name)}:</b> ${esc(v.reply)}`, npc.info.color);
  let done = false;
  a.onended = a.onerror = () => {
    if (done) return; done = true;
    npc.speaking = false; if (!v.event) busy = false; release(npc);
    if (v.depth < MAX_HEAR && !npc.down)
      seen(npc.position, HEAR, (o, m) => `You overhear ${npc.info.name}, ${m} m from you, say out loud: "${v.reply}"`, [npc], v.depth + 1);
    setTimeout(nextVoice, 300);
  };
  a.play().catch(a.onended);
}
// an action the agent chose while it was still thinking/talking starts once its line is finished
function release(n) {
  if (!n.pending || n.thinking || n.speaking || n.queued) return;
  n.action = n.pending; n.actStart = performance.now(); n.pending = null;
}
// tell the closest agent what it just saw, so it can react on its own
const lastWitness = {};
function witness(text, radius = 22, except = null) {
  let best = null, d = radius;
  for (const n of Object.values(npcs)) { const k = n.position.distanceTo(player.position); if (k < d && n.key !== except && !n.thinking) { d = k; best = n; } }
  if (best && (!lastWitness[best.key] || performance.now() - lastWitness[best.key] > 8000)) { lastWitness[best.key] = performance.now(); say(best.key, text, { event: true }); }
}

// new take: the world (MCP) and every agent's memory start over, then the page reloads
async function resetAll() {
  banner("", "NEW TAKE", "#ffd23f", 5000);
  await post("/api/reset", {}).catch(() => {});
  setTimeout(() => location.reload(), 600);
}

// ================= fighting =================
function punch() {
  player.oneShot("punch");
  const fwd = new THREE.Vector3(Math.sin(player.root.rotation.y), 0, Math.cos(player.root.rotation.y));
  const hit = (p) => { const d = p.position.clone().sub(player.position).setY(0); return d.length() < 1.7 && d.normalize().dot(fwd) > 0.3; };
  for (const n of Object.values(npcs)) if (hit(n)) {
    n.oneShot("hit"); n.root.position.addScaledVector(fwd, 0.35);
    say(n.key, "The player just punched you.", { event: true }); return;
  }
  for (const p of peds) if (!p.down && hit(p)) {
    p.down = 6; p.play("fall"); p.root.rotation.y = Math.atan2(-fwd.x, -fwd.z);
    post("/api/crime", { description: "assaulted a pedestrian", severity: 1 });
    witness("You just saw the player punch a random pedestrian to the ground."); return;
  }
}
function setHP(v) { playerHP = Math.max(0, Math.min(100, v)); $("bars").querySelector(".hp i").style.width = playerHP + "%"; }
function hurtPlayer(n) {
  if (performance.now() < deadUntil) return;
  setHP(playerHP - n);
  document.body.animate([{ boxShadow: "inset 0 0 140px #f00" }, { boxShadow: "inset 0 0 0 #f00" }], 350);
  if (playerHP <= 0) wasted();
}
let deadUntil = 0;
function wasted() {
  deadUntil = performance.now() + 4500; player.play("fall");
  banner("", "WASTED", "#c1121f", 4000);
  post("/api/health", { health: 0, wasted: true });
  for (const n of Object.values(npcs)) if (target(n) === "player") n.action = { action: "stay" };
  setTimeout(() => { setHP(100); player.position.set(21.5, FLOOR, 9); player.play("idle"); }, 4500);
}
function busted() {
  deadUntil = performance.now() + 3500; banner("", "BUSTED", "#4d7cff", 3500);
  post("/api/health", { health: playerHP, busted: true });
  setTimeout(() => { player.position.set(10.5, FLOOR, 14); }, 3500);
}

// ================= cars: enter, drive, steal =================
let owned = new Set();
function toggleCar() {
  if (inCar) {
    const side = new THREE.Vector3(Math.cos(inCar.heading), 0, -Math.sin(inCar.heading)).multiplyScalar(-2);
    player.position.copy(inCar.g.position).add(side).setY(FLOOR); player.root.visible = true; inCar.speed = 0; inCar = null; return;
  }
  let best = null, d = 3.6;
  for (const c of cars) { const k = c.g.position.distanceTo(player.position); if (k < d && c !== police) { d = k; best = c; } }
  if (!best) return;
  inCar = best; best.traffic = false; player.root.visible = false;
  const mine = best.sports && owned.has("sports car keys");
  if (!mine && !best.stolen) {
    best.stolen = true;
    const what = best.owner ? `${CHARS[best.owner].name}'s ${best.type === "police" ? "police cruiser" : best.type === "race" ? "race car" : best.type}` : `a ${best.type.replace("-", " ")}`;
    post("/api/crime", { description: `stole ${what}`, severity: best.type === "police" ? 3 : 1 });
    if (best.owner && npcs[best.owner].position.distanceTo(best.g.position) < 30) say(best.owner, `The player just jumped into your ${best.type === "police" ? "police cruiser" : "car"} and is stealing it right in front of you.`, { event: true });
    else witness(`You just saw the player carjack ${what} on the street.`);
  }
}
const carBlocked = (x, z) => solids.some(([a, b, c, d]) => x > a - 1.2 && x < b + 1.2 && z > c - 1.2 && z < d + 1.2) || Math.abs(x) > 75 || Math.abs(z) > 66;

function driveTraffic(c, dt) {
  const fwd = c.dir, ahead = c.g.position.clone().addScaledVector(fwd, 5);
  let stop = player.root.visible && player.position.distanceTo(ahead) < 3.6;
  for (const o of cars) if (o !== c && o.g.position.distanceTo(ahead) < 3.8) stop = true;
  for (const p of peds) if (!p.down && p.position.distanceTo(ahead) < 2.2) stop = true;
  c.speed = THREE.MathUtils.lerp(c.speed, stop ? 0 : c.cruise, dt * (stop ? 4 : 0.8));
  c.g.position.addScaledVector(fwd, c.speed * dt);
  const along = fwd.x ? c.g.position.x : c.g.position.z, sign = fwd.x || fwd.z;
  for (const r of ROADS) {
    if (c.lastCross === r) continue;
    const entry = r - sign * LANE;
    if (!((sign > 0 && along >= entry && along < entry + 1.2) || (sign < 0 && along <= entry && along > entry - 1.2))) continue;
    c.lastCross = r;
    const atEdge = Math.abs(r) === 48 && Math.sign(r) === sign;
    if (!atEdge && Math.random() > 0.35) continue;
    const right = Math.random() < 0.5;
    const oldRoad = fwd.x ? c.g.position.z - (fwd.x > 0 ? LANE : -LANE) : c.g.position.x - (fwd.z > 0 ? -LANE : LANE);
    const nd = fwd.x ? new THREE.Vector3(0, 0, (right ? 1 : -1) * fwd.x) : new THREE.Vector3((right ? -1 : 1) * fwd.z, 0, 0);
    if (fwd.x) c.g.position.x = r + (nd.z > 0 ? -LANE : LANE); else c.g.position.z = r + (nd.x > 0 ? LANE : -LANE);
    c.dir = nd; c.lastCross = oldRoad; break;
  }
  c.heading = Math.atan2(c.dir.x, c.dir.z);
  c.g.rotation.y += Math.atan2(Math.sin(c.heading - c.g.rotation.y), Math.cos(c.heading - c.g.rotation.y)) * Math.min(1, dt * 8);
}
function drivePlayer(c, dt) {
  const acc = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0);
  const steer = (keys.a || keys.arrowleft ? 1 : 0) - (keys.d || keys.arrowright ? 1 : 0);
  const max = c.sports ? 34 : c.type === "police" ? 28 : 22;
  c.speed += acc * (acc * c.speed < 0 ? 30 : 14) * dt; c.speed *= 1 - dt * (acc ? 0.25 : 0.9);
  c.speed = THREE.MathUtils.clamp(c.speed, -8, max);
  if (keys[" "]) c.speed *= 1 - dt * 4;
  c.heading += steer * dt * 2.1 * Math.min(1, Math.abs(c.speed) / 6) * Math.sign(c.speed || 1);
  const nx = c.g.position.x + Math.sin(c.heading) * c.speed * dt, nz = c.g.position.z + Math.cos(c.heading) * c.speed * dt;
  const hitNpc = Object.values(npcs).some((n) => Math.hypot(n.position.x - nx, n.position.z - nz) < 2);
  if (carBlocked(nx, nz) || hitNpc) c.speed *= -0.3; else c.g.position.set(nx, 0.42, nz);
  for (const o of cars) if (o !== c && o.g.position.distanceTo(c.g.position) < 3.2) { c.speed *= -0.4; o.speed = 0; }
  c.g.rotation.y = c.heading;
  if (Math.abs(c.speed) > 6) for (const p of peds) if (!p.down && p.position.distanceTo(c.g.position) < 2) {
    p.down = 8; p.play("fall");
    post("/api/crime", { description: "ran over a pedestrian with a car", severity: 2 });
    witness("You just saw the player run over a pedestrian with a car!", 30);
  }
}

// ================= police =================
let police = null, sirenT = 0, spawningCop = false, caughtFor = 0;
async function updatePolice(dt, wanted) {
  if (wanted > 0 && !police && !spawningCop) {
    spawningCop = true;
    const z = pick(ROADS), x = THREE.MathUtils.clamp(player.position.x + (Math.random() < 0.5 ? -45 : 45), -50, 50);
    police = await makeCar("police", x, z, 0, { chase: true });
    police.lights = [new THREE.PointLight(0xff0030, 0, 14), new THREE.PointLight(0x2050ff, 0, 14)];
    police.lights.forEach((l, i) => { l.position.set(i ? 0.5 : -0.5, 2.2, 0); police.g.add(l); });
    spawningCop = false;
  }
  if (!police) return;
  sirenT += dt; const on = Math.sin(sirenT * 14) > 0; police.lights[0].intensity = on ? 40 : 0; police.lights[1].intensity = on ? 0 : 40;
  const target = inCar ? inCar.g.position : player.position;
  const to = target.clone().sub(police.g.position).setY(0), d = to.length();
  if (wanted === 0) {
    police.g.position.addScaledVector(new THREE.Vector3(Math.sin(police.heading), 0, Math.cos(police.heading)), 12 * dt);
    if (d > 70 || carBlocked(police.g.position.x, police.g.position.z)) { scene.remove(police.g); cars.splice(cars.indexOf(police), 1); police = null; }
    return;
  }
  const want = Math.atan2(to.x, to.z);
  police.heading += Math.atan2(Math.sin(want - police.heading), Math.cos(want - police.heading)) * Math.min(1, dt * 2.5);
  const sp = d > 7 ? 15 + wanted * 2 : 0;
  const nx = police.g.position.x + Math.sin(police.heading) * sp * dt, nz = police.g.position.z + Math.cos(police.heading) * sp * dt;
  if (!carBlocked(nx, nz)) police.g.position.set(nx, 0.42, nz); else police.heading += dt * 3;
  police.g.rotation.y = police.heading;
  if (!inCar && d < 7.5 && performance.now() > deadUntil) { caughtFor += dt; if (caughtFor > 1.6) { caughtFor = 0; busted(); } } else caughtFor = 0;
}

// ================= state from the world (MCP) + the agents' decisions =================
let since = 0, wantedNow = 0, missions = [];
async function poll() {
  try {
    const s = await (await fetch("/api/state?since=" + since)).json();
    if (s.server && (poll.server ||= s.server) !== s.server) return location.reload();  // servers restarted: start fresh
    $("wallet").textContent = "$" + s.player.wallet;
    const w = s.player.wanted_level;
    $("stars").innerHTML = [1, 2, 3, 4, 5].map((i) => `<span class="${i <= w ? "on" : "off"}">★</span>`).join("");
    if (w > wantedNow) { $("stars").classList.remove("flash"); void $("stars").offsetWidth; $("stars").classList.add("flash"); }
    wantedNow = w; missions = s.player.missions || []; owned = new Set(s.player.inventory || []);
    for (const [key, a] of Object.entries(s.actions || {})) {
      const n = npcs[key]; if (!n || a.t === n.actT) continue;
      n.actT = a.t;
      if (n.thinking || n.speaking || n.queued) { n.pending = a; n.pendingAt = performance.now(); }  // say it first, then do it
      else { n.action = a; n.actStart = performance.now(); n.pending = null; }
    }
    for (const n of Object.values(npcs))  // never hold an action longer than 12 s
      if (n.pending && performance.now() - n.pendingAt > 12000) { n.action = n.pending; n.actStart = performance.now(); n.pending = null; }
    for (const e of s.feed) { since = Math.max(since, e.t); addFeed(e); }
  } catch {}
  setTimeout(poll, 500);
}
setInterval(() => {
  if (!player) return;
  const pos = { player: [player.position.x, player.position.z] };
  for (const n of Object.values(npcs)) pos[n.key] = [n.position.x, n.position.z];
  post("/api/positions", pos).catch(() => {});
}, 1000);

function addFeed(e) {
  const tag = { player: "YOU", reply: "SAYS", mcp: "MCP", a2a: "A2A", mission: "JOB", text: "SMS", act: "ACTS", event: "EVENT" }[e.kind] || e.kind;
  let html = esc(e.text);
  if (e.kind === "reply") html = `<b>${esc(e.who)}</b> ${html}`;
  if (e.kind === "mcp") html = `<b>${esc(e.who)}</b> → ${html}`;
  if (e.kind === "act") html = `<b>${esc(CHARS[e.who]?.name || e.who)}</b> ${html.replaceAll("_", " ")}`;
  if (e.kind === "text") { html = `<b>${esc(e.who)}</b> ${html}`; sms(e.who, e.text); }
  if (e.kind === "mission") {
    html = `<b>${esc(e.who)}</b> ${html}`; const done = e.text.startsWith("JOB DONE");
    banner(done ? "JOB COMPLETE" : "NEW JOB", e.text.replace(/^(NEW JOB|JOB DONE): /, "").replace(/ -> wallet.*$/, ""), done ? "#6fcf5a" : "#ffd23f");
  }
  if (e.kind === "a2a") {
    const m = e.text.match(/^(.+?) -> (.+?): ([\s\S]*)$/);
    if (m) { html = `<b>${esc(m[1])} → ${esc(m[2])}</b> ${esc(m[3].trim())}`; if (byName[m[1]] && byName[m[2]]) arc(byName[m[1]], byName[m[2]]); }
  }
  const div = document.createElement("div"); div.className = "ev " + e.kind; div.innerHTML = `<i>${tag}</i>${html}`;
  $("feed-list").appendChild(div);
  while ($("feed-list").children.length > 14) $("feed-list").firstChild.remove();
}
function sms(from, text) {
  const d = document.createElement("div"); d.className = "sms"; d.innerHTML = `<small>${esc(from)}</small>${esc(text)}`;
  $("phone").appendChild(d); ding();
  setTimeout(() => { d.classList.add("out"); setTimeout(() => d.remove(), 400); }, 9000);
}
function banner(small, big, color, ms = 3500) {
  $("banner").querySelector("small").textContent = small; const b = $("banner").querySelector("div"); b.textContent = big; b.style.color = color;
  $("banner").classList.add("show"); clearTimeout(banner.t); banner.t = setTimeout(() => $("banner").classList.remove("show"), ms);
}
let actx; function ding() {
  try {
    actx ||= new AudioContext(); const o = actx.createOscillator(), g = actx.createGain(); o.connect(g); g.connect(actx.destination);
    o.frequency.setValueAtTime(1320, actx.currentTime); o.frequency.setValueAtTime(1760, actx.currentTime + 0.09);
    g.gain.setValueAtTime(0.12, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.35); o.start(); o.stop(actx.currentTime + 0.36);
  } catch {}
}

// A2A arcs in the sky between two characters
const arcs = [];
function arc(a, b) {
  const p0 = a.position.clone().setY(2.4), p2 = b.position.clone().setY(2.4);
  const p1 = p0.clone().lerp(p2, 0.5).setY(2.4 + Math.max(4, p0.distanceTo(p2) * 0.4));
  const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.1, 6), new THREE.MeshBasicMaterial({ color: 0xff9f1c, transparent: true, opacity: 0.95, fog: false }));
  const spark = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 12), new THREE.MeshBasicMaterial({ color: 0xfff1c0, fog: false }));
  scene.add(mesh, spark); arcs.push({ mesh, spark, curve, t: 0 });
}

// mission marker: yellow beam on whoever the job is for
const marker = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 40, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, fog: false }));
marker.visible = false; scene.add(marker);

// ================= the agents' decisions -> their bodies =================
const UP = new THREE.Vector3(0, 1, 0);
const turnTo = (p, ang, dt, rate = 8) => { p.root.rotation.y += Math.atan2(Math.sin(ang - p.root.rotation.y), Math.cos(ang - p.root.rotation.y)) * Math.min(1, dt * rate); };
function walkBlocked(x, z) {
  if (Math.abs(x) > 74 || Math.abs(z) > 64) return true;
  if (solids.some(([a, b, c, d]) => x > a - 0.35 && x < b + 0.35 && z > c - 0.35 && z < d + 0.35)) return true;
  for (const c of cars) if (Math.hypot(c.g.position.x - x, c.g.position.z - z) < 1.9) return true;
  return false;
}
function moveToward(p, target, speed, dt, stopAt = 1.6) {
  const to = target.clone().sub(p.position).setY(0), d = to.length();
  if (d < stopAt) return false;
  to.normalize();
  for (const ang of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
    const dir = to.clone().applyAxisAngle(UP, ang);
    const nx = p.position.x + dir.x * speed * dt, nz = p.position.z + dir.z * speed * dt;
    if (!walkBlocked(nx, nz)) { p.position.x = nx; p.position.z = nz; turnTo(p, Math.atan2(dir.x, dir.z), dt); return true; }
  }
  return false;
}
// who this character is attacking, if anyone ("player" or a character key)
const target = (n) => n.action?.action === "attack_player" ? "player" : n.action?.action === "attack" ? (n.action.target || "player") : null;
const ARMED = new Set(["brooks"]);  // the cop shoots instead of punching
const short = (n) => n.info.name.replace(/ '.*?'/, "");
const reportHurt = (v, status) => post("/api/hurt", { key: v.key, status }).catch(() => {});

// everyone close enough sees it, and each agent decides on its own what to do about it
function seen(where, radius, text, except = [], depth = 0) {
  let delay = 0;
  for (const o of Object.values(npcs)) {
    const m = Math.round(o.position.distanceTo(where));
    if (except.includes(o) || o.down || m > radius) continue;
    const t = text(o, m); setTimeout(() => say(o.key, t, { event: true, depth }), delay); delay += 1200;
  }
}

// gunshot: muzzle flash + bang
const flash = new THREE.PointLight(0xffd27a, 0, 12);
scene.add(flash);
function shoot(n, at) {
  const fwd = at.clone().sub(n.position).setY(0).normalize();
  flash.position.copy(n.position).addScaledVector(fwd, 0.7).setY(1.35); flash.intensity = 60;
  setTimeout(() => (flash.intensity = 0), 70);
  try {
    actx ||= new AudioContext();
    const len = actx.sampleRate * 0.25, buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
    const src = actx.createBufferSource(), g = actx.createGain(); src.buffer = buf; src.connect(g); g.connect(actx.destination);
    g.gain.value = Math.max(0.1, 0.9 - n.position.distanceTo(player.position) / 60); src.start();
  } catch {}
}

// character vs character: fists (4 punches = knocked out) or, for the cop, a gun (2 shots = shot down)
function fightNpc(n, v, dt, age) {
  if (!v || v === n || v.down || age > 90) { n.action = { action: "stay" }; return "idle"; }
  const gun = ARMED.has(n.key), reach = gun ? 9 : 1.3;
  if (n.position.distanceTo(v.position) > reach) return moveToward(n, v.position, 5, dt, reach - 0.2) ? "run" : "idle";
  turnTo(n, Math.atan2(v.position.x - n.position.x, v.position.z - n.position.z), dt);
  n.cool = (n.cool || 0) - dt;
  if (n.cool <= 0) {
    if (gun) { n.cool = 0.9; shoot(n, v.position); setTimeout(() => landHit(n, v, true), 120); }
    else { n.cool = 1.2; n.oneShot("punch"); setTimeout(() => landHit(n, v, false), 250); }
  }
  return gun ? "idle" : null;
}
function landHit(n, v, gun) {
  if (v.down || n.down) return;
  v.hits = (v.hits || 0) + (gun ? 2 : 1); v.threat = n; v.oneShot("hit");
  v.root.position.addScaledVector(v.position.clone().sub(n.position).setY(0).normalize(), 0.3);
  if (v.fight !== n) {  // first hit of this fight: the victim and everyone around see it happening NOW
    v.fight = n;
    say(v.key, gun ? `${n.info.name} is shooting at you!` : `${n.info.name} just walked up to you and punched you in the face, in the middle of the street!`, { event: true });
    seen(v.position, 35, (o, m) => `Right now, ${m} m in front of you, ${n.info.name} is ${gun ? "shooting at" : "beating up"} ${v.info.name}!`, [n, v]);
  }
  if (v.hits >= 4) knockDown(v, n, gun ? "shot" : "knocked out");
}
function knockDown(v, n, kind) {
  Object.assign(v, { down: { kind, by: n, left: kind === "shot" ? 120 : 75 }, hits: 0, threat: null, fight: null, action: { action: "stay" }, speaking: false, thinking: false });
  clearTimeout(v._os); v.play("fall"); reportHurt(v, kind);
  n.action = { action: "stay" };
  banner(short(n), `${short(v).toUpperCase()} ${kind === "shot" ? "SHOT" : "KNOCKED OUT"}`, "#c1121f", 4500);
  const what = kind === "shot" ? `shot ${v.info.name}` : `beat ${v.info.name} unconscious`;
  post("/api/news", { text: `${n.info.name} ${what} in the street` }).catch(() => {});
  seen(v.position, 35, (o, m) => `You just saw ${n.info.name} ${what}, ${m} m from you. ${v.info.name} is lying on the pavement${kind === "shot" ? ", bleeding badly: without a doctor they will die" : ""}.`, [n, v]);
}
function die(v) {
  v.down.kind = "dead"; reportHurt(v, "dead");
  banner("", `${short(v).toUpperCase()} DIED`, "#c1121f", 5000);
  post("/api/news", { text: `${v.info.name} died on the pavement. ${v.down.by.info.name} shot them.` }).catch(() => {});
  seen(v.position, 35, () => `${v.info.name} just died on the pavement in front of you.`, [v]);
}
function recover(v, medic) {
  const { kind, by } = v.down; v.down = null; reportHurt(v, ""); v.play("idle");
  const what = kind === "shot" ? "shot you" : "beat you unconscious";
  say(v.key, medic ? `${medic.info.name} treated you and you're back on your feet. ${by.info.name} ${what}.`
    : `You wake up on the pavement, head pounding. ${by.info.name} ${what}.`, { event: true });
}
// arriving somewhere: tell the agent what it finds there
function arrive(n, v) {
  if (n.arrivedFor === n.actT) return; n.arrivedFor = n.actT;
  const attacker = Object.values(npcs).find((o) => target(o) === v.key && !o.down);
  if (attacker) return say(n.key, `You reach ${v.info.name}: ${attacker.info.name} is attacking them right in front of you, right now!`, { event: true });
  if (v.down && (v.down.kind === "dead" || n.action.action !== "treat"))
    return say(n.key, `You reach ${v.info.name}: they are ${{ dead: "dead", shot: "shot and bleeding on the pavement", "knocked out": "lying unconscious on the pavement" }[v.down.kind]}.`, { event: true });
  if (n.action.action === "walk_to") say(n.key, `You've walked over to ${v.info.name}: they're right in front of you now. Do what you came to do.`, { event: true });
}

function runNpc(n, dt) {
  if (n.down) {
    if (n.down.kind !== "dead" && (n.down.left -= dt) <= 0) n.down.kind === "shot" ? die(n) : recover(n, null);
    return;
  }
  const a = n.action?.action || "stay", d = n.position.distanceTo(player.position), age = (performance.now() - (n.actStart || 0)) / 1000;
  const tgt = target(n);
  let moving = false, anim = n.speaking ? "talk" : "idle";
  if (tgt && tgt !== "player") { const r = fightNpc(n, npcs[tgt], dt, age); moving = r === "run"; anim = r; }
  if (a === "follow_player") { moving = moveToward(n, inCar ? inCar.g.position : player.position, d > 10 ? 4.6 : 1.8, dt, 2.4); if (moving) anim = d > 10 ? "run" : "walk"; }
  if (a === "walk_to") {
    const v = npcs[n.action.target], t = n.action.target === "home" ? n.home : v?.position;
    if (t) {
      moving = moveToward(n, t, v?.down || target(v || {}) ? 4.6 : 2, dt, 2.2); if (moving) anim = v?.down ? "run" : "walk";
      else if (v) { turnTo(n, Math.atan2(t.x - n.position.x, t.z - n.position.z), dt); arrive(n, v); }
    }
  }
  if (a === "treat") {
    const v = npcs[n.action.target];
    if (v && v !== n) {
      if (n.position.distanceTo(v.position) > 1.5) { moving = moveToward(n, v.position, 4.6, dt, 1.4); anim = moving ? "run" : "idle"; n.treating = 0; }
      else {
        turnTo(n, Math.atan2(v.position.x - n.position.x, v.position.z - n.position.z), dt); arrive(n, v);
        if (v.down && v.down.kind !== "dead") { anim = "talk"; if ((n.treating = (n.treating || 0) + dt) > 5) { n.treating = 0; n.action = { action: "stay" }; recover(v, n); } }
      }
    }
  }
  const from = n.threat && !n.threat.down ? n.threat.position : player.position;  // run from whoever is hurting you
  if (a === "flee" && n.position.distanceTo(from) < 35 && age < 25) {
    const away = n.position.clone().multiplyScalar(2).sub(from);
    moving = moveToward(n, away, 5.2, dt, 0.1); anim = "scared";
  }
  if (a === "walk_away" && age < 14) {
    if (n.awayFor !== n.actT) { n.awayFor = n.actT; n.awayDir = n.position.clone().sub(player.position).setY(0).normalize(); }
    moving = moveToward(n, n.position.clone().addScaledVector(n.awayDir, 5), 1.6, dt, 0.1); if (moving) anim = "walk";
  }
  if (tgt === "player" && performance.now() > deadUntil) {
    const gun = ARMED.has(n.key), reach = gun ? 9 : 1.3;
    if (d > 30 || age > 40) n.action = { action: "stay" };
    else if (d > reach) { moving = !inCar && moveToward(n, player.position, 4.8, dt, reach - 0.1); if (moving) anim = "run"; }
    else {
      turnTo(n, Math.atan2(player.position.x - n.position.x, player.position.z - n.position.z), dt);
      n.cool = (n.cool || 0) - dt;
      if (n.cool <= 0 && !inCar) {
        if (gun) { n.cool = 0.9; shoot(n, player.position); setTimeout(() => hurtPlayer(20), 120); }
        else { n.cool = 1.1; n.oneShot("punch"); setTimeout(() => hurtPlayer(n.key === "tony" ? 14 : 9), 250); }
      }
      anim = gun ? "idle" : null;
    }
  }
  if (!moving && !tgt && a !== "treat" && d < 8 && player.root.visible) turnTo(n, Math.atan2(player.position.x - n.position.x, player.position.z - n.position.z), dt, 4);
  if (anim && !["punch", "hit"].includes(n.state)) n.play(anim);
}

// ================= radar =================
const mapC = $("map").getContext("2d");
function drawRadar() {
  const W = 440, R = W / 2, sc = 2.4, me = inCar ? inCar.g.position : player.position, g = mapC;
  g.save(); g.fillStyle = "#56653f"; g.fillRect(0, 0, W, W);
  g.translate(R, R); g.rotate(yaw + Math.PI); g.scale(sc, sc); g.translate(-me.x, -me.z);
  g.fillStyle = "#3d7fa6"; g.fillRect(78, -300, 400, 600); g.fillStyle = "#d9c28a"; g.fillRect(52, -300, 26, 600);
  g.fillStyle = "#8f8b84"; for (const bx of [-32, 0, 32]) for (const bz of [-32, 0, 32]) g.fillRect(bx - 12, bz - 12, 24, 24);
  g.fillStyle = "#62605c"; for (const [a, b, c, d] of lots) g.fillRect(a, c, b - a, d - c);
  g.strokeStyle = "#e6e6e6"; g.lineWidth = 6; g.beginPath();
  for (const r of ROADS) { g.moveTo(-60, r); g.lineTo(60, r); g.moveTo(r, -60); g.lineTo(r, 60); } g.stroke();
  const blip = (x, z, color, r = 2.6, label) => {
    g.save(); g.translate(x, z); g.rotate(-(yaw + Math.PI)); g.fillStyle = color; g.strokeStyle = "#000"; g.lineWidth = 0.8;
    g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); g.stroke();
    if (label) { g.fillStyle = "#fff"; g.font = "bold 3.6px Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(label, 0, 0.3); }
    g.restore();
  };
  for (const n of Object.values(npcs)) blip(n.position.x, n.position.z, n.info.color, 2.6, n.info.name[0]);
  const job = missions.find((m) => !m.done); if (job && npcs[job.deliver_to]) blip(npcs[job.deliver_to].position.x, npcs[job.deliver_to].position.z, "#ffd23f", 4.2, "!");
  if (police) blip(police.g.position.x, police.g.position.z, sirenT % 0.3 < 0.15 ? "#ff2040" : "#3050ff", 3);
  g.restore();
  g.save(); g.translate(R, R); g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath(); g.fill(); g.stroke(); g.restore();
}

// ================= main loop =================
function resize() { renderer.setSize(innerWidth, innerHeight, false); composer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener("resize", resize); resize();
const clock = new THREE.Clock();
function tick() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  const typing = !$("typebox").hidden, dead = performance.now() < deadUntil;

  if (inCar) drivePlayer(inCar, dt);
  else if (!dead) {
    const f = typing ? 0 : (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0);
    const r = typing ? 0 : (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
    if (f || r) {
      const dir = new THREE.Vector3(-Math.sin(yaw) * f + Math.cos(yaw) * r, 0, -Math.cos(yaw) * f - Math.sin(yaw) * r).normalize();
      const sp = keys.shift ? 7.5 : 3.2;
      const nx = player.position.x + dir.x * sp * dt, nz = player.position.z + dir.z * sp * dt;
      const npcBlock = (x, z) => Object.values(npcs).some((n) => Math.hypot(n.position.x - x, n.position.z - z) < 0.7);
      if (!walkBlocked(nx, player.position.z) && !npcBlock(nx, player.position.z)) player.position.x = nx;
      if (!walkBlocked(player.position.x, nz) && !npcBlock(player.position.x, nz)) player.position.z = nz;
      turnTo(player, Math.atan2(dir.x, dir.z), dt, 12);
      if (player.state !== "punch") player.play(keys.shift ? "run" : "walk");
    } else if (player.state !== "punch") player.play("idle");
  }
  player.update(dt);
  if (!inCar && !dead && playerHP < 100) setHP(playerHP + dt * 2);

  near = null; let best = 3.2;
  if (!inCar && !dead) for (const n of Object.values(npcs)) { const d = n.position.distanceTo(player.position); if (d < best) { best = d; near = n; } }
  const carNear = !inCar && cars.some((c) => c !== police && c.g.position.distanceTo(player.position) < 3.6);
  const hint = $("hint");
  if (near && !typing) hint.innerHTML = recording ? `<span class="rec">● Listening…</span> release <b>V</b> to send` : busy ? `${esc(near.info.name)} is talking…` : `Hold <b>V</b> to talk to <b>${esc(near.info.name)}</b><br><b>Enter</b> type &nbsp; <b>Q</b> punch`;
  else if (inCar) hint.innerHTML = `<b>W</b>/<b>S</b> drive &nbsp; <b>A</b>/<b>D</b> steer &nbsp; <b>Space</b> brake &nbsp; <b>F</b> get out`;
  else if (carNear) hint.innerHTML = `Press <b>F</b> to get in the car`;
  hint.classList.toggle("show", !!(near && !typing) || !!inCar || carNear);

  for (const n of Object.values(npcs)) {
    runNpc(n, dt); n.update(dt);
    n.dots.visible = n.thinking; n.dots.position.y = 2.65 + Math.sin(t * 5) * 0.04;
    n.tag.visible = n.position.distanceTo(player.position) < 18;
  }
  for (const p of peds) {
    if (p.down > 0) { p.down -= dt; if (p.down <= 0) { p.play("walk"); p.scared = 6; } p.update(dt); continue; }
    const panic = p.scared > 0 || (wantedNow >= 3 && p.position.distanceTo(player.position) < 10);
    if (p.scared > 0) p.scared -= dt;
    p.play(panic ? "scared" : "walk");
    const tgt = new THREE.Vector3(p.loop[p.next][0], FLOOR, p.loop[p.next][1]);
    if (p.position.distanceTo(tgt) < 0.8) p.next = (p.next + 1) % 4;
    else moveToward(p, tgt, panic ? 4.5 : p.speed, dt, 0.5);
    p.update(dt);
  }
  for (const c of cars) if (c.traffic) driveTraffic(c, dt);
  updatePolice(dt, wantedNow);

  const job = missions.find((m) => !m.done);
  marker.visible = !!(job && npcs[job.deliver_to]);
  if (marker.visible) { marker.position.copy(npcs[job.deliver_to].position).setY(20); marker.material.opacity = 0.16 + Math.sin(t * 3) * 0.06; }

  for (let i = arcs.length - 1; i >= 0; i--) {
    const a = arcs[i]; a.t += dt; a.spark.position.copy(a.curve.getPoint((a.t * 0.7) % 1));
    if (a.t > 3.5) { a.mesh.material.opacity = Math.max(0, 1 - (a.t - 3.5)); a.spark.visible = false; }
    if (a.t > 4.5) { scene.remove(a.mesh, a.spark); arcs.splice(i, 1); }
  }
  if (window._ocean && Math.floor(t * 20) % 2 === 0) {
    const pa = window._ocean.geometry.attributes.position;
    for (let i = 0; i < pa.count; i++) pa.setZ(i, Math.sin(pa.getX(i) * 0.08 + t * 1.2) * 0.25 + Math.cos(pa.getY(i) * 0.1 + t) * 0.2);
    pa.needsUpdate = true;
  }

  const focus = inCar ? inCar.g.position : player.position;
  if (inCar && !dragging) { const want = inCar.heading + Math.PI; yaw += Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw)) * Math.min(1, dt * 2.5); }
  let dist = (inCar ? 11 : 6.2) * camZoom;
  const camAt = (d) => [focus.x + Math.sin(yaw) * d * Math.cos(pitch), focus.z + Math.cos(yaw) * d * Math.cos(pitch)];
  while (dist > 2.2) { const [cx, cz] = camAt(dist); if (!solids.some(([a, b, c, d]) => cx > a - 0.5 && cx < b + 0.5 && cz > c - 0.5 && cz < d + 0.5)) break; dist -= 0.25; }
  const [cx, cz] = camAt(dist);
  camera.position.set(cx, focus.y + 1.3 + dist * Math.sin(pitch), cz);
  camera.lookAt(focus.x, focus.y + 1.5, focus.z);
  sun.position.set(focus.x + 70, 55, focus.z - 25); sun.target.position.copy(focus);

  drawRadar();
  composer.render();
  requestAnimationFrame(tick);
}

// ================= go =================
await buildCity();
await loadAnims();
await Promise.all([spawnCast(), spawnPeds(), spawnCars(), spawnPlayer()]);
$("loading").classList.add("done");
poll(); tick();
window.game = { npcs, player, cars, keys, say, toggleCar, punch, view: (y, p, z = 1) => { yaw = y; pitch = p; camZoom = z; } }; // handy in the console
