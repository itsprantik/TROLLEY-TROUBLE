import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, -1);

/** Basic smooth chase camera (polish comes in Milestone 2). */
export class ChaseCamera {
  private readonly heading = new THREE.Vector3(0, 0, -1);
  private readonly tmp = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private snapped = false;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  update(dt: number, target: THREE.Object3D, speedFrac: number): void {
    const fwd = FWD.clone().applyQuaternion(target.quaternion);
    fwd.y = 0;
    fwd.normalize();
    if (!this.snapped) this.heading.copy(fwd);
    else this.heading.lerp(fwd, 1 - Math.exp(-4 * dt)).normalize();

    const dist = 5 + 2.5 * speedFrac;
    this.tmp
      .copy(target.position)
      .addScaledVector(this.heading, -dist)
      .addScaledVector(UP, 2.6);

    if (!this.snapped) {
      this.camera.position.copy(this.tmp);
      this.snapped = true;
    } else {
      this.camera.position.lerp(this.tmp, 1 - Math.exp(-8 * dt));
    }
    this.look.copy(target.position).addScaledVector(UP, 0.6);
    this.camera.lookAt(this.look);
  }
}
