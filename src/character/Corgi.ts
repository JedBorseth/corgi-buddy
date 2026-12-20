import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Clip, ease, sampleTrack, spring, clamp, type Channel, type Spring } from "./motion";
import { createTongueGeometry, createTongueMaterial } from "./tongue";
import { DOG_CLIPS, FidgetScheduler, TRICK_CLIPS, type DogClipName, type Reaction } from "./personality";
import { Bulb, Gum, Magnifier, SantaHat } from "./props";

export type Mood = "idle" | "listening" | "thinking" | "searching" | "talking" | "sleeping" | "dragging";
export type Dock = "left" | "right";
export type ClipName = "greet" | "poke" | "nod" | "enter" | "yawn" | "cheer" | "land" | "land-soft" | DogClipName;
export type { Reaction } from "./personality";

const DEG = Math.PI / 180;
const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);
const BODY_MID = 0.43;      // half the box height: somersaults turn about here
const BODY_HALF_W = 0.4;    // teetering pivots on the bottom edge
/** Canvas height (css px) that frames Corgi himself; extra height is headroom above. */
const FRAME_H = 300;
const FRAME_W = 270;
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

const CLIPS: Record<ClipName, Clip> = { ...BASE_CLIPS, ...DOG_CLIPS, ...TRICK_CLIPS };

/** Tricks the "do a trick" button picks from. */
const SHOW_TRICKS: ClipName[] = [
  "spin", "dance", "peekaboo", "chase", "dive", "wave", "sneeze", "shake",
  "backflip", "cartwheel", "teeter", "fly", "bark", "nodOff", "bubblegum", "moonwalk",
];

/** Box geometry from the model (top rim height). */
const RIM_Y = 0.86;
// With the hat on, the front and back flaps fold shut and the hat sits on them; the side flaps stay
// up as ears. (Sat down in the open box, the front wall hid it from the camera.)
const HAT_Y = RIM_Y + 0.085;
/** Inward ear angle (rad, about the hinge) at which the flap tip meets the hat brim. */
const EAR_HAT_LIMIT = -1.0;

interface ActiveClip { clip: Clip; t: number; gain: number }

