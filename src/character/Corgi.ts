import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Clip, ease, sampleTrack, spring, clamp, type Channel, type Spring } from "./motion";
import { createTongueGeometry, createTongueMaterial } from "./tongue";
import { DOG_CLIPS, FidgetScheduler, type DogClipName, type Reaction } from "./personality";

export type Mood = "idle" | "listening" | "thinking" | "talking" | "sleeping" | "dragging";
export type Dock = "left" | "right";
export type ClipName = "greet" | "poke" | "nod" | "enter" | "yawn" | "cheer" | "land" | "land-soft" | DogClipName;
export type { Reaction } from "./personality";

const DEG = Math.PI / 180;
const FLOOR = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/** Pre-authored one-shot animations. Values are offsets from the pose (squash is +/- around 1). */
const BASE_CLIPS = {
  greet: new Clip({
    squash: [[0, 0], [0.14, -0.1], [0.24, 0.09, ease.outQuad], [0.42, 0.02], [0.56, 0.05], [0.64, -0.12, ease.outQuad], [0.8, 0.04], [0.95, -0.01], [1.1, 0]],
    hop: [[0, 0], [0.16, 0], [0.42, 0.16, ease.outQuad], [0.64, 0, ease.inQuad], [1.1, 0]],
    brows: [[0, 0], [0.18, 0.032], [1.3, 0.028], [1.7, 0]],
    happy: [[0, 0], [0.5, 1], [1.4, 1], [1.8, 0]],
    turn: [[0, 0], [0.4, 0.12], [0.9, -0.04], [1.3, 0]],
    flapKick: [[0, 0], [0.62, 0], [0.64, 1], [0.7, 0]],
  }),
  poke: new Clip({
    squash: [[0, 0], [0.06, -0.12, ease.outQuad], [0.18, 0.08], [0.3, -0.03], [0.42, 0]],
    hop: [[0, 0], [0.06, 0], [0.2, 0.05, ease.outQuad], [0.32, 0, ease.inQuad]],
    brows: [[0, 0], [0.06, 0.036], [0.7, 0.03], [1.0, 0]],
    eyesOpen: [[0, 0], [0.05, 0.12], [0.6, 0.1], [0.9, 0]],
    flapKick: [[0, 0], [0.31, 0], [0.32, 0.6], [0.38, 0]],
  }),
  nod: new Clip({
    bow: [[0, 0], [0.14, 0.09], [0.3, -0.01], [0.46, 0.06], [0.64, 0]],
    happy: [[0, 0], [0.2, 0.6], [0.6, 0.6], [0.9, 0]],
  }),
  enter: new Clip({
    hop: [[0, -1.35], [0.5, 0.08, ease.outCubic], [0.68, 0, ease.inOutSine], [0.8, 0]],
    squash: [[0, 0.12], [0.45, 0.08], [0.6, -0.1], [0.75, 0.03], [0.9, 0]],
    eyesOpen: [[0, -0.9], [0.4, -0.9], [0.5, 0]],
    flapKick: [[0, 0], [0.58, 0], [0.6, 0.8], [0.66, 0]],
  }),
  yawn: new Clip({
    jaw: [[0, 0], [0.4, 0.9], [1.2, 0.95], [1.5, 0]],
    squash: [[0, 0], [0.5, 0.07], [1.2, 0.08], [1.6, 0]],
    eyesOpen: [[0, -1], [1.3, -1], [1.5, 0]],
    brows: [[0, 0], [0.5, 0.02], [1.2, 0.02], [1.6, 0]],
    lean: [[0, 0], [0.6, 0.05], [1.2, -0.03], [1.6, 0]],
  }),
  cheer: new Clip({
    squash: [[0, 0], [0.1, -0.1], [0.2, 0.08], [0.36, -0.08], [0.46, 0.06], [0.62, -0.08], [0.8, 0]],
    hop: [[0, 0], [0.12, 0], [0.26, 0.08, ease.outQuad], [0.38, 0, ease.inQuad], [0.5, 0.06, ease.outQuad], [0.62, 0, ease.inQuad]],
    happy: [[0, 0], [0.2, 1], [1.0, 1], [1.4, 0]],
    brows: [[0, 0], [0.2, 0.03], [1.0, 0.03], [1.3, 0]],
    flapKick: [[0, 0], [0.37, 0], [0.38, 0.6], [0.44, 0], [0.61, 0], [0.62, 0.6], [0.68, 0]],
  }),
  land: new Clip({
    squash: [[0, -0.2, ease.outQuad], [0.12, 0.08], [0.26, -0.04], [0.42, 0]],
    brows: [[0, 0.03], [0.5, 0.03], [0.8, 0]],
    eyesOpen: [[0, -0.6], [0.06, -0.6], [0.14, 0.1], [0.5, 0]],
    flapKick: [[0, 1.4], [0.06, 0]],
  }),
  "land-soft": new Clip({
    squash: [[0, -0.08, ease.outQuad], [0.12, 0.03], [0.26, 0]],
    flapKick: [[0, 0.5], [0.06, 0]],
  }),
} satisfies Record<string, Clip>;

