/**
 * Procedural props for Corgi: a floppy Santa hat (skinned, with spring physics on the tip),
 * a magnifying glass for web searches and a lightbulb for "got it!" moments.
 * Everything is built in code so there are no extra assets to load.
 */
import * as THREE from "three";
import { clamp, spring, type Spring } from "./motion";

/** Cheap deterministic 3D value noise for lumpy fur (no allocation, good enough for displacement). */
function hash3(x: number, y: number, z: number) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise3(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  let n = 0;
  for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const wgt = (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
    n += wgt * hash3(xi + dx, yi + dy, zi + dz);
  }
  return n * 2 - 1;
}

/** Push vertices along their normals with layered noise: reads as fluffy fur under soft light. */
function fluff(geo: THREE.BufferGeometry, amount: number, freq: number) {
  geo.computeVertexNormals();
  const p = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = noise3(x * freq, y * freq, z * freq) * 0.65 + noise3(x * freq * 2.7, y * freq * 2.7, z * freq * 2.7) * 0.35;
    const d = amount * (0.55 + 0.45 * n);
    p.setXYZ(i, x + nrm.getX(i) * d, y + nrm.getY(i) * d, z + nrm.getZ(i) * d);
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

const furMaterial = (clip: THREE.Plane[]) => new THREE.MeshPhysicalMaterial({
  color: 0xf2ede4, roughness: 0.92, sheen: 1, sheenRoughness: 0.75, sheenColor: new THREE.Color(0xffffff), clippingPlanes: clip,
});

// ------------------------------------------------------------------ Santa hat
const HAT_H = 0.5;
const HAT_BONES = 7;

export class SantaHat {
  readonly group = new THREE.Group();
  /** Pivot the hat bounces/tilts around (sits on the box rim). */
  private body = new THREE.Group();
  private bones: THREE.Bone[] = [];
  private bend: { x: Spring; z: Spring; restX: number; restZ: number }[] = [];
  private pom!: THREE.Mesh;
  private time = 0;
  /** +1 flops the tip toward local -x, -1 toward +x (keep it on the side away from the screen centre). */
  side = 1;

  constructor(clip: THREE.Plane[]) {
    this.group.name = "Santa_Hat";
    this.group.add(this.body);

    // --- velvet cone: a lathe profile that bulges a little, skinned to a bone chain so the tip flops
    const prof: THREE.Vector2[] = [];
    const N = 28;
    for (let i = 0; i <= N; i++) {
      const v = i / N;
      const r = 0.205 * Math.pow(1 - v, 0.8) * (1 + 0.1 * Math.sin(Math.PI * v)) + 0.012;
      prof.push(new THREE.Vector2(r, v * HAT_H));
    }
    const coneGeo = new THREE.LatheGeometry(prof, 48);
    const segH = HAT_H / (HAT_BONES - 1);
    const pos = coneGeo.attributes.position as THREE.BufferAttribute;
    const skinIndex: number[] = [], skinWeight: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      const y = clamp(pos.getY(i), 0, HAT_H - 1e-4);
      const b = Math.floor(y / segH);
      const f = y / segH - b;
      skinIndex.push(b, Math.min(b + 1, HAT_BONES - 1), 0, 0);
      skinWeight.push(1 - f, f, 0, 0);
    }
    coneGeo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
    coneGeo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));

    let parent: THREE.Object3D | null = null;
    for (let i = 0; i < HAT_BONES; i++) {
      const bone = new THREE.Bone();
      bone.position.y = i === 0 ? 0 : segH;
      if (parent) parent.add(bone);
      this.bones.push(bone);
      parent = bone;
    }
    const velvet = new THREE.MeshPhysicalMaterial({
      color: 0xb0121c, roughness: 0.62, sheen: 1, sheenRoughness: 0.32, sheenColor: new THREE.Color(0xff6a6a), clippingPlanes: clip,
    });
    const cone = new THREE.SkinnedMesh(coneGeo, velvet);
    cone.name = "Hat_Cone";
    cone.add(this.bones[0]);
    cone.bind(new THREE.Skeleton(this.bones));
    cone.castShadow = true;
    cone.frustumCulled = false; // bones move it outside its bind-pose bounds
    this.body.add(cone);

    // rest pose: per-joint bend that grows toward the tip, so the top flops over backwards and
    // to one side (about 80° back and 35° sideways in total: the classic Santa hat droop)
    for (let i = 0; i < HAT_BONES; i++) {
      const k = i / (HAT_BONES - 1);
      const restX = i === 0 ? 0 : -(0.03 + 0.5 * k * k);
      const restZ = i === 0 ? 0 : 0.02 + 0.2 * k * k;
      this.bend.push({ x: spring(0, 70 - 30 * k, 0.32), z: spring(0, 70 - 30 * k, 0.32), restX, restZ });
    }

    // --- fur brim
    const brim = new THREE.Mesh(fluff(new THREE.TorusGeometry(0.218, 0.058, 28, 96), 0.018, 18), furMaterial(clip));
    brim.name = "Hat_Brim";
    brim.rotation.x = Math.PI / 2;
    brim.scale.set(1, 1, 0.92);
    brim.castShadow = true;
    this.body.add(brim);

    // --- pompom on the tip
    this.pom = new THREE.Mesh(fluff(new THREE.IcosahedronGeometry(0.058, 4), 0.016, 30), furMaterial(clip));
    this.pom.name = "Hat_Pompom";
    this.pom.position.y = segH * 0.55;
    this.pom.castShadow = true;
    this.bones[HAT_BONES - 1].add(this.pom);
  }

  /**
   * Advance the tip physics. `accelY` is the body's vertical acceleration, `yawVel` its spin rate,
   * `tilt` an extra wiggle (hatTilt channel), `swish` swings only the tip (his tail wag, when the
   * back flap is folded under the hat).
   */
  update(dt: number, accelY: number, yawVel: number, leanVel: number, tilt: number, swish = 0) {
    this.time += dt;
    for (let i = 1; i < HAT_BONES; i++) {
      const k = i / (HAT_BONES - 1);
      const b = this.bend[i];
      // inertia: the floppy top lags behind the box's motion
      b.x.kick(clamp(accelY, -40, 40) * 0.0008 * k * dt * 60);
      b.z.kick((clamp(yawVel, -14, 14) * 0.008 + clamp(leanVel, -8, 8) * 0.022) * k * dt * 60);
      b.x.update(dt); b.z.update(dt);
      // never let a big jolt (dive, spin) wind the cloth up: cap the spring state, then soft-limit the bend
      limit(b.x, 0.9); limit(b.z, 0.9);
      const idle = Math.sin(this.time * 1.3 + i * 0.6) * 0.012 * k;
      const bx = 0.45 * Math.tanh(b.x.value / 0.45), bz = 0.4 * Math.tanh((b.z.value + tilt * k * 0.25 + swish * k * k) / 0.4);
      this.bones[i].rotation.set(b.restX + bx + idle, 0, (b.restZ + bz) * this.side);
    }
    this.body.rotation.z = tilt * 0.35;
  }

  /** Give the tip a flick (e.g. on landing). */
  kick(v: number) { for (let i = 1; i < HAT_BONES; i++) this.bend[i].x.kick(v * (i / HAT_BONES)); }
}