interface FlapRig {
  node: THREE.Object3D; rest: THREE.Quaternion; restPos: THREE.Vector3; s: Spring; gain: number; base: number; phase: number;
  kind: "front" | "back" | "ear";
  /** Extra hinge angle that folds this flap flat over the opening. */
  closeAngle: number;
  side: -1 | 0 | 1;
}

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

  // props
  private hat: SantaHat | null = null;
  private hatOn = false;
  private hatDropT = -1;     // >= 0 while the hat falls onto his head
  private hatLeaveT = -1;    // >= 0 while it flies off
  private hatAllowed = false; // he may decide to put the hat on (season / setting)
  private hatSince = 0;
  private gum: Gum | null = null;
  private engaged = false;   // the user is using him (chat open, hovering, dragging...)
  /** Called when the hat goes on or comes off (on its own, or via setHat). */
  onHatChange: ((on: boolean) => void) | null = null;
  private magnifier: Magnifier | null = null;
  private bulb: Bulb | null = null;
  private bulbT = -1;
  private lastYaw = 0;
  private lastLean = 0;
  private lastInteractAt = 0;
  private nextGestureAt = 0;
  private nextSaccadeAt = 3;
  private sacc = { x: 0, y: 0 };
  private nextTwitchAt = 5;
  private baseX = -0.09;

  // smoothed channels
  private sp = {
    bow: spring(0, 70, 0.8), lean: spring(0, 60, 0.8), turn: spring(0, 40, 0.9), brows: spring(0, 120, 0.7),
    browAsym: spring(0, 90, 0.8), sink: spring(0, 55, 0.62), eyesOpen: spring(1, 400, 1), happy: spring(0, 90, 1),
    jaw: spring(0, 900, 0.72), yaw: spring(0, 260, 1), pitch: spring(0, 260, 1), flapPerk: spring(0, 60, 0.7),
    squashMood: spring(0, 80, 0.9), shadow: spring(1, 60, 1),
    lid: spring(0, 26, 1), hatLid: spring(0, 40, 1), hatScale: spring(0, 240, 0.48), search: spring(0, 130, 0.55),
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
      const side = n.includes("Left") ? -1 : n.includes("Right") ? 1 : 0;
      this.flaps.push({
        node, rest: node.quaternion.clone(), restPos: node.position.clone(), s: spring(0, 150 + phase * 30, 0.16), gain, base: 0, phase, kind,
        closeAngle: Corgi.closingAngle(node), side,
      });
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
    this.buildProps();
    this.ready = true;
    this.setDock(this.dock, true);
  }

  // ------------------------------------------------------------------ public API
  setDock(dock: Dock, instant = false) {
    this.dock = dock;
    this.lights.scale.x = dock === "right" ? 1 : -1;
    this.baseX = dock === "right" ? -0.09 : 0.09;
    this.rig.position.x = this.baseX;
    if (this.hat) this.hat.side = dock === "right" ? -1 : 1; // tip flops away from the screen centre
    if (instant) this.sp.turn.snap(this.baseTurn());
    this.resize(); // the extra width sits on the screen-centre side
  }
  setMood(m: Mood) {
    if (m === this.mood) return;
    this.paused = false;
    this.mood = m;
    if (m === "sleeping") this.gazeOverride = null;
    if (m === "listening") this.tiltSide = -this.tiltSide; // alternate the curious head-tilt side
  }
  getMood() { return this.mood; }
  play(name: ClipName, gain = 1, fromIdle = false) {
    this.paused = false;
    if (name === "enter") this.clips = [];
    // restarting a clip replaces the running copy instead of doubling it up
    this.clips = this.clips.filter((c) => c.clip !== CLIPS[name]);
    this.clips.push({ clip: CLIPS[name], t: 0, gain });
    if (!fromIdle) this.fidgets.snooze(this.time);
  }
  /** Show off: a random trick (different from the last one). */
  trick() {
    const pool = SHOW_TRICKS.filter((n) => !this.isPlaying(n) && n !== this.lastTrick);
    const pick = pool[Math.floor(Math.random() * pool.length)] ?? "spin";
    this.lastTrick = pick;
    this.play(pick);
    return pick;
  }
  private lastTrick: ClipName | null = null;
  /** "Got it!": lightbulb pops up and lights. */
  eureka() {
    this.paused = false;
    this.bulbT = 0;
    this.play("eureka");
  }
  /** Put the Santa hat on or take it off (animated: it drops onto his head / hops off). */
  setHat(on: boolean, animate = true) {
    if (on === this.hatOn || !this.hat) { this.hatOn = on; return; }
    this.hatOn = on;
    this.hatSince = this.time;
    this.paused = false;
    this.onHatChange?.(on);
    if (on) {
      this.hatLeaveT = -1;
      // animated: front/back flaps close first, then the hat drops onto them (see updateProps)
      if (animate) this.hatDropT = 0; else { this.sp.hatScale.snap(1); this.sp.hatLid.snap(1); }
    } else {
      this.hatDropT = -1;
      // animated: the hat hops off first, then the flaps open again
      if (animate) this.hatLeaveT = 0; else { this.sp.hatScale.snap(0); this.sp.hatLid.snap(0); }
    }
  }
  get wearingHat() { return this.hatOn; }
  /** Whether he may decide to put the Santa hat on now and then; disallowing takes it off. */
  setHatAllowed(allowed: boolean) {
    this.hatAllowed = allowed;
    if (!allowed && this.hatOn) this.setHat(false);
  }
  /**
   * The user is using him (chat open, hovering, dragging, waiting on a reply): hold the big tricks
   * back. This is the only thing that resets his "left alone" clock; his own chatter doesn't.
   */
  setEngaged(on: boolean) {
    this.engaged = on;
    if (on) this.lastInteractAt = this.time;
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
    // Corgi is framed in the bottom FRAME_H css px; anything taller is headroom above him, so extend
    // the frustum upward (off-axis) instead of zooming out: his size and floor position stay put.
    const cam = this.camera;
    const top0 = cam.near * Math.tan((cam.fov * DEG) / 2);
    // Likewise sideways: the bottom-right FRAME_W x FRAME_H (bottom-left when docked left) frames him;
    // extra width is room on the screen-centre side for cartwheels and teetering.
    const frameH = Math.min(h, FRAME_H);
    const frameW = Math.min(w, FRAME_W);
    const half = top0 * (frameW / frameH);
    const extra = ((w - frameW) / frameW) * 2 * half;
    const left = this.dock === "right" ? -half - extra : -half;
    const right = this.dock === "right" ? half : half + extra;
    const top = top0 + ((h - frameH) / frameH) * 2 * top0;
    cam.aspect = w / h;
    cam.projectionMatrix.makePerspective(left, right, top, -top0, cam.near, cam.far);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  start() {
    const loop = () => {
      requestAnimationFrame(loop);
      this.clock.update();
      const dt = Math.min(this.clock.getDelta(), 1 / 15);
      if (!this.ready || !this.visible) return;
      // Throttle when calm to save GPU: 60 fps when animating, 30 idle, 20 asleep.
      const busy = this.clips.length || this.mood === "talking" || this.mood === "dragging" || this.mood === "thinking" || this.mood === "searching"
        || this.bulbT >= 0 || this.hatDropT >= 0 || this.hatLeaveT >= 0 || Math.abs(this.sp.lid.velocity) > 0.01 || Math.abs(this.sp.hatLid.velocity) > 0.01 || Math.abs(this.sp.search.velocity) > 0.01 || !!this.gum?.busy;
      const fps = busy ? 60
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
    this.clips = name && CLIPS[name] ? [{ clip: CLIPS[name], t: Math.max(0, t - 0.6), gain: 1 }] : [];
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
  /** +1 when the flap/side nearest the camera is local +x (depends on which way he's turned). */
  private nearSide(): 1 | -1 { return this.dock === "right" ? 1 : -1; }

  /** Hinge angle (about the flap's local X) that lays it flat over the opening, pointing inward. */
  private static closingAngle(node: THREE.Object3D) {
    const q = node.quaternion;
    const u = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const w = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const inward = new THREE.Vector3(-node.position.x, 0, -node.position.z).normalize();
    // direction after rotating by a: cos(a)·u + sin(a)·w; horizontal when cos(a)·u.y + sin(a)·w.y = 0
    const a0 = Math.atan2(-u.y, w.y);
    let best = a0, bestDot = -Infinity;
    for (const a of [a0, a0 + Math.PI, a0 - Math.PI]) {
      const d = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
      const dot = d.dot(inward);
      if (dot > bestDot || (Math.abs(dot - bestDot) < 1e-6 && Math.abs(a) < Math.abs(best))) { bestDot = dot; best = a; }
    }
    // normalise to (-π, π]
    while (best > Math.PI) best -= Math.PI * 2;
    while (best <= -Math.PI) best += Math.PI * 2;
    return best;
  }

  private buildProps() {
    this.hat = new SantaHat([FLOOR]);
    this.hat.group.position.set(0, HAT_Y, 0);
    this.hat.group.visible = false;
    this.hat.side = this.dock === "right" ? -1 : 1;
    this.magnifier = new Magnifier([FLOOR]);
    this.magnifier.group.visible = false;
    this.bulb = new Bulb([FLOOR]);
    this.bulb.group.visible = false;
    this.rig.add(this.hat.group, this.magnifier.group, this.bulb.group);
    this.gum = new Gum([FLOOR]);
    this.gum.group.position.set(0, 0.16, 0.012); // jaw-local: just above the lip, out of the mouth
    this.jaw.add(this.gum.group);
  }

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
    if (this.engaged) this.lastInteractAt = t;
    const calm = m === "idle" && this.clips.length === 0;
    const fidget = this.fidgets.tick(t, {
      idle: calm, tucked: this.tucked, cursorActive: t - this.lastCursorAt < 3, idleFor: t - this.lastInteractAt,
      hat: this.hatOn, hatAllowed: this.hatAllowed && !!this.hat, hatWornFor: this.hatOn ? t - this.hatSince : 0,
    });
    if (fidget === "earFlick") this.flickEar();
    else if (fidget === "hatOn") { this.setHat(true); this.play("dressUp", 1, true); }
    else if (fidget === "hatOff") { this.setHat(false); this.play("undress", 1, true); }
    else if (fidget) this.play(fidget, 1, true);
    // little signs of life between fidgets: a stray ear twitch
    if (t > this.nextTwitchAt) {
      this.nextTwitchAt = t + 4 + Math.random() * 6;
      if (calm || m === "listening") { const ears = this.flaps.filter((f) => f.kind === "ear"); ears[Math.floor(Math.random() * ears.length)]?.s.kick(-3 - Math.random() * 2.5); }
    }
    // talking: punctuate with small nods and flap gestures
    if (m === "talking" && t > this.nextGestureAt) {
      this.nextGestureAt = t + 1.3 + Math.random() * 2.2;
      if (!this.clips.some((x) => x.clip === CLIPS.gestureNear || x.clip === CLIPS.gestureFar)) this.play(Math.random() < 0.55 ? "gestureNear" : "gestureFar", 0.8 + Math.random() * 0.4, true);
    }

    // ---- mood targets
    const sleeping = m === "sleeping";
    sp.bow.target = { idle: 0, listening: 0.06, thinking: -0.02, searching: 0.03, talking: 0.02, sleeping: 0.07, dragging: -0.04 }[m];
    sp.lean.target = m === "thinking" ? Math.sin(t * 1.3) * 0.035 : sleeping ? 0.045 : m === "dragging" ? Math.sin(t * 7) * 0.05
      : m === "listening" ? 0.065 * this.tiltSide : 0;
    sp.brows.target = { idle: 0, listening: 0.016, thinking: 0.008, searching: 0.024, talking: 0.006, sleeping: -0.006, dragging: 0.034 }[m];
    sp.browAsym.target = m === "thinking" ? 0.016 : 0;
    sp.eyesOpen.target = sleeping ? 0.07 : m === "dragging" ? 1.12 : 1;
    sp.flapPerk.target = sleeping ? 0.28 : m === "listening" ? -0.12 : m === "dragging" ? -0.1 : 0;
    sp.sink.target = this.tucked ? 0.5 : 0;
    sp.squashMood.target = m === "dragging" ? 0.07 : 0;
    sp.lid.target = sleeping ? 1 : 0;           // closes up for a nap
    sp.search.target = m === "searching" ? 1 : 0;

    // body follows the cursor a little
    let gazeYaw = 0;
    // while searching, the eyes follow the magnifying glass
    const magGaze = this.magnifier && sp.search.value > 0.35 ? this.magnifier.group.getWorldPosition(new THREE.Vector3()) : null;
    const gaze = magGaze ?? this.gazeOverride ?? (sleeping ? null : this.gazeTarget);
    if (gaze) gazeYaw = clamp(Math.atan2(gaze.x, gaze.z), -0.8, 0.8);
    sp.turn.target = this.baseTurn() + (m === "dragging" ? 0 : (gazeYaw - this.baseTurn()) * 0.22);

    for (const s of Object.values(sp)) s.update(dt);

    // ---- body
    const breath = sleeping ? Math.sin(t * 1.4) * 0.022 : Math.sin(t * 2.2) * 0.01;
    const talkBob = m === "talking" ? sp.jaw.value * 0.025 : 0;
    const squash = 1 + breath + (c.squash ?? 0) + sp.squashMood.value;
    const hop = c.hop ?? 0;
    const sink = sp.sink.value;
    const n = this.nearSide();
    this.rig.position.y = hop - sink;
    this.rig.position.x = this.baseX - n * (c.shiftX ?? 0); // + shiftX = toward the screen centre
    this.rig.position.z = 0;
    this.rig.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    const bodyYaw = sp.turn.value + (c.turn ?? 0) + (c.spin ?? 0);
    const leanNow = sp.lean.value + (c.lean ?? 0);
    this.rig.rotation.set(sp.bow.value + (c.bow ?? 0) + talkBob, bodyYaw, leanNow, "YXZ");
    const flip = c.flip ?? 0, roll = c.roll ?? 0, tip = (c.tip ?? 0) * n;
    if (flip || roll || tip) this.acrobatics(bodyYaw, flip, roll, tip);
    const dYaw = Math.atan2(Math.sin(bodyYaw - this.lastYaw), Math.cos(bodyYaw - this.lastYaw)); // unwrap: a finished spin jumps 2π → 0
    const yawVel = dYaw / Math.max(dt, 1e-3), leanVel = (leanNow - this.lastLean) / Math.max(dt, 1e-3);
    this.lastYaw = bodyYaw; this.lastLean = leanNow;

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
    // lid: side flaps fold in during the first half, front and back lay over them in the second
    const lid = clamp(Math.max(sp.lid.value, c.lid ?? 0), 0, 1);
    // hat on: front/back stay folded shut under it (it hops off before they reopen)
    sp.hatLid.target = this.hat && (this.hatOn || this.hatLeaveT >= 0) ? 1 : 0;
    sp.hatLid.update(dt);
    const sideFold = ease.inOutSine(clamp(lid * 2, 0, 1));
    const fbFold = ease.inOutSine(clamp(Math.max(lid * 2 - 1, sp.hatLid.value), 0, 1));
    const near = this.nearSide();
    const thinking = m === "thinking";
    const hatWorn = this.hat ? clamp(sp.hatScale.value, 0, 1) : 0;
    for (const f of this.flaps) {
      f.s.kick((-clamp(a, -60, 60) * 0.004 + kick * 3.2) * f.gain * dt * 60);
      f.s.update(dt);
      const fold = f.kind === "ear" ? sideFold : fbFold;
      const live = 1 - fold * 0.85; // a folded flap only jiggles a little
      const sway = Math.sin(t * (sleeping ? 0.6 : 1.1) + f.phase) * (sleeping ? 0.01 : 0.022);
      let angle = f.s.value + sway + sp.flapPerk.value * (f.kind === "ear" ? 1 : 0.5);
      if (f.kind === "ear") angle += (c.ears ?? 0) + (f.side === near ? c.flapNear ?? 0 : c.flapFar ?? 0);
      if (f.kind === "back") angle += wag;
      // thinking: the flaps drum in a rolling wave, like fingers on a desk
      if (thinking) angle += Math.sin(t * 8.5 - f.phase * 1.9) * 0.11;
      // hat on: an ear can come in as far as the brim, not through it (soft stop ~20° past upright)
      if (f.kind === "ear" && hatWorn > 0 && angle < EAR_HAT_LIMIT) {
        const soft = EAR_HAT_LIMIT - 0.2 * (1 - Math.exp((angle - EAR_HAT_LIMIT) / 0.2));
        angle += (soft - angle) * hatWorn;
      }
      angle = angle * live + fold * f.closeAngle;
      tmpQ.setFromAxisAngle(axis, angle);
      f.node.quaternion.copy(f.rest).multiply(tmpQ);
      if (f.kind === "back" && wag) f.node.quaternion.multiply(twistQ.setFromAxisAngle(up, wag * 1.3 * live)); // tail swish (sideways reads best from the front)
      // front/back lie on top of the folded side flaps
      f.node.position.y = f.restPos.y + (f.kind === "ear" ? 0 : fbFold * 0.021);
    }

    this.updateProps(dt, t, c, sideFold, a, yawVel, leanVel, wag * fbFold);
    this.gum?.update(clamp(c.gum ?? 0, 0, 1), dt);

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
    // when the cursor has been still for a while, the eyes wander in little glances
    if ((m === "idle" || m === "listening") && !this.gazeOverride && t - this.lastCursorAt > 4) {
      if (t > this.nextSaccadeAt) {
        this.nextSaccadeAt = t + 1.1 + Math.random() * 2.6;
        this.sacc = Math.random() < 0.35 ? { x: 0, y: 0 } : { x: (Math.random() * 2 - 1) * 0.24, y: (Math.random() * 2 - 1) * 0.09 };
      }
    } else this.sacc = { x: 0, y: 0 };
    const lim = 0.42;
    sp.yaw.target = clamp(yaw + (c.lookX ?? 0) + this.sacc.x, -lim, lim);
    sp.pitch.target = clamp(pitch + happy * 0.12 + (c.lookY ?? 0) + this.sacc.y, -0.3, 0.26);
    for (const e of this.eyes) e.look.rotation.set(-sp.pitch.value, sp.yaw.value, 0, "YXZ");
  }

  /**
   * Somersaults and cartwheels turn about the box's middle, teetering about its bottom edge; all in
   * the body's own (yawed) frame, on top of the usual bow/lean.
   */
  private acrobatics(yaw: number, flip: number, roll: number, tip: number) {
    const qYaw = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw);
    const qBody = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.rig.rotation.x, 0, this.rig.rotation.z, "YXZ"));
    const steps: [THREE.Quaternion, THREE.Vector3][] = [
      [new THREE.Quaternion().setFromAxisAngle(X_AXIS, flip), new THREE.Vector3(0, BODY_MID, 0)],
      [new THREE.Quaternion().setFromAxisAngle(Z_AXIS, roll), new THREE.Vector3(0, BODY_MID, 0)],
      [new THREE.Quaternion().setFromAxisAngle(Z_AXIS, tip), new THREE.Vector3(-Math.sign(tip) * BODY_HALF_W, 0, 0)],
    ];
    // compose p -> R(p - c) + c for each step; the body's own rotation has no offset
    const q = new THREE.Quaternion();
    const off = new THREE.Vector3();
    for (const [r, c] of steps) {
      // new transform = old ∘ step: offset += oldQ * (c - r*c)
      const d = c.clone().sub(c.clone().applyQuaternion(r)).applyQuaternion(q);
      off.add(d);
      q.multiply(r);
    }
    q.multiply(qBody);
    this.rig.quaternion.copy(qYaw).multiply(q);
    off.applyQuaternion(qYaw);
    this.rig.position.add(off);
  }

  private updateProps(dt: number, t: number, c: Partial<Record<Channel, number>>, sideFold: number, accelY: number, yawVel: number, leanVel: number, swish: number) {
    const sp = this.sp;
    // ---- Santa hat: sits on the folded front/back flaps; poofs away while the side flaps fold over
    if (this.hat) {
      const g = this.hat.group;
      const sidesMoving = sideFold > 0.03 && sideFold < 0.97;
      let y = HAT_Y;
      let spinY = 0;
      // the drop waits for the flaps to close under it
      const waiting = this.hatDropT >= 0 && sp.hatLid.value < 0.9;
      if (this.hatDropT >= 0 && !waiting) {
        if (this.hatDropT === 0) sp.hatScale.snap(1);
        this.hatDropT += dt;
        const h = Math.max(0, 1 - this.hatDropT / 0.55);
        y += 0.75 * h * h;
        spinY = h * Math.PI;
        if (h === 0) { this.hatDropT = -1; this.play("land-soft", 1, true); this.hat.kick(-3); }
      }
      if (this.hatLeaveT >= 0) {
        this.hatLeaveT += dt;
        y += 0.45 * Math.sin(Math.min(1, this.hatLeaveT / 0.4) * Math.PI / 2);
        spinY = -this.hatLeaveT * 4;
        if (this.hatLeaveT > 0.7) this.hatLeaveT = -1;
      }
      sp.hatScale.target = this.hatOn && !waiting && !sidesMoving && !(this.hatLeaveT > 0.18) ? 1 : 0;
      sp.hatScale.update(dt);
      const s = Math.max(0, sp.hatScale.value);
      g.visible = s > 0.01 && !waiting;
      g.scale.setScalar(s);
      g.position.y = y + (c.hatHop ?? 0);
      g.rotation.y = spinY;
      this.hat.update(dt, accelY, yawVel, leanVel, c.hatTilt ?? 0, swish * 1.4);
    }

    // ---- magnifying glass: pops out beside him and sweeps back and forth in front of his face
    if (this.magnifier) {
      sp.search.update(dt);
      const k = Math.max(0, sp.search.value);
      const g = this.magnifier.group;
      g.visible = k > 0.01;
      if (g.visible) {
        const n = this.nearSide();
        g.scale.setScalar(k * 1.3);
        g.position.set(n * 0.06 + Math.sin(t * 1.5) * 0.24, 0.6 + Math.sin(t * 3.0) * 0.045 + (1 - k) * -0.1, 0.5);
        g.rotation.set(0, Math.sin(t * 1.5) * 0.25, -0.55 * n + Math.sin(t * 1.5 + 1) * 0.12);
        this.magnifier.update(t);
      }
    }

    // ---- lightbulb: pops up, flickers on, glows, then pops away
    if (this.bulb) {
      const g = this.bulb.group;
      if (this.bulbT >= 0) {
        this.bulbT += dt;
        const bt = this.bulbT;
        const appear = bt < 0.28 ? ease.outBack(bt / 0.28) : bt < 1.6 ? 1 : Math.max(0, 1 - ease.inQuad((bt - 1.6) / 0.25));
        const flicker = bt < 0.3 ? 0 : bt < 0.62 ? (Math.sin(bt * 70) > 0.1 ? 1 : 0.15) : 1;
        g.visible = appear > 0.01;
        g.scale.setScalar(Math.max(0.001, appear) * 1.35);
        g.position.set(-this.nearSide() * 0.34, 1.32 + Math.sin(bt * 5) * 0.012, 0.36);
        g.rotation.z = this.nearSide() * 0.25 + Math.sin(bt * 6) * 0.05;
        this.bulb.setGlow(flicker * Math.min(1, appear));
        if (bt > 1.86) { this.bulbT = -1; g.visible = false; this.bulb.setGlow(0); }
      } else g.visible = false;
    }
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
