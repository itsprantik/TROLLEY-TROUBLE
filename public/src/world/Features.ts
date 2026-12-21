import RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

/**
 * Box geometry for a slope from (z0, y0) to (z1, y1).
 * `lift` raises the top surface along its normal; `thick` is the half thickness (rails use lift 1.3, thick 0.65, ext 0).
 */
export function rampGeom(z0: number, z1: number, y0: number, y1: number, lift = 0, thick = 1, ext = 1.5) {
  const dir = z0 >= z1 ? 1 : -1; // 1: rises toward -Z, -1: rises toward +Z
  const pitch = dir * Math.atan2(y1 - y0, Math.abs(z0 - z1));
  // The low end continues `ext` m below the floor so the cart meets the slope, not a knife-edge end face.
  const zs = z0 + dir * ext, ys = y0 - ext * Math.tan(Math.abs(pitch));
  const off = lift - thick;
  return {
    pitch,
    length: Math.hypot(zs - z1, y1 - ys),
    thick,
    y: (ys + y1) / 2 + Math.cos(pitch) * off,
    z: (zs + z1) / 2 + Math.sin(pitch) * off,
  };
}

/** Fixed sloped box (ramp or rail) spanning x0..x1. */
export function addRamp(physics: PhysicsWorld, x0: number, x1: number, g: ReturnType<typeof rampGeom>): void {
  physics.addTilted([(x0 + x1) / 2, g.y, g.z], [(x1 - x0) / 2, g.thick, g.length / 2], g.pitch);
}

/**
 * Auto-cycling elevator: waits at the bottom, rises, waits at the top, lowers.
 * Kinematic platform with a skirt on its +Z edge that closes the shaft entrance while the platform is up.
 */
export class Lift {
  readonly body: RAPIER.RigidBody;
  readonly rise: number;
  private t = 0;

  constructor(
    physics: PhysicsWorld,
    readonly x: number,
    readonly z: number,
    readonly w: number,
    readonly d: number,
    readonly yLow: number,
    readonly yHigh: number,
    private readonly wait = 3,
    private readonly travel = 4,
  ) {
    this.rise = yHigh - yLow;
    const w3 = physics.world;
    this.body = w3.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, yLow, z));
    w3.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, 0.2, d / 2).setTranslation(0, -0.2, 0).setFriction(0.6), this.body);
    const h = (this.rise + 0.6) / 2;
    w3.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h, 0.1).setTranslation(0, -0.4 - h, d / 2 - 0.1), this.body);
  }

  /** Platform top height at the current time. */
  get y(): number {
    const { wait: a, travel: b } = this;
    const t = this.t;
    const k = t < a ? 0 : t < a + b ? (t - a) / b : t < 2 * a + b ? 1 : 1 - (t - 2 * a - b) / b;
    return this.yLow + this.rise * k * k * (3 - 2 * k); // smoothstep
  }

  update(dt: number): void {
    this.t = (this.t + dt) % (2 * (this.wait + this.travel));
    this.body.setNextKinematicTranslation({ x: this.x, y: this.y, z: this.z });
  }
}