// ------------------------------------------------------------------ magnifying glass
export class Magnifier {
  readonly group = new THREE.Group();
  private glint: THREE.Mesh;
  constructor(clip: THREE.Plane[]) {
    this.group.name = "Magnifier";
    const brass = new THREE.MeshPhysicalMaterial({ color: 0xc9953f, metalness: 1, roughness: 0.28, clearcoat: 0.6, clippingPlanes: clip });
    const wood = new THREE.MeshPhysicalMaterial({ color: 0x7a3f1d, roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.2, clippingPlanes: clip });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.016, 20, 72), brass);
    ring.castShadow = true;
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.1, 64), new THREE.MeshPhysicalMaterial({
      color: 0xdff2ff, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.22, clearcoat: 1, envMapIntensity: 2.5,
      side: THREE.DoubleSide, depthWrite: false, clippingPlanes: clip,
    }));
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.04, 20), brass);
    collar.position.y = -0.13;
    const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.15, 8, 20), wood);
    handle.position.y = -0.235;
    handle.castShadow = true;
    // a soft highlight streak that slides across the glass
    this.glint = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.16), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false, clippingPlanes: clip,
    }));
    this.glint.position.z = 0.002;
    this.glint.rotation.z = 0.6;
    const glass = new THREE.Group();
    glass.add(lens, this.glint);
    this.group.add(ring, glass, collar, handle);
    this.group.rotation.z = -0.55;
  }
  update(t: number) {
    const k = ((t * 0.45) % 1.6) - 0.3;
    this.glint.position.x = (k - 0.5) * 0.18;
    this.glint.visible = Math.abs(this.glint.position.x) < 0.075;
  }
}