const CLIPS: Record<ClipName, Clip> = { ...BASE_CLIPS, ...DOG_CLIPS };

interface ActiveClip { clip: Clip; t: number; gain: number }

interface FlapRig { node: THREE.Object3D; rest: THREE.Quaternion; s: Spring; gain: number; base: number; phase: number; kind: "front" | "back" | "ear" }

export class Corgi {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(22, 1, 0.1, 40);
  private rig = new THREE.Group();
  private lights = new THREE.Group();
  private clock = new THREE.Timer();
  private raycaster = new THREE.Raycaster();
  private meshes: THREE.Mesh[] = [];
  private shadowBlob!: THREE.Mesh;
  private ground!: THREE.Mesh;

  // rig nodes
  private jaw!: THREE.Object3D;
  private eyes: { node: THREE.Object3D; look: THREE.Object3D; restScaleY: number }[] = [];
  private brows: { node: THREE.Object3D; restY: number }[] = [];
  private flaps: FlapRig[] = [];

  // state
  private mood: Mood = "idle";
  private dock: Dock = "right";
  private clips: ActiveClip[] = [];
  private time = 0;
  private mouthInput = 0;
  private tucked = false;
  private gazeTarget: THREE.Vector3 | null = null;
  private gazeOverride: THREE.Vector3 | null = null;
  private nextBlink = 2;
  private blinkT = -1;
  private doubleBlink = false;
  private lastHopY = 0;
  private lastHopV = 0;
  private flutterAt = 0;
  private fidgets = new FidgetScheduler();
  private lastCursorAt = -99;
  private tiltSide = 1;
  private tonguePivot: THREE.Group | null = null;
  private paused = false;
  private ready = false;
  private frameBudget = 0;
  private visible = true;

  // smoothed channels
  private sp = {
    bow: spring(0, 70, 0.8), lean: spring(0, 60, 0.8), turn: spring(0, 40, 0.9), brows: spring(0, 120, 0.7),
    browAsym: spring(0, 90, 0.8), sink: spring(0, 55, 0.62), eyesOpen: spring(1, 400, 1), happy: spring(0, 90, 1),
    jaw: spring(0, 900, 0.72), yaw: spring(0, 260, 1), pitch: spring(0, 260, 1), flapPerk: spring(0, 60, 0.7),
    squashMood: spring(0, 80, 0.9), shadow: spring(1, 60, 1),
  };

  constructor(private canvas: HTMLCanvasElement) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power", premultipliedAlpha: true }));
    r.setClearColor(0x000000, 0);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.78;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.VSMShadowMap;
    r.localClippingEnabled = true;

    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    this.scene.add(this.rig, this.lights);

