import * as THREE from 'three';

interface Pop {
  el: HTMLDivElement;
  pos: THREE.Vector3;
  age: number;
}

/** Floating "+points" text at world positions (HTML overlay). */
export class Popups {
  private readonly pops: Pop[] = [];
  private readonly v = new THREE.Vector3();
  private readonly layer = document.createElement('div');

  constructor() {
    this.layer.id = 'pops';
    document.body.appendChild(this.layer);
  }

  add(text: string, pos: THREE.Vector3, gold = false): void {
    const el = document.createElement('div');
    el.className = gold ? 'pop gold' : 'pop';
    el.textContent = text;
    this.layer.appendChild(el);
    this.pops.push({ el, pos: pos.clone(), age: 0 });
  }

  update(dt: number, camera: THREE.Camera): void {
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i];
      p.age += dt;
      if (p.age > 0.9) {
        p.el.remove();
        this.pops.splice(i, 1);
        continue;
      }
      this.v.copy(p.pos).setY(p.pos.y + 0.4 + p.age * 1.2).project(camera);
      const visible = this.v.z < 1;
      p.el.style.opacity = visible ? String(1 - p.age / 0.9) : '0';
      p.el.style.transform = `translate(${(this.v.x * 0.5 + 0.5) * innerWidth}px, ${(-this.v.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -50%)`;
    }
  }
}
