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
  addBox(pos: V3, half: V3, dynamic = false, density = 0.3): RAPIER.RigidBody {
    const desc = dynamic ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed();
    const body = this.world.createRigidBody(desc.setTranslation(...pos));
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(...half).setDensity(density).setFriction(0.6).setRestitution(0.05),
      body,
    );
    return body;
  }
}
