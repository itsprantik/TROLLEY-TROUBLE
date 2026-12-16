import * as THREE from 'three';
import { Cart } from '../cart/Cart';
import { CartModel } from '../cart/CartModel';
import { ChaseCamera } from '../camera/ChaseCamera';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { Collectibles } from '../gameplay/Collectibles';
import { Popups } from '../gameplay/Popups';
import { Scoring } from '../gameplay/Scoring';
import { Kit } from '../world/Kit';
import type { Level } from '../world/Level';
import { Supermarket } from '../world/Supermarket';
import { CART, SCORE } from './Config';
import { Input } from './Input';
import { Loop } from './Loop';

const SUN_OFFSET = new THREE.Vector3(12, 24, 8);

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
  private readonly input = new Input();
  private readonly cart: Cart;
  private readonly arena: Level;
  private readonly chase: ChaseCamera;
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1.7);
  private readonly loop: Loop;
  private readonly hud = document.getElementById('hud');
  private fpsFrames = 0;
  private fpsTime = 0;
  private fps = 0;
  private paused = false;
  private readonly scoring = new Scoring();
  private readonly collectibles: Collectibles;
  private readonly popups = new Popups();
  private hitCd = 0;
  private wasTipped = false;
  private grip = 1;

  private constructor(private readonly physics: PhysicsWorld, cartModel: CartModel, kit: Kit, parent: HTMLElement) {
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

    this.arena = new Supermarket(this.scene, physics, kit);
    this.collectibles = new Collectibles(this.scene, physics);
    this.cart = new Cart(physics, cartModel);
    this.scene.add(this.cart.model.root);
    this.chase = new ChaseCamera(this.camera);

    this.input.onReset = () => {
      if (this.cart.state.speed < 3 || this.cart.tipped) this.cart.reset(); // reset only when slow or tipped
    };
    this.input.onPause = () => (this.paused = !this.paused);
    window.addEventListener('resize', () => this.resize());
    this.resize();

    this.loop = new Loop(
      (dt) => {
        if (this.paused) return;
        const t = this.cart.body.translation();
        this.grip = this.arena.gripAt(t.x, t.z);
        this.cart.preStep(this.input.state, dt, this.grip);
        this.physics.step();
        this.cart.postStep();
        this.gameplay(dt);
      },
      (alpha, dt) => this.render(alpha, dt),
    );
  }

  static async create(parent: HTMLElement): Promise<Game> {
    const [physics, model, kit] = await Promise.all([PhysicsWorld.create(), CartModel.load(), Kit.load()]);
    return new Game(physics, model, kit, parent);
  }

  start(): void {
    this.loop.start();
  }

  private resize(): void {
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** Pickups, combo, crashes. Runs once per physics step. */
  private gameplay(dt: number): void {
    const t = this.cart.body.translation();
    const st = this.cart.state;
    for (const p of this.collectibles.collect(t.x, t.z)) {
      const pts = this.scoring.pickup(p.value);
      const m = this.scoring.mult;
      this.popups.add(`+${pts}${m > 1 ? ` x${m}` : ''}`, p.pos, p.value >= 100);
    }
    if (this.hitCd > 0) this.hitCd -= dt;
    else if (this.scoring.hit(st.impact)) {
      this.hitCd = 0.4;
      this.popups.add(`-${SCORE.hitPenalty}`, new THREE.Vector3(t.x, 1.2, t.z));
    }
    if (this.cart.tipped && !this.wasTipped) {
      this.scoring.tipped();
      this.popups.add(`-${SCORE.tipPenalty}`, new THREE.Vector3(t.x, 1.6, t.z));
    }
    this.wasTipped = this.cart.tipped;
    this.scoring.update(dt, t.z);
  }

  private render(alpha: number, dt: number): void {
    this.collectibles.animate(dt);
    this.cart.render(alpha, dt);
    this.arena.sync();
    const st = this.cart.state;
    if (st.impact > 2) this.chase.shake(st.impact / 14);
    this.chase.update(dt, this.cart.model.root, { speedFrac: st.speed / CART.maxSpeed, steer: st.steer });

    const p = this.cart.model.root.position;
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).add(SUN_OFFSET);

    this.popups.update(dt, this.camera);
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
        `FPS ${this.fps}   SPEED ${this.cart.state.speed.toFixed(1)} m/s` +
        `${this.paused ? '   [PAUSED]' : ''}${this.cart.tipped ? '   [TIPPED]' : ''}${this.grip < 1 ? '   [WET]' : ''}${this.cart.state.drifting ? '   [DRIFT]' : ''}\n` +
        `SCORE ${this.scoring.score}   x${this.scoring.mult} (chain ${this.scoring.chain})   ITEMS ${this.scoring.collected}/${this.collectibles.total}   COND ${Math.round(this.scoring.condition)}%\n` +
        'W/S drive  A/D steer  Space drift  R reset (slow/tipped)  Esc pause';
    }
  }
}