// ------------------------------------------------------------------ lightbulb
export class Bulb {
  readonly group = new THREE.Group();
  readonly light = new THREE.PointLight(0xffd27a, 0, 2.2, 1.6);
  private glass: THREE.MeshPhysicalMaterial;
  private filament: THREE.MeshBasicMaterial;
  private halo: THREE.SpriteMaterial;
  constructor(clip: THREE.Plane[]) {
    this.group.name = "Bulb";
    this.glass = new THREE.MeshPhysicalMaterial({
      color: 0xfff6dc, emissive: new THREE.Color(0xffb02a), emissiveIntensity: 0, roughness: 0.08, transmission: 0,
      transparent: true, opacity: 0.55, clearcoat: 1, depthWrite: false, clippingPlanes: clip,
    });
    const prof: THREE.Vector2[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 1.32 - Math.PI * 0.5;
      const r = Math.cos(a) * 0.075;
      prof.push(new THREE.Vector2(Math.max(0.028, r), Math.sin(a) * 0.075 + (a > 0.4 ? (a - 0.4) * -0.02 : 0)));
    }
    prof.push(new THREE.Vector2(0.03, -0.1));
    const bulb = new THREE.Mesh(new THREE.LatheGeometry(prof.map((v) => new THREE.Vector2(v.x, -v.y)), 40), this.glass);
    this.filament = new THREE.MeshBasicMaterial({ color: 0x7a5a30, toneMapped: false, clippingPlanes: clip });
    const fil = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.004, 8, 24, Math.PI * 1.3), this.filament);
    fil.rotation.z = Math.PI * 0.85;
    const metal = new THREE.MeshPhysicalMaterial({ color: 0xb9b4aa, metalness: 1, roughness: 0.35, clippingPlanes: clip });
    const base = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.006, 8, 28), metal);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.105 - i * 0.012;
      base.add(ring);
    }
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.05, 24), metal);
    core.position.y = -0.125;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), new THREE.MeshStandardMaterial({ color: 0x333333, clippingPlanes: clip }));
    tip.position.y = -0.152;
    base.add(core, tip);
    // soft warm halo so "lit" reads at a glance on light and dark desktops
    this.halo = new THREE.SpriteMaterial({
      map: haloTexture(), color: 0xffc040, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const halo = new THREE.Sprite(this.halo);
    halo.scale.setScalar(0.42);
    halo.renderOrder = -1;
    this.group.add(halo, bulb, fil, base, this.light);
  }
  /** 0 = off .. 1 = fully lit. */
  setGlow(g: number) {
    this.glass.emissiveIntensity = g * 1.6;
    this.glass.color.setRGB(1, 0.96 - g * 0.12, 0.86 - g * 0.4);
    this.glass.opacity = 0.55 + g * 0.4;
    this.halo.opacity = g * 0.75;
    this.filament.color.setRGB(0.48 + g * 0.52, 0.35 + g * 0.6, 0.19 + g * 0.5);
    this.light.intensity = g * 1.4;
  }
}

// ------------------------------------------------------------------ bubblegum
/** A pink bubble blown from his mouth (parent it at the lip, +z out of the face). Pops into bits. */
export class Gum {
  readonly group = new THREE.Group();
  private bubble: THREE.Mesh;
  private bits: { m: THREE.Mesh; v: THREE.Vector3 }[] = [];
  private last = 0;
  private popT = -1;
  private time = 0;
  constructor(clip: THREE.Plane[]) {
    this.group.name = "Gum";
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xff86bd, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.2, sheen: 0.4, sheenColor: new THREE.Color(0xffd0e6),
      transparent: true, opacity: 0.9, clippingPlanes: clip,
    });
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), mat);
    this.bubble.visible = false;
    const bitGeo = new THREE.IcosahedronGeometry(1, 0);
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(bitGeo, mat);
      m.visible = false;
      this.bits.push({ m, v: new THREE.Vector3() });
      this.group.add(m);
    }
    this.group.add(this.bubble);
  }
  /** `v` is the gum channel (0..1); a sudden drop pops the bubble. */
  update(v: number, dt: number) {
    this.time += dt;
    if (this.last > 0.45 && v < this.last - 0.25) {
      const r = this.radius(this.last);
      this.popT = 0;
      for (const b of this.bits) {
        b.v.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() * 0.8).normalize().multiplyScalar(0.5 + Math.random() * 0.6);
        b.m.position.set(0, 0, r).addScaledVector(b.v, r * 0.8);
        b.m.rotation.set(Math.random() * 6, Math.random() * 6, 0);
        b.m.visible = true;
      }
    }
    this.last = v;
    const r = this.radius(v);
    this.bubble.visible = v > 0.01;
    if (this.bubble.visible) {
      const wob = Math.sin(this.time * 9) * 0.03 * v;
      this.bubble.scale.set(r * (1 + wob), r * (1 - wob), r);
      this.bubble.position.set(0, -r * 0.08, r * 0.9);
    }
    if (this.popT >= 0) {
      this.popT += dt;
      const k = this.popT / 0.4;
      for (const b of this.bits) {
        b.m.position.addScaledVector(b.v, dt);
        b.v.y -= dt * 2.5;
        b.m.scale.setScalar(0.022 * Math.max(0, 1 - k));
      }
      if (k >= 1) { this.popT = -1; for (const b of this.bits) b.m.visible = false; }
    }
  }
  private radius(v: number) { return 0.012 + v * 0.17; }
  get busy() { return this.last > 0.01 || this.popT >= 0; }
}

let haloTex: THREE.CanvasTexture | null = null;
function haloTexture() {
  if (haloTex) return haloTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.55)");
  grad.addColorStop(0.6, "rgba(255,255,255,0.12)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  haloTex = new THREE.CanvasTexture(c);
  haloTex.colorSpace = THREE.SRGBColorSpace;
  return haloTex;
}

/** Keep a spring inside ±max, killing outward velocity at the wall. */
function limit(s: Spring, max: number) {
  if (s.value > max) { s.value = max; if (s.velocity > 0) s.velocity = 0; }
  else if (s.value < -max) { s.value = -max; if (s.velocity < 0) s.velocity = 0; }
}
