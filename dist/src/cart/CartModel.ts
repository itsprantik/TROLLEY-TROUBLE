import * as THREE from 'three';
import { CART } from '../core/Config';

const mat = (color: number) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.8 });
const M = {
  basket: mat(0xd9dde3),
  inner: mat(0x3b4350),
  frame: mat(0xe63946),
  tray: mat(0x555d6b),
  wheel: mat(0x22262d),
};

const WHEEL_R = 0.15;

function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

/** Procedural low-poly cart. Faces -Z; origin = physics body centre; floor at y = -0.5. */
export class CartModel {
  /** Positioned/rotated (yaw only) by physics. */
  readonly root = new THREE.Group();
  private readonly tilt = new THREE.Group();
  private readonly wheels: THREE.Group[] = [];
  private roll = 0;

  constructor() {
    this.root.add(this.tilt);
    const t = this.tilt;
    t.add(box(0.8, 0.06, 1.3, M.tray, 0, -0.28, 0));
    t.add(box(0.9, 0.55, 1.1, M.basket, 0, 0.05, -0.1));
    t.add(box(0.78, 0.02, 0.98, M.inner, 0, 0.33, -0.1));
    t.add(box(0.9, 0.06, 0.06, M.frame, 0, 0.45, 0.7));
    for (const x of [-0.4, 0.4]) t.add(box(0.05, 0.5, 0.05, M.frame, x, 0.2, 0.65));

    const geo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.1, 10);
    for (const x of [-0.35, 0.35]) {
      for (const z of [-0.5, 0.5]) {
        const pivot = new THREE.Group();
        pivot.position.set(x, -0.5 + WHEEL_R, z);
        const w = new THREE.Mesh(geo, M.wheel);
        w.rotation.z = Math.PI / 2;
        w.castShadow = true;
        pivot.add(w);
        t.add(pivot);
        this.wheels.push(pivot);
      }
    }
  }

  /** vf = forward speed, steer = smoothed -1..1. */
  animate(dt: number, vf: number, steer: number): void {
    const spin = (vf * dt) / WHEEL_R;
    for (const w of this.wheels) w.rotation.x -= spin;
    const target = steer * Math.min(Math.abs(vf) / CART.maxSpeed, 1) * 0.1;
    this.roll += (target - this.roll) * (1 - Math.exp(-10 * dt));
    this.tilt.rotation.z = this.roll;
  }
}