    this.camera.position.set(0, 1.3, 4.75);
    this.camera.lookAt(0, 0.5, 0);
    this.buildLights();
    this.buildGround();
    this.resize();
    document.addEventListener("visibilitychange", () => { this.visible = !document.hidden; });
  }

  private buildLights() {
    const key = new THREE.DirectionalLight(0xffe9d2, 3.2);
    key.position.set(-1.7, 3.6, 2.6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const sc = key.shadow.camera as THREE.OrthographicCamera;
    sc.left = -1.1; sc.right = 1.1; sc.top = 1.6; sc.bottom = -0.6; sc.near = 0.5; sc.far = 9;
    key.shadow.bias = -0.0006; key.shadow.normalBias = 0.01; key.shadow.radius = 10; key.shadow.blurSamples = 20;
    const fill = new THREE.DirectionalLight(0xd4e4ff, 0.75); fill.position.set(2.8, 1.1, 2.6);
    const rim = new THREE.DirectionalLight(0xfff0dc, 2.4); rim.position.set(1.8, 2.3, -2.2);
    const rim2 = new THREE.DirectionalLight(0xe8f0ff, 1.0); rim2.position.set(-2.0, 1.6, -1.8);
    const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x8a6240, 0.35);
    this.lights.add(key, fill, rim, rim2, hemi);
  }

  private buildGround() {
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.ShadowMaterial({ opacity: 0.2 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, "rgba(28,18,10,0.6)"); grad.addColorStop(0.55, "rgba(28,18,10,0.25)"); grad.addColorStop(1, "rgba(28,18,10,0)");
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    this.shadowBlob = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.05),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
    this.shadowBlob.rotation.x = -Math.PI / 2;
    this.shadowBlob.position.y = 0.002;
    this.scene.add(this.shadowBlob);
  }

  async load(url: string) {
    const gltf = await new GLTFLoader().loadAsync(url);
    const model = gltf.scene;
    this.rig.add(model);
    const need = (n: string) => {
      const o = model.getObjectByName(n);
      if (!o) throw new Error(`Corgi model is missing node ${n}`);
      return o;
    };
    need("Corgi_Root");
    this.jaw = need("Jaw");
    for (const s of ["L", "R"]) {
      const node = need(`Eye_${s}`);
      this.eyes.push({ node, look: need(`Look_${s}`), restScaleY: node.scale.y });
      const b = need(`Brow_${s}`);
      this.brows.push({ node: b, restY: b.position.y });
    }
    const flapDefs: [string, number, number][] = [["Flap_Front", 0.9, 0], ["Flap_Back", 1.15, 1.3], ["Flap_Left", 1.3, 2.1], ["Flap_Right", 1.2, 0.7]];
    for (const [n, gain, phase] of flapDefs) {
      const node = need(n);
      const kind = n.includes("Back") ? "back" : n.includes("Front") ? "front" : "ear";
      this.flaps.push({ node, rest: node.quaternion.clone(), s: spring(0, 150 + phase * 30, 0.16), gain, base: 0, phase, kind });
    }

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      this.meshes.push(m);
      if (m.name.startsWith("Catch")) {
        m.material = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
        m.castShadow = false;
        return;
      }
      m.castShadow = !m.name.startsWith("Print") && !m.name.startsWith("Label_") && !m.name.startsWith("Stamp");
      m.receiveShadow = true;
      const mat = m.material as THREE.MeshPhysicalMaterial;
      mat.clippingPlanes = [FLOOR];
      for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.aoMap]) if (t) t.anisotropy = Math.min(8, maxAniso);
      if (mat.aoMap) mat.aoMapIntensity = 1.0;
      if (mat.normalMap) mat.normalScale.set(1, 1);
    });
    this.buildTongue(model);
    this.ready = true;
    this.setDock(this.dock, true);
  }

  // ------------------------------------------------------------------ public API
  setDock(dock: Dock, instant = false) {
    this.dock = dock;
    this.lights.scale.x = dock === "right" ? 1 : -1;
    this.rig.position.x = dock === "right" ? -0.09 : 0.09;
    if (instant) this.sp.turn.snap(this.baseTurn());
  }
  setMood(m: Mood) {
    if (m === this.mood) return;
    this.paused = false;
    this.mood = m;
    if (m === "sleeping") this.gazeOverride = null;
    if (m === "listening") this.tiltSide = -this.tiltSide; // alternate the curious head-tilt side
  }
  getMood() { return this.mood; }
  play(name: ClipName, gain = 1) {
    this.paused = false;
    if (name === "enter") this.clips = [];
    // restarting a clip replaces the running copy instead of doubling it up
    this.clips = this.clips.filter((c) => c.clip !== CLIPS[name]);
    this.clips.push({ clip: CLIPS[name], t: 0, gain });
    this.fidgets.snooze(this.time);
  }
  /** Emotional reaction for the app to trigger (e.g. happy when a reply lands, curious on a question). */
  react(kind: Reaction) {
    const map: Record<Reaction, ClipName> = { happy: "happy", curious: "tilt", sad: "sad", surprised: "surprised" };
    this.play(map[kind]);
  }
  /** Quick ear twitch on one of the side flaps (random side by default). */
  flickEar(side?: "left" | "right") {
    this.paused = false;
    const ears = this.flaps.filter((f) => f.kind === "ear");
    const pick = side ? ears.find((f) => f.node.name.toLowerCase().includes(side)) : ears[Math.floor(Math.random() * ears.length)];
    pick?.s.kick(-7 - Math.random() * 3);
  }
  isPlaying(name: ClipName) { return this.clips.some((c) => c.clip === CLIPS[name]); }
  /** Jaw openness 0..1 from lip-sync or audio. */
  setMouth(v: number) { this.mouthInput = clamp(v, 0, 1); }
  setTucked(t: boolean) { this.tucked = t; }

  /** Point the eyes at a position given in canvas-relative CSS pixels (may be far outside the canvas). */
  lookAtCanvasPoint(x: number, y: number) {
    this.lastCursorAt = this.time;
    this.gazeTarget = this.canvasToWorld(x, y, this.gazeTarget ?? new THREE.Vector3());
  }
  /** Temporarily look somewhere specific (e.g. the chat input); null returns to the cursor. */
  setGazeOverride(p: { x: number; y: number } | "up" | null) {
    if (p === null) { this.gazeOverride = null; return; }
    if (p === "up") {
      const side = this.dock === "right" ? -1 : 1;
      this.gazeOverride = new THREE.Vector3(side * 1.2, 2.4, 1.6);
      return;
    }
    this.gazeOverride = this.canvasToWorld(p.x, p.y, new THREE.Vector3());
  }

  /** True when the canvas pixel is over Corgi himself (for click-through and dragging). */
  hitTest(x: number, y: number) {
    if (!this.ready) return false;
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2((x / r.width) * 2 - 1, -(y / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.intersectObjects(this.meshes, false).some((h) => h.point.y > -0.01);
  }

  resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio * 1.25));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start() {
    const loop = () => {
      requestAnimationFrame(loop);
      this.clock.update();
      const dt = Math.min(this.clock.getDelta(), 1 / 15);
      if (!this.ready || !this.visible) return;
      // Throttle when calm to save GPU: 60 fps when animating, 30 idle, 20 asleep.
      const fps = this.clips.length || this.mood === "talking" || this.mood === "dragging" || this.mood === "thinking" ? 60
        : this.mood === "sleeping" ? 20 : 30;
      this.frameBudget += dt;
      if (this.frameBudget < 1 / fps - 0.002) return;
      const step = this.frameBudget;
      this.frameBudget = 0;
      if (!this.paused) this.update(step);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  /** Advance and render immediately (used by tests / screenshot capture). */
  renderNow(dt = 1 / 60) {
    if (!this.ready) return;
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** Capture hook: hold a clip at time `t` (springs pre-settled) until the next play/setMood call. */
  debugPose(name: ClipName | null, t: number) {
    this.paused = false;
    this.nextBlink = this.time + 100;
    this.fidgets.snooze(this.time, 100, 0);
    this.clips = name ? [{ clip: CLIPS[name], t: Math.max(0, t - 0.6), gain: 1 }] : [];
    for (let i = 0; i < 36; i++) this.update(1 / 60);
    this.renderer.render(this.scene, this.camera);
    this.paused = true;
  }

  /** Look-dev hook: adjust tone mapping / exposure / environment live. */
  setLook(opts: { tone?: "agx" | "neutral" | "aces"; exposure?: number; env?: number; key?: number }) {
    const r = this.renderer;
    if (opts.tone) r.toneMapping = { agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping, aces: THREE.ACESFilmicToneMapping }[opts.tone];
    if (opts.exposure !== undefined) r.toneMappingExposure = opts.exposure;
    if (opts.env !== undefined) this.scene.environmentIntensity = opts.env;
    if (opts.key !== undefined) (this.lights.children[0] as THREE.DirectionalLight).intensity = opts.key;
    this.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; });
  }

  // ------------------------------------------------------------------ internals
  private baseTurn() { return this.dock === "right" ? -26 * DEG : 26 * DEG; }

  private canvasToWorld(x: number, y: number, out: THREE.Vector3) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2((x / (r.width || 1)) * 2 - 1, -(y / (r.height || 1)) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -1.6);
    if (!this.raycaster.ray.intersectPlane(plane, out)) out.set(0, 0.6, 3);
    return out;
  }

  private sampleClips(dt: number) {
    const acc: Partial<Record<Channel, number>> = {};
    this.clips = this.clips.filter((c) => {
      c.t += dt;
      for (const [ch, keys] of Object.entries(c.clip.tracks) as [Channel, NonNullable<Clip["tracks"][Channel]>][]) {
        acc[ch] = (acc[ch] ?? 0) + sampleTrack(keys, c.t) * c.gain;
      }
      return c.t < c.clip.duration;
    });
    return acc;
  }

  private update(dt: number) {
    this.time += dt;
    const t = this.time;
    const c = this.sampleClips(dt);
    const m = this.mood;
    const sp = this.sp;

    // ---- idle fidgets (look around, sniff, ear flick, tilt, blep, stretch, shake)
    const fidget = this.fidgets.tick(t, { idle: m === "idle" && this.clips.length === 0, tucked: this.tucked, cursorActive: t - this.lastCursorAt < 3 });
    if (fidget === "earFlick") this.flickEar();
    else if (fidget) this.play(fidget);

    // ---- mood targets
    const sleeping = m === "sleeping";
    sp.bow.target = { idle: 0, listening: 0.06, thinking: -0.02, talking: 0.02, sleeping: 0.07, dragging: -0.04 }[m];
    sp.lean.target = m === "thinking" ? Math.sin(t * 1.3) * 0.035 : sleeping ? 0.045 : m === "dragging" ? Math.sin(t * 7) * 0.05
      : m === "listening" ? 0.065 * this.tiltSide : 0;
    sp.brows.target = { idle: 0, listening: 0.016, thinking: 0.008, talking: 0.006, sleeping: -0.006, dragging: 0.034 }[m];
    sp.browAsym.target = m === "thinking" ? 0.016 : 0;
    sp.eyesOpen.target = sleeping ? 0.07 : m === "dragging" ? 1.12 : 1;
    sp.flapPerk.target = sleeping ? 0.28 : m === "listening" ? -0.12 : m === "dragging" ? -0.1 : 0;
    sp.sink.target = this.tucked ? 0.5 : 0;
    sp.squashMood.target = m === "dragging" ? 0.07 : 0;

    // body follows the cursor a little
    let gazeYaw = 0;
    const gaze = this.gazeOverride ?? (sleeping ? null : this.gazeTarget);
    if (gaze) gazeYaw = clamp(Math.atan2(gaze.x, gaze.z), -0.8, 0.8);
    sp.turn.target = this.baseTurn() + (m === "dragging" ? 0 : (gazeYaw - this.baseTurn()) * 0.22);

    for (const s of Object.values(sp)) s.update(dt);

    // ---- body
    const breath = sleeping ? Math.sin(t * 1.4) * 0.022 : Math.sin(t * 2.2) * 0.01;
    const talkBob = m === "talking" ? sp.jaw.value * 0.025 : 0;
    const squash = 1 + breath + (c.squash ?? 0) + sp.squashMood.value;
    const hop = c.hop ?? 0;
    const sink = sp.sink.value;
    this.rig.position.y = hop - sink;
    this.rig.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    this.rig.rotation.set(sp.bow.value + (c.bow ?? 0) + talkBob, sp.turn.value + (c.turn ?? 0), sp.lean.value + (c.lean ?? 0), "YXZ");

    // contact shadow shrinks as he leaves the ground or sinks out of view
    const air = Math.max(0, hop);
    const blobK = clamp(1 - air * 2.6, 0.25, 1) * clamp(1 - sink * 1.8, 0, 1);
    this.shadowBlob.scale.setScalar(0.75 + 0.25 * blobK);
    (this.shadowBlob.material as THREE.MeshBasicMaterial).opacity = blobK;
    (this.ground.material as THREE.ShadowMaterial).opacity = 0.2 * clamp(1 - sink * 2.2, 0, 1);

    // ---- flaps: secondary motion from vertical acceleration + turn + idle sway
    const y = this.rig.position.y + (squash - 1) * 0.86;
    const v = (y - this.lastHopY) / Math.max(dt, 1e-3);
    const a = (v - this.lastHopV) / Math.max(dt, 1e-3);
    this.lastHopY = y; this.lastHopV = v;
    const kick = c.flapKick ?? 0;
    if (m === "thinking" && t > this.flutterAt) { this.flutterAt = t + 0.5 + Math.random() * 0.6; this.kickFlaps(2.2); }
    if (m === "dragging" && t > this.flutterAt) { this.flutterAt = t + 0.12 + Math.random() * 0.15; this.kickFlaps(5); }
    const tmpQ = new THREE.Quaternion();
    const twistQ = new THREE.Quaternion();
    const axis = new THREE.Vector3(1, 0, 0);
    const up = new THREE.Vector3(0, 1, 0);
    const wag = c.wag ?? 0;
    for (const f of this.flaps) {
      f.s.kick((-clamp(a, -60, 60) * 0.004 + kick * 3.2) * f.gain * dt * 60);
      f.s.update(dt);
      const sway = Math.sin(t * (sleeping ? 0.6 : 1.1) + f.phase) * (sleeping ? 0.01 : 0.022);
      let angle = f.s.value + sway + sp.flapPerk.value * (f.kind === "ear" ? 1 : 0.5);
      if (f.kind === "ear") angle += c.ears ?? 0;
      if (f.kind === "back") angle += wag;
      tmpQ.setFromAxisAngle(axis, angle);
      f.node.quaternion.copy(f.rest).multiply(tmpQ);
      if (f.kind === "back" && wag) f.node.quaternion.multiply(twistQ.setFromAxisAngle(up, wag * 1.3)); // tail swish (sideways reads best from the front)
    }

    // ---- jaw
    const jawTarget = m === "talking" ? this.mouthInput : sleeping ? 0.06 + Math.max(0, Math.sin(t * 1.4)) * 0.05 : m === "dragging" ? 0.35 : 0;
    sp.jaw.target = clamp(jawTarget + (c.jaw ?? 0), 0, 1);
    this.jaw.rotation.x = Math.max(0, sp.jaw.value) * 0.6;

    // ---- tongue (hangs over the jaw's lip when panting / blepping)
    if (this.tonguePivot) {
      const e = clamp(c.tongue ?? 0, 0, 1.2);
      this.tonguePivot.visible = e > 0.01;
      this.tonguePivot.scale.set(0.55 + 0.45 * Math.min(1, e), Math.max(0.001, e), 1);
      this.tonguePivot.rotation.x = -0.12 * e + Math.sin(t * 22.6) * 0.025 * e * (sp.jaw.value > 0.2 ? 1 : 0);
    }

    // ---- brows
    const browLift = sp.brows.value + (c.brows ?? 0);
    const towardCam = this.dock === "right" ? 1 : 0;
    this.brows.forEach((b, i) => {
      const asym = (i === towardCam ? 1 : -0.4) * (sp.browAsym.value + (c.browAsym ?? 0));
      b.node.position.y = b.restY + browLift + asym;
    });

    // ---- eyes: blink + gaze
    this.updateBlink(dt, t);
    const blink = this.blinkT >= 0 ? Math.sin(Math.PI * clamp(this.blinkT / 0.15, 0, 1)) : 0;
    const happy = clamp(sp.happy.value + (c.happy ?? 0), 0, 1);
    const open = clamp((sp.eyesOpen.value + (c.eyesOpen ?? 0)) * (1 - blink * 0.94) * (1 - happy * 0.28), 0.06, 1.2);
    for (const e of this.eyes) e.node.scale.y = e.restScaleY * open;

    let yaw = 0, pitch = 0;
    if (gaze) {
      const local = this.eyes[0].node.parent!.worldToLocal(gaze.clone());
      const eyeC = this.eyes[0].node.position.clone().lerp(this.eyes[1].node.position, 0.5);
      const d = local.sub(eyeC);
      yaw = Math.atan2(d.x, d.z);
      pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    }
    const lim = 0.42;
    sp.yaw.target = clamp(yaw + (c.lookX ?? 0), -lim, lim);
    sp.pitch.target = clamp(pitch + happy * 0.12 + (c.lookY ?? 0), -0.3, 0.26);
    for (const e of this.eyes) e.look.rotation.set(-sp.pitch.value, sp.yaw.value, 0, "YXZ");
  }

  /**
   * A second tongue that hangs from the jaw's top edge (the "lower lip"). It grows out of the mouth
   * slit, so it never has to pass through the cardboard. The original tongue stays inside the cavity
   * and is seen while talking.
   */
  private buildTongue(model: THREE.Object3D) {
    const mat = createTongueMaterial([FLOOR]);
    const inner = model.getObjectByName("Tongue") as THREE.Mesh | undefined;
    if (inner?.isMesh) {
      // tuck the in-mouth tongue lower and further back so it reads as a soft shape inside the mouth
      const m = mat.clone(); m.color.setRGB(0.5, 0.09, 0.12); inner.material = m;
      inner.position.z -= 0.03; inner.position.y -= 0.012; inner.scale.set(0.8, 0.8, 0.9);
    }
    const pivot = new THREE.Group();
    pivot.name = "Tongue_Pivot";
    pivot.position.set(0, 0.149, 0.0055);   // jaw-local: the lip (top edge of the jaw flap), at its outer face
    const hang = new THREE.Mesh(createTongueGeometry(), mat);
    hang.name = "Tongue_Out";
    hang.position.z = 0.006;
    hang.castShadow = true;
    pivot.add(hang);
    pivot.visible = false;
    this.jaw.add(pivot);
    this.tonguePivot = pivot;
  }

  private kickFlaps(strength: number) {
    for (const f of this.flaps) f.s.kick((Math.random() * 0.6 + 0.4) * strength * f.gain * (Math.random() < 0.5 ? -1 : 1));
  }

  private updateBlink(dt: number, t: number) {
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      if (this.blinkT > 0.15) {
        this.blinkT = -1;
        if (this.doubleBlink) { this.doubleBlink = false; this.nextBlink = t + 0.12; }
      }
    } else if (t >= this.nextBlink && this.mood !== "sleeping") {
      this.blinkT = 0;
      this.doubleBlink = Math.random() < 0.18;
      this.nextBlink = t + 2.2 + Math.random() * 4.2;
    }
  }
}
