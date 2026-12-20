import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * A cartoon dog tongue: flat U-shaped slab with soft bevelled edges and a centre groove. It is built
 * hanging down from y=0 (the jaw's lip), with the part above y=0 curling back into the mouth.
 * Local axes match the jaw: x across the mouth, y up along the jaw, +z out of the box.
 */
export function createTongueGeometry({ width = 0.1, length = 0.13, tuck = 0.024, thickness = 0.006 } = {}) {
  const r = width / 2;
  const shape = new THREE.Shape();
  // straight sides get intermediate points so the curl/flare bends smoothly (extrusions only bend at vertices)
  const steps = 14;
  const yAt = (i: number) => tuck + ((-length + r - tuck) * i) / steps;
  shape.moveTo(-r, tuck);
  for (let i = 1; i <= steps; i++) shape.lineTo(-r, yAt(i));
  shape.absarc(0, -length + r, r, Math.PI, 0, false);
  for (let i = steps - 1; i >= 0; i--) shape.lineTo(r, yAt(i));
  for (let i = 1; i < 6; i++) shape.lineTo(r - (2 * r * i) / 6, tuck);
  shape.lineTo(-r, tuck);

  let g: THREE.BufferGeometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness, bevelEnabled: true, bevelThickness: 0.0055, bevelSize: 0.006, bevelSegments: 4, curveSegments: 20, steps: 1,
  });
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  g = mergeVertices(g, 1e-5);

  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const front = thickness + 0.0055;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // a little thinner towards the tip, puffier near the root
    const along = THREE.MathUtils.clamp(-y / length, 0, 1);
    x *= 1 - 0.08 * along;
    // centre groove on the outer face
    if (z > front * 0.6) z -= 0.0032 * Math.exp(-((x / 0.011) ** 2)) * (1 - along * 0.5);
    // curl the root back over the lip into the mouth
    if (y > 0) { z -= y * 2.6; y *= 0.45; }
    // the tip flares slightly outward as it hangs
    z += 0.02 * along * along;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

export function createTongueMaterial(clippingPlanes: THREE.Plane[]) {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(0.7, 0.13, 0.19, THREE.LinearSRGBColorSpace),
    roughness: 0.38,
    clearcoat: 0.45,
    clearcoatRoughness: 0.25,
    sheen: 0.3,
    sheenColor: new THREE.Color(1, 0.6, 0.65),
    clippingPlanes,
  });
}
