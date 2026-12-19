import type RAPIER from '@dimforge/rapier3d-compat';
import { CART as C } from '../core/Config';
import type { InputState } from '../core/Input';

export interface DriveState {
  /** forward speed (+ = forward) */
  vf: number;
  /** sideways speed */
  vr: number;
  speed: number;
  /** smoothed steer -1..1 */
  steer: number;
  drifting: boolean;
  /** 0 = upright; otherwise signed tip roll in radians (+ = tipped to the right) */
  tipRoll: number;
  /** velocity change absorbed this step (m/s), for shake / sound */
  impact: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const IDLE: InputState = { throttle: 0, brake: 0, steer: 0, handbrake: false };

/**
 * Arcade force model on a yaw-only dynamic body.
 * Forward = -Z at yaw 0; positive yaw = left turn.
 * Reads post-collision velocity each step, so impacts carry over naturally.
 */
export class CartController {
  private steer = 0;
  private lastVx = 0;
  private lastVz = 0;
  private tipTime = 0;
  private tipSide = 1;
  /** Extra top speed (m/s), raised by Endless laps. */
  speedBonus = 0;

  /** gripMul: surface grip (1 = dry floor). */
  update(body: RAPIER.RigidBody, input: InputState, dt: number, gripMul = 1): DriveState {
    const q = body.rotation();
    const yaw = 2 * Math.atan2(q.y, q.w);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);

    const v = body.linvel();

    // Impact = velocity change we did not command (walls, props)
    const dx = v.x - this.lastVx, dz = v.z - this.lastVz;
    const impact = Math.hypot(dx, dz);
    if (this.tipTime <= 0 && Math.abs(dx * rx + dz * rz) > C.tipLateral) {
      this.tipTime = C.tipDuration;
      this.tipSide = dx * rx + dz * rz < 0 ? 1 : -1; // pushed left -> falls right
    }
    const tipped = this.tipTime > 0;
    if (tipped) this.tipTime -= dt;
    const inp = tipped ? IDLE : input;

    let vf = v.x * fx + v.z * fz;
    let vr = v.x * rx + v.z * rz;

    // Longitudinal
    const vmax = C.maxSpeed + this.speedBonus;
    if (inp.throttle > 0 && vf < vmax) vf = Math.min(vf + C.accel * dt, vmax);
    if (inp.brake > 0) {
      vf = vf > 0.5 ? Math.max(vf - C.brake * dt, 0) : Math.max(vf - C.reverseAccel * dt, -C.maxReverse);
    }
    if (inp.throttle === 0 && inp.brake === 0) vf -= vf * (tipped ? 3 : C.rollDrag) * dt;

    // Lateral grip / drift
    const drifting = inp.handbrake && Math.hypot(vf, vr) > 3;
    vr *= Math.exp(-(inp.handbrake ? C.gripDrift : C.grip) * gripMul * dt);
    if (inp.handbrake) vf *= Math.exp(-C.driftDrag * dt);

    // Steering: smoothed input, speed-dependent authority
    const d = inp.steer - this.steer;
    this.steer += clamp(d, -C.steerSmooth * dt, C.steerSmooth * dt);
    const av = Math.abs(vf);
    const ramp = Math.min(av / C.steerRampSpeed, 1);
    const taper = 1 - 0.35 * clamp((av - C.steerPeakSpeed) / (C.maxSpeed - C.steerPeakSpeed), 0, 1);
    const dir = vf >= 0 ? 1 : -1;
    const yawRate =
      -this.steer * C.steerRate * ramp * taper * dir * (inp.handbrake ? C.driftSteerBoost : 1) * (0.4 + 0.6 * gripMul);

    this.lastVx = fx * vf + rx * vr;
    this.lastVz = fz * vf + rz * vr;
    body.setLinvel({ x: this.lastVx, y: v.y, z: this.lastVz }, true);
    body.setAngvel({ x: 0, y: yawRate, z: 0 }, true);

    // Tip envelope: quick fall, hold, slow recovery
    const env = tipped ? Math.min(1, (C.tipDuration - this.tipTime) * 6, this.tipTime * 2.5) : 0;
    return {
      vf, vr, speed: Math.hypot(vf, vr), steer: this.steer, drifting,
      tipRoll: -this.tipSide * C.tipRoll * env, impact,
    };
  }

  /** True while the cart is lying on its side. */
  get tipped(): boolean {
    return this.tipTime > 0;
  }

  reset(): void {
    this.steer = 0;
    this.lastVx = this.lastVz = 0;
    this.tipTime = 0;
    this.speedBonus = 0;
  }
}
