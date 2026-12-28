import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  /** Part transform relative to the prop origin (usually identity). */
  matrix: THREE.Matrix4;
}

/** One prop template. Origin = bottom centre. */
export interface Prop {
  parts: Part[];
  size: THREE.Vector3;
}

/** Prop library from public/models/market-kit.glb (one node per prop). */
export class Kit {
  private readonly props = new Map<string, Prop>();

  static async load(): Promise<Kit> {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/market-kit.glb`);
    const kit = new Kit();
    gltf.scene.updateMatrixWorld(true);
    for (const node of gltf.scene.children) {
      const inv = node.matrixWorld.clone().invert();
      const parts: Part[] = [];
      node.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) {
          m.metalness = Math.min(m.metalness, 0.2);
          if (m.map) { m.map.minFilter = THREE.LinearMipmapLinearFilter; m.map.anisotropy = 8; m.map.needsUpdate = true; } // sharper at shallow angles
        }
        parts.push({ geometry: o.geometry, material: o.material, matrix: inv.clone().multiply(o.matrixWorld) });
      });
      kit.props.set(node.name, { parts, size: new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3()) });
    }
    return kit;
  }

  get(name: string): Prop {
    const p = this.props.get(name);
    if (!p) throw new Error(`kit prop missing: ${name}`);
    return p;
  }
}