import * as THREE from 'three';
import { Cart } from '../cart/Cart';
import { ChaseCamera } from '../camera/ChaseCamera';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { TestArena } from '../world/TestArena';
import { CART } from './Config';
import { Input } from './Input';
import { Loop } from './Loop';

const SUN_OFFSET = new THREE.Vector3(12, 24, 8);

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
  private readonly input = new Input();
  private readonly cart: Cart;
  private readonly arena: TestArena;
  private readonly chase: ChaseCamera;
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1.7);
  private readonly loop: Loop;
  private readonly hud = document.getElementById('hud');
  private fpsFrames = 0;
  private fpsTime = 0;
  private fps = 0;

  private constructor(private readonly physics: PhysicsWorld, parent: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    parent.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0xdfe6ee);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa7b8, 1.1));

    // Shadow frustum follows the cart (small, cheap map).
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -20; sc.right = 20; sc.top = 20; sc.bottom = -20; sc.near = 1; sc.far = 80;
    this.scene.add(this.sun, this.sun.target);

    this.arena = new TestArena(this.scene, physics);
    this.cart = new Cart(physics);
    this.scene.add(this.cart.model.root);
    this.chase = new ChaseCamera(this.camera);

    this.input.onReset = () => this.cart.reset();
    window.addEventListener('resize', () => this.resize());
    this.resize();

    this.loop = new Loop(
      (dt) => {
        this.cart.preStep(this.input.state, dt);
        this.physics.step();
        this.cart.postStep();
      },
      (alpha, dt) => this.render(alpha, dt),
    );
  }

  static async create(parent: HTMLElement): Promise<Game> {
    return new Game(await PhysicsWorld.create(), parent);
  }

  start(): void {
    this.loop.start();
  }

  private resize(): void {
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  }

  private render(alpha: number, dt: number): void {
    this.cart.render(alpha, dt);
    this.arena.sync();
    this.chase.update(dt, this.cart.model.root, this.cart.state.speed / CART.maxSpeed);

    const p = this.cart.model.root.position;
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).add(SUN_OFFSET);

    this.renderer.render(this.scene, this.camera);
    this.updateHud(dt);
  }

  private updateHud(dt: number): void {
    this.fpsFrames++;
    this.fpsTime += dt;
    if (this.fpsTime < 0.25) return;
    this.fps = Math.round(this.fpsFrames / this.fpsTime);
    this.fpsFrames = 0;
    this.fpsTime = 0;
    if (this.hud) {
      this.hud.textContent =
        `FPS ${this.fps}   SPEED ${this.cart.state.speed.toFixed(1)} m/s\n` +
        'W/S drive  A/D steer  Space drift  R reset';
    }
  }
}