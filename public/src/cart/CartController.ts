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
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * Arcade force model on a yaw-only dynamic body.
 * Forward = -Z at yaw 0; positive yaw = left turn.
 * Reads post-collision velocity each step, so impacts carry over naturally.
 */
export class CartController {
  private steer = 0;

  update(body: RAPIER.RigidBody, input: InputState, dt: number): DriveState {
    const q = body.rotation();
    const yaw = 2 * Math.atan2(q.y, q.w);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);

    const v = body.linvel();
    let vf = v.x * fx + v.z * fz;
    let vr = v.x * rx + v.z * rz;

    // Longitudinal
    if (input.throttle > 0 && vf < C.maxSpeed) vf = Math.min(vf + C.accel * dt, C.maxSpeed);
    if (input.brake > 0) {
      vf = vf > 0.5 ? Math.max(vf - C.brake * dt, 0) : Math.max(vf - C.reverseAccel * dt, -C.maxReverse);
    }
    if (input.throttle === 0 && input.brake === 0) vf -= vf * C.rollDrag * dt;

    // Lateral grip / drift
    vr *= Math.exp(-(input.handbrake ? C.gripDrift : C.grip) * dt);
    if (input.handbrake) vf *= Math.exp(-C.driftDrag * dt);

    // Steering: smoothed input, speed-dependent authority
    const d = input.steer - this.steer;
    this.steer += clamp(d, -C.steerSmooth * dt, C.steerSmooth * dt);
    const av = Math.abs(vf);
    const ramp = Math.min(av / C.steerRampSpeed, 1);
    const taper = 1 - 0.35 * clamp((av - C.steerPeakSpeed) / (C.maxSpeed - C.steerPeakSpeed), 0, 1);
    const dir = vf >= 0 ? 1 : -1;
    const yawRate = -this.steer * C.steerRate * ramp * taper * dir * (input.handbrake ? C.driftSteerBoost : 1);

    body.setLinvel({ x: fx * vf + rx * vr, y: v.y, z: fz * vf + rz * vr }, true);
    body.setAngvel({ x: 0, y: yawRate, z: 0 }, true);

    return { vf, vr, speed: Math.hypot(vf, vr), steer: this.steer };
  }

  reset(): void {
    this.steer = 0;
  }
}
