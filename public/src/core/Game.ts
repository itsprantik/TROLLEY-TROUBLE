import * as THREE from 'three';
import { GameAudio } from '../audio/GameAudio';
import { Cart } from '../cart/Cart';
import { CartModel } from '../cart/CartModel';
import { ChaseCamera } from '../camera/ChaseCamera';
import { Collectibles } from '../gameplay/Collectibles';
import { Popups } from '../gameplay/Popups';
import { Scoring } from '../gameplay/Scoring';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { SaveSystem } from '../save/SaveSystem';
import { crazyGames } from '../platform/CrazyGames';
import { Ui, type Mode } from '../ui/Ui';
import { Kit } from '../world/Kit';
import type { Level } from '../world/Level';
import { EndlessTrack } from '../world/EndlessTrack';
import { STORE, Supermarket } from '../world/Supermarket';
import { TRACK } from '../world/TrackGen';
import { CART, ENDLESS, RUN, SCORE } from './Config';
import { Input, type InputState } from './Input';
import { Loop } from './Loop';

const SUN_OFFSET = new THREE.Vector3(12, 24, 8);
const IDLE: InputState = { throttle: 0, brake: 0, steer: 0, handbrake: false };

type State = 'menu' | 'countdown' | 'playing' | 'paused' | 'results';

