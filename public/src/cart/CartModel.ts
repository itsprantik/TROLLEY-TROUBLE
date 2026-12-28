import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CART } from '../core/Config';
import type { DriveState } from './CartController';

/**
 * Cart visual from public/models/cart.glb (Blender export: nodes Body, Wheel_0..3).
 * Faces -Z, handle at +Z, origin = physics body centre, floor at y = -half height.
 */
export class CartModel {
  /** Positioned/rotated (yaw only) by physics. */
  readonly root = new THREE.Group();
  private readonly tilt = new THREE.Group();
  private readonly wheels: THREE.Object3D[] = [];
  private roll = 0;

  private constructor(model: THREE.Object3D) {
    model.position.y = -CART.half[1];
    model.traverse((o) => {
      if (o.name.startsWith('Wheel_')) this.wheels.push(o);
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = true;
      for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) {
        m.metalness = Math.min(m.metalness, 0.25); // no env map: full metal renders black
        m.flatShading = true;
      }
    });
    this.tilt.add(model);
    this.root.add(this.tilt);
  }

  static async load(): Promise<CartModel> {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/cart.glb`);
    gltf.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) if (m.map) { m.map.minFilter = THREE.LinearMipmapLinearFilter; m.map.anisotropy = 8; }
    });
    return new CartModel(gltf.scene);
  }

  animate(dt: number, st: DriveState): void {
    const spin = (st.vf * dt) / 0.073; // wheel radius from the model
    for (const w of this.wheels) w.rotation.x -= spin;
    const lean = st.steer * Math.min(Math.abs(st.vf) / CART.maxSpeed, 1) * 0.1;
    const target = lean + st.tipRoll;
    this.roll += (target - this.roll) * (1 - Math.exp(-14 * dt));
    this.tilt.rotation.z = this.roll;
    // lift the pivot while tipped so the frame does not sink into the floor
    this.tilt.position.y = Math.min(Math.abs(this.roll) / CART.tipRoll, 1) * 0.35;
  }
}