import RAPIER from '@dimforge/rapier3d-compat';
import { PHYS, STEP } from '../core/Config';

type V3 = [number, number, number];

export class PhysicsWorld {
  readonly world: RAPIER.World;

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: PHYS.gravity, z: 0 });
    this.world.timestep = STEP;
  }

  static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    return new PhysicsWorld();
  }

  step(): void {
    this.world.step();
  }

  /** Static (fixed) or dynamic cuboid. `half` = half extents. */
  addBox(pos: V3, half: V3, dynamic = false, density = 0.3, yaw = 0): RAPIER.RigidBody {
    const desc = dynamic ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed();
    const body = this.world.createRigidBody(
      desc.setTranslation(...pos).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(...half).setDensity(density).setFriction(0.6).setRestitution(0.05),
      body,
    );
    return body;
  }

  /** Fixed box tilted about X (pitch > 0 raises the -Z end). Used for ramps. */
  addTilted(pos: V3, half: V3, pitch: number): RAPIER.RigidBody {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(...pos).setRotation({ x: Math.sin(pitch / 2), y: 0, z: 0, w: Math.cos(pitch / 2) }),
    );
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(...half).setFriction(0.6), body);
    return body;
  }
}