import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, -1);
const BASE_FOV = 60;

export interface CamState {
  speedFrac: number; // 0..1
  steer: number; // -1..1
}

/** Smooth chase camera: speed-sensitive distance/FOV, turn lead, impact shake. */
export class ChaseCamera {
  private readonly heading = new THREE.Vector3(0, 0, -1);
  private readonly tmp = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private snapped = false;
  private shakeAmp = 0;
  private dist = 5;
  private lead = 0;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  /** Jump straight to the target next frame (after a teleport/reset). */
  snap(): void {
    this.snapped = false;
  }

  /** Move with a teleported target so there is no fly-through. */
  offsetZ(dz: number): void {
    this.camera.position.z += dz;
  }

  /** amount ~0..1 */
  shake(amount: number): void {
    this.shakeAmp = Math.min(this.shakeAmp + amount, 1);
  }

  update(dt: number, target: THREE.Object3D, s: CamState): void {
    const fwd = this.fwd.copy(FWD).applyQuaternion(target.quaternion);
    fwd.y = 0;
    fwd.normalize();
    if (!this.snapped) this.heading.copy(fwd);
    else {
      this.heading.lerp(fwd, 1 - Math.exp(-3.5 * dt)).normalize();
      // keep the cart in view: never lag more than ~45 degrees behind
      if (this.heading.dot(fwd) < 0.7) this.heading.lerp(fwd, 0.5).normalize();
    }

    const k = (r: number) => 1 - Math.exp(-r * dt);
    this.dist += ((4.8 + 2.7 * s.speedFrac) - this.dist) * k(3);
    this.lead += (s.steer * s.speedFrac * 1.4 - this.lead) * k(4);

    this.right.crossVectors(this.heading, UP);
    this.tmp
      .copy(target.position)
      .addScaledVector(this.heading, -this.dist)
      .addScaledVector(UP, 2.5)
      .addScaledVector(this.right, -this.lead * 0.5);

    if (!this.snapped) {
      this.camera.position.copy(this.tmp);
      this.snapped = true;
    } else {
      this.camera.position.lerp(this.tmp, k(8));
    }

    // FOV widens with speed
    const fov = BASE_FOV + 12 * s.speedFrac;
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * k(3);
      this.camera.updateProjectionMatrix();
    }

    this.look.copy(target.position).addScaledVector(UP, 0.6).addScaledVector(this.right, this.lead);
    this.camera.lookAt(this.look);

    if (this.shakeAmp > 0.001) {
      const a = this.shakeAmp * 0.25;
      this.camera.position.x += (Math.random() - 0.5) * a;
      this.camera.position.y += (Math.random() - 0.5) * a;
      this.camera.position.z += (Math.random() - 0.5) * a;
      this.shakeAmp *= Math.exp(-9 * dt);
    }
  }
}
