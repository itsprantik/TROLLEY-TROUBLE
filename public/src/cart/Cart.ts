import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CART } from '../core/Config';
import type { InputState } from '../core/Input';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { CartController, type DriveState } from './CartController';
import { CartModel } from './CartModel';

const EDGE = 0.1;

export class Cart {
  readonly body: RAPIER.RigidBody;
  state: DriveState = { vf: 0, vr: 0, speed: 0, steer: 0, drifting: false, tipRoll: 0, impact: 0 };

  private readonly controller = new CartController();
  private readonly prevPos = new THREE.Vector3();
  private readonly curPos = new THREE.Vector3();
  private readonly prevQuat = new THREE.Quaternion();
  private readonly curQuat = new THREE.Quaternion();

  constructor(physics: PhysicsWorld, readonly model: CartModel) {
    const w = physics.world;
    this.body = w.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(...CART.spawn)
        .enabledRotations(false, true, false)
        .setCcdEnabled(true)
        .setCanSleep(false),
    );
    w.createCollider(
      // Rounded edges (same outer size) roll over ramps and floor seams instead of snagging on them.
      RAPIER.ColliderDesc.roundCuboid(CART.half[0] - EDGE, CART.half[1] - EDGE, CART.half[2] - EDGE, EDGE)
        .setDensity(2)
        .setFriction(0)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0.05),
      this.body,
    );
    this.capture();
    this.prevPos.copy(this.curPos);
    this.prevQuat.copy(this.curQuat);
  }

  /** Call before physics.step(). */
  preStep(input: InputState, dt: number, gripMul = 1): void {
    this.prevPos.copy(this.curPos);
    this.prevQuat.copy(this.curQuat);
    this.state = this.controller.update(this.body, input, dt, gripMul);
  }

  /** Call after physics.step(). */
  postStep(): void {
    this.capture();
  }

  render(alpha: number, dt: number): void {
    const r = this.model.root;
    r.position.lerpVectors(this.prevPos, this.curPos, alpha);
    r.quaternion.slerpQuaternions(this.prevQuat, this.curQuat, alpha);
    this.model.animate(dt, this.state);
  }

  setSpeedBonus(v: number): void {
    this.controller.speedBonus = v;
  }

  /** Teleport along Z keeping velocity (Endless lap wrap). */
  shiftZ(dz: number): void {
    const t = this.body.translation();
    this.body.setTranslation({ x: t.x, y: t.y, z: t.z + dz }, true);
    this.capture();
    this.prevPos.copy(this.curPos);
  }

  get tipped(): boolean {
    return this.controller.tipped;
  }

  reset(): void {
    const b = this.body;
    b.setTranslation({ x: CART.spawn[0], y: CART.spawn[1], z: CART.spawn[2] }, true);
    b.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.controller.reset();
    this.capture();
    this.prevPos.copy(this.curPos);
    this.prevQuat.copy(this.curQuat);
  }

  private capture(): void {
    const t = this.body.translation();
    const q = this.body.rotation();
    this.curPos.set(t.x, t.y, t.z);
    this.curQuat.set(q.x, q.y, q.z, q.w);
  }
}