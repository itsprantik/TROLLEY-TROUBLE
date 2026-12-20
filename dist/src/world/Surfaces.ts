import * as THREE from 'three';

export interface PuddleSpec { x: number; z: number; hw: number; hd: number; y?: number }

/** Glossy blob puddle (pale rim, bright body, light streak), positioned at the spec. `water` shimmers; the caller animates it. */
export function makePuddle(w: PuddleSpec, i: number): { group: THREE.Group; water: THREE.MeshStandardMaterial } {
  const blob = (k: number) => {
    const sh = new THREE.Shape();
    const n = 28;
    for (let j = 0; j <= n; j++) {
      const a = (j / n) * Math.PI * 2;
      const r = k * (1 + 0.1 * Math.sin(a * 3 + i * 2) + 0.06 * Math.sin(a * 5 + i));
      const x = Math.cos(a) * w.hw * r, y = Math.sin(a) * w.hd * r;
      j ? sh.lineTo(x, y) : sh.moveTo(x, y);
    }
    return new THREE.ShapeGeometry(sh);
  };
  const group = new THREE.Group();
  const layer = (k: number, color: number, opacity: number, y: number, rough: number) => {
    const mat = new THREE.MeshStandardMaterial({ color, transparent: true, opacity, roughness: rough, metalness: 0.2, depthWrite: false });
    const m = new THREE.Mesh(blob(k), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  layer(1.0, 0xcfe9ff, 0.5, 0.015, 0.4); // wet rim
  const water = layer(0.9, 0x3d9bff, 0.7, 0.02, 0.05); // glossy body
  layer(0.45, 0xffffff, 0.35, 0.025, 0.1).scale.set(0.8, 0.5, 1); // highlight
  group.position.set(w.x, w.y ?? 0, w.z);
  return { group, water: water.material as THREE.MeshStandardMaterial };
}

/** Pulse the puddle opacity; call every frame. */
export function shimmer(mats: THREE.MeshStandardMaterial[]): void {
  const t = performance.now() / 1000;
  mats.forEach((m, i) => (m.opacity = 0.66 + 0.06 * Math.sin(t * 2 + i)));
}

/** Tiled floor material with 1 m tiles; the texture repeat is fixed for a w x l metre surface. */
export function tiledFloor(w: number, l: number): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = '#e7edf4'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#d3dce8'; g.fillRect(0, 0, 64, 64); g.fillRect(64, 64, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(w / 2, l / 2);
  t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
}