const QUESTS: { name: string; items: number; time: number; stops: [number, number][] }[] = [
  { name: 'COLLECT', items: 8, time: 60, stops: [] },
  { name: 'PICK UP CRATE', items: 0, time: 45, stops: [[0, -33]] },
  { name: 'DELIVER CRATE', items: 0, time: 60, stops: [[0, -33], [0, -66]] },
  { name: 'STOCK UP', items: 15, time: 70, stops: [] },
  { name: 'CHECKOUT RUN', items: 0, time: 40, stops: [[0, -66], [0, -92]] },
];

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
  private readonly input = new Input();
  private readonly cart: Cart;
  private readonly store: Level;
  private readonly track: Level;
  private readonly chase: ChaseCamera;
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1.7);
  private readonly loop: Loop;
  private readonly scoring = new Scoring();
  private readonly storeItems: Collectibles;
  private readonly trackItems: Collectibles;
  private readonly popups = new Popups();
  private readonly save = new SaveSystem();
  private readonly audio = new GameAudio(this.save.data.settings);
  private readonly ui: Ui;
  private readonly debug: HTMLDivElement | null;

  private mode: Mode = 'rush';
  private get tower(): boolean { return this.mode === 'endless' || this.mode === 'explore'; }
  private readonly ring = new THREE.Mesh(
    new THREE.CylinderGeometry(3, 3, 0.15, 32, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffc400, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
  );
  private qi = 0; // quest: mission index
  private qStop = 0; // quest: stops reached in this mission
  private qBase = 0; // quest: items collected when the mission started
  private qTime = 0;
  private state: State = 'menu';
  private resumeTo: State = 'playing';
  private timeLeft: number = RUN.time;
  private cdT = 0;
  private cdN = 0;
  private goT = 0;
  private saveTimer = 0;
  private hitCd = 0;
  private wasTipped = false;
  private grip = 1;
  private coarse = false;
  private pr = 1; // render scale; auto-lowered on slow devices
  private perfFrames = 0;
  private perfTime = 0;
  private fpsFrames = 0;
  private fpsTime = 0;

  private constructor(private readonly physics: PhysicsWorld, cartModel: CartModel, kit: Kit, parent: HTMLElement) {
    const coarse = (this.coarse = matchMedia('(pointer: coarse)').matches); // phones / tablets: cheaper rendering
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.pr = Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(this.pr);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    parent.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0xdfe6ee);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa7b8, 1.1));

    // Shadow frustum follows the cart (small, cheap map).
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(coarse ? 512 : 2048, coarse ? 512 : 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -20; sc.right = 20; sc.top = 20; sc.bottom = -20; sc.near = 1; sc.far = 80;
    this.scene.add(this.sun, this.sun.target);
    queueMicrotask(() => this.applyGraphics());

    this.store = new Supermarket(this.scene, physics, kit, location.search.includes('mall') ? 'mall' : 'store');
    this.storeItems = new Collectibles(this.scene, physics);
    this.trackItems = new Collectibles(this.scene, physics, true);
    this.track = new EndlessTrack(this.scene, physics, kit, this.trackItems);
    this.cart = new Cart(physics, cartModel);
    this.scene.add(this.cart.model.root);
    this.chase = new ChaseCamera(this.camera);

    this.ui = new Ui(
      {
        onPause: () => this.onEscape(),
        onReset: () => this.input.onReset(),
        onPlay: (m) => this.startRun(m),
        onRestart: () => this.startRun(this.mode),
        onResume: () => this.resume(),
        onQuit: () => this.toMenu(),
        onVolume: (s) => {
          this.save.data.settings = s;
          this.audio.setVolumes(s);
          this.applyGraphics();
          window.clearTimeout(this.saveTimer);
          this.saveTimer = window.setTimeout(() => this.save.save(), 400); // sliders fire many events
        },
        onClick: () => this.audio.click(),
        press: (c) => this.input.press(c),
        release: (c) => this.input.release(c),
      },
      this.save.data.settings,
    );

    // Browsers only allow audio after a user gesture.
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });

    this.input.onReset = () => {
      if (this.state === 'playing' && (this.cart.state.speed < 3 || this.cart.tipped)) this.cart.reset(); // only when slow or tipped
    };
    this.input.onPause = () => this.onEscape();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && (this.state === 'playing' || this.state === 'countdown')) this.pause();
    });
    window.addEventListener('resize', () => this.resize());
    this.resize();

    this.debug = location.search.includes('debug')
      ? document.body.appendChild(Object.assign(document.createElement('div'), { style: 'position:fixed;right:6px;bottom:4px;font:11px monospace;color:#000' }))
      : null;

    this.ring.visible = false;
    this.scene.add(this.ring);
    this.toMenu();
    this.loop = new Loop(
      (dt) => this.step(dt),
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

  // ---- flow --------------------------------------------------------------

  private resetRun(): void {
    this.cart.reset(this.tower ? TRACK.x - TRACK.cx : undefined);
    this.cart.setSpeedBonus(0);
    this.chase.snap();
    this.items.reset();
    this.level.reset();
    this.scoring.reset();
    this.timeLeft = RUN.time;
    this.hitCd = 0;
    this.wasTipped = false;
  }

  private toMenu(): void {
    this.resetRun();
    this.state = 'menu';
    this.ui.hudVisible(false);
    this.ui.countdown(null);
    this.ui.menuStats(this.save.data);
    this.ui.show('menu');
  }

  /** The level and pickups of the current mode. */
  private get level(): Level {
    return this.tower ? this.track : this.store;
  }

  private get items(): Collectibles {
    return this.tower ? this.trackItems : this.storeItems;
  }

  private startRun(mode: Mode): void {
    this.mode = mode;
    this.resetRun();
    this.ring.visible = false;
    if (mode === 'quest') this.questStart(0);
    this.state = 'countdown';
    this.cdT = RUN.countdown;
    this.cdN = 0;
    this.goT = 0;
    this.ui.show(null);
    this.ui.hudVisible(true);
  }

  private pause(): void {
    this.resumeTo = this.state === 'countdown' ? 'countdown' : 'playing';
    this.state = 'paused';
    this.ui.show('pause');
  }

  private resume(): void {
    this.state = this.resumeTo;
    this.ui.show(null);
  }

  private onEscape(): void {
    if (this.state === 'playing' || this.state === 'countdown') this.pause();
    else if (this.state === 'paused') (this.ui.screen === 'pause' ? () => this.resume() : () => this.ui.show('pause'))();
    else if (this.state === 'menu' && this.ui.screen !== 'menu') this.ui.show('menu');
  }

  private end(finished: boolean): void {
    this.state = 'results';
    const total = this.scoring.breakdown(this.timeLeft, finished);
    const d = this.save.data;
    const endless = this.mode === 'endless';
    const prevScore = endless ? d.bestEndlessScore : d.bestScore;
    const prevDist = endless ? d.bestEndlessDistance : d.bestDistance;
    const newBestScore = total.total > prevScore;
    const newBestDistance = this.scoring.distance > prevDist;
    if (endless) {
      d.bestEndlessScore = Math.max(prevScore, total.total);
      d.bestEndlessDistance = Math.max(prevDist, this.scoring.distance);
    } else {
      d.bestScore = Math.max(prevScore, total.total);
      d.bestDistance = Math.max(prevDist, this.scoring.distance);
    }
    d.totalItems += total.collected;
    this.save.save();
    if (finished) this.audio.finish();
    else this.audio.timeUp();
    this.ui.hudVisible(false);
    this.ui.results({
      title: endless ? 'Wrecked!' : finished ? 'Checkout!' : "Time's up",
      hint: endless ? 'THE AISLE GETS FASTER AND TOUGHER THE FURTHER YOU GO' : finished ? '' : 'REACH THE CHECKOUT FOR TIME + CONDITION BONUSES',
      endless, total, itemsTotal: this.items.total, newBestScore, newBestDistance, distance: this.scoring.distance,
    });
  }

  // ---- simulation --------------------------------------------------------

  private step(dt: number): void {
    if (this.state === 'paused' || this.state === 'results') return;

    if (this.state === 'countdown') {
      this.cdT -= dt;
      const n = Math.ceil(this.cdT);
      if (n > 0 && n !== this.cdN) {
        this.cdN = n;
        this.ui.countdown(String(n));
        this.audio.countdown();
      } else if (this.cdT <= 0) {
        this.state = 'playing';
        this.goT = 0.7;
        this.ui.countdown('GO!');
        this.audio.go();
      }
    } else if (this.goT > 0 && (this.goT -= dt) <= 0) this.ui.countdown(null);

    const t = this.cart.body.translation();
    this.grip = this.level.gripAt(t.x, t.z, t.y);
    this.level.advance?.(t.y);
    this.level.update(dt);
    this.cart.preStep(this.state === 'playing' ? this.input.state : IDLE, dt, this.grip);
    this.physics.step();
    this.cart.postStep();
    if (this.state === 'playing') this.gameplay(dt);
  }

  private questStart(i: number): void {
    this.qi = i;
    this.qStop = 0;
    this.qBase = this.scoring.collected;
    this.qTime = QUESTS[i].time;
    this.ringTo();
  }

  private ringTo(): void {
    const q = QUESTS[this.qi];
    const st = q.stops[this.qStop];
    this.ring.visible = !!st;
    if (st) this.ring.position.set(st[0], 0.1, st[1]);
  }

  private quest(dt: number, t: { x: number; z: number }): void {
    const q = QUESTS[this.qi];
    this.qTime -= dt;
    const st = q.stops[this.qStop];
    if (st && Math.hypot(t.x - st[0], t.z - st[1]) < 3.2) {
      this.qStop++;
      this.audio.tip();
      this.popups.add(this.qStop < q.stops.length ? 'CHECKPOINT' : 'REACHED', new THREE.Vector3(t.x, 1.6, t.z), true);
      this.ringTo();
    }
    if (this.qStop >= q.stops.length && this.scoring.collected - this.qBase >= q.items) {
      this.popups.add('MISSION COMPLETE', new THREE.Vector3(t.x, 2, t.z), true);
      if (this.qi + 1 >= QUESTS.length) return this.end(true);
      this.questStart(this.qi + 1);
    } else if (this.qTime <= 0) {
      this.popups.add('TIME UP - RETRY', new THREE.Vector3(t.x, 2, t.z));
      this.questStart(this.qi);
    }
  }

  /** Pickups, combo, crashes, timer, finish. Runs once per physics step. */
  private gameplay(dt: number): void {
    const t = this.cart.body.translation();
    const st = this.cart.state;
    for (const p of this.items.collect(t.x, t.z, t.y)) {
      const before = this.scoring.mult;
      const pts = this.scoring.pickup(p.value);
      const m = this.scoring.mult;
      this.popups.add(`+${pts}${m > 1 ? ` x${m}` : ''}`, p.pos, p.value >= 100);
      if (this.mode === 'endless') this.scoring.repair(p.value >= 100 ? ENDLESS.healGold : ENDLESS.heal);
      if (p.value >= 100) this.audio.gold();
      else this.audio.pickup(m);
      if (m > before) this.audio.combo();
    }
    if (this.hitCd > 0) this.hitCd -= dt;
    else if (this.scoring.hit(st.impact)) {
      this.hitCd = 0.4;
      this.audio.crash(st.impact);
      this.popups.add(`-${SCORE.hitPenalty}`, new THREE.Vector3(t.x, 1.2, t.z));
    } else if (st.impact > 2.5) {
      this.hitCd = 0.2;
      this.audio.bump(st.impact);
    }
    if (this.cart.tipped && !this.wasTipped) {
      this.scoring.tipped();
      this.audio.tip();
      this.popups.add(`-${SCORE.tipPenalty}`, new THREE.Vector3(t.x, 1.6, t.z));
    }
    this.wasTipped = this.cart.tipped;
    this.scoring.update(dt, this.tower ? -t.y * (TRACK.seg / TRACK.rise) : t.z); // tower: path metres from height

    if (this.mode === 'explore') return; // free roam: no timer, wear or end
    if (this.mode === 'quest') return this.quest(dt, t);
    if (this.mode === 'endless') {
      const km100 = this.scoring.distance / 100;
      this.cart.setSpeedBonus(Math.min(km100 * ENDLESS.speedPer100m, ENDLESS.maxSpeedBonus));
      this.scoring.wear((ENDLESS.wear + ENDLESS.wearPer100m * km100) * dt);
      if (this.scoring.condition <= 0 || t.y < this.scoring.distance / (TRACK.seg / TRACK.rise) - 15) this.end(false); // worn out or fell off the tower
      return;
    }
    this.timeLeft -= dt;
    if (t.z < STORE.finishZ) this.end(true);
    else if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.end(false);
    }
  }

  // ---- rendering ---------------------------------------------------------

  /** Settings -> renderer: resolution cap, shadows, shadow-map size, UI glass. 'auto' also adapts to FPS (see render). */
  private applyGraphics(): void {
    const s = this.save.data.settings;
    const q = s.quality;
    this.pr = Math.min(window.devicePixelRatio, q === 'low' ? 1 : q === 'medium' ? 1.5 : 2);
    this.renderer.setPixelRatio(this.pr);
    this.sun.castShadow = s.shadows && q !== 'low';
    const ms = q === 'high' || (q === 'auto' && !this.coarse) ? 2048 : q === 'medium' ? 1024 : 512;
    if (this.sun.shadow.mapSize.x !== ms) {
      this.sun.shadow.mapSize.set(ms, ms);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    document.body.classList.toggle('lite-ui', !s.glass || q === 'low');
    this.resize();
  }

  private resize(): void {
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  }

  private render(alpha: number, dt: number): void {
    crazyGames.gameplay(this.state === 'playing');
    this.items.animate(dt);
    this.cart.render(alpha, dt);
    this.level.sync();
    const st = this.cart.state;
    if (st.impact > 2) this.chase.shake(st.impact / 14);
    this.chase.update(dt, this.cart.model.root, { speedFrac: Math.min(st.speed / CART.maxSpeed, 1), steer: st.steer });

    const p = this.cart.model.root.position;
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).add(SUN_OFFSET);

    this.audio.update(st, this.state === 'playing');
    this.popups.update(dt, this.camera);
    if (this.state === 'countdown' || this.state === 'playing' || this.state === 'paused') this.ui.hud({
      score: this.scoring.score,
      items: this.scoring.collected,
      total: this.items.total,
      center:
        this.mode === 'endless'
          ? { label: 'FLOOR', value: String(Math.max(1, Math.floor(this.cart.body.translation().y / TRACK.rise) + 1)), low: false }
          : this.mode === 'quest'
            ? { label: `${this.qi + 1}/${QUESTS.length} ${QUESTS[this.qi].name}${QUESTS[this.qi].items ? ` ${Math.min(QUESTS[this.qi].items, this.scoring.collected - this.qBase)}/${QUESTS[this.qi].items}` : ''}`, value: String(Math.max(0, Math.ceil(this.qTime))), low: this.qTime <= 10 }
          : this.mode === 'explore'
            ? { label: 'FREE EXPLORE · FLOOR', value: String(Math.max(1, Math.floor(this.cart.body.translation().y / TRACK.rise) + 1)), low: false }
            : { label: 'TIME', value: String(Math.max(0, Math.ceil(this.timeLeft))), low: this.timeLeft <= 10 },
      mult: this.scoring.mult,
      comboLeft: this.scoring.comboLeft,
      speedKmh: st.speed * 3.6,
      condition: this.scoring.condition,
      status: this.cart.tipped ? 'TIPPED!' : st.drifting ? 'DRIFT' : this.grip < 1 ? 'WET FLOOR' : '',
    });
    this.renderer.render(this.scene, this.camera);

    if (this.state === 'playing' && dt < 0.5 && this.save.data.settings.quality === 'auto') { // adaptive quality: drop resolution, then shadows, when slow
      this.perfFrames++;
      this.perfTime += dt;
      if (this.perfTime >= 2) {
        const fps = this.perfFrames / this.perfTime;
        if (fps < 32) {
          document.body.classList.add('lite-ui'); // refraction is per-frame work: drop it first
          if (this.pr > 1) { this.pr = Math.max(1, this.pr - 0.25); this.renderer.setPixelRatio(this.pr); this.resize(); }
          else if (this.sun.castShadow && fps < 24) this.sun.castShadow = false;
        }
        this.perfFrames = 0;
        this.perfTime = 0;
      }
    }
    if (this.debug) {
      this.fpsFrames++;
      this.fpsTime += dt;
      if (this.fpsTime >= 0.5) {
        this.debug.textContent = `${Math.round(this.fpsFrames / this.fpsTime)} fps`;
        this.fpsFrames = 0;
        this.fpsTime = 0;
      }
    }
  }
}