import './ui.css';
import { initTilt } from './tilt';
import { initGlass } from './glass';
import type { Breakdown } from '../gameplay/Scoring';
import type { SaveData, Settings } from '../save/SaveSystem';

export type Screen = 'menu' | 'controls' | 'settings' | 'pause' | 'results';

export type Mode = 'rush' | 'endless' | 'explore' | 'quest';

export interface UiHandlers {
  onPlay(mode: Mode): void;
  onResume(): void;
  onRestart(): void;
  onQuit(): void;
  onVolume(s: Settings): void;
  onClick(): void;
  press(code: string): void;
  release(code: string): void;
  onPause(): void;
  onReset(): void;
}

export interface HudData {
  score: number; items: number; total: number; mult: number; comboLeft: number;
  /** Centre chip: time left (Rush) or distance and lap (Endless). */
  center: { label: string; value: string; low: boolean };
  speedKmh: number; condition: number; status: string;
}

export interface ResultInfo {
  title: string;
  hint: string;
  /** Endless has no time or condition bonus rows. */
  endless: boolean;
  total: Breakdown;
  itemsTotal: number;
  newBestScore: boolean;
  newBestDistance: boolean;
  distance: number;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (n: number) => n.toLocaleString('en-US');

const HTML = `
<div id="hudp" class="hud hidden">
  <div class="chip tl"><small>SCORE</small><b id="h-score">0</b><small><span id="h-items">0/0</span> ITEMS</small></div>
  <div class="chip tc" id="h-timebox"><small id="h-clabel">TIME</small><b id="h-time">0</b></div>
  <div class="chip tr"><small>COMBO</small><b id="h-mult">x1</b><div class="bar"><i id="h-bar"></i></div></div>
  <div class="chip bl"><small>SPEED</small><b id="h-speed">0</b> <small style="display:inline">KM/H</small></div>
  <div class="chip bc" id="h-condbox"><small>CART CONDITION</small><div class="bar"><i id="h-cond"></i></div></div>
  <div id="h-status"></div>
</div>
<div id="cd" class="hidden"></div>
<div id="touch">
  <button id="t-left" aria-label="Steer left">&#9664;</button><button id="t-right" aria-label="Steer right">&#9654;</button>
  <button id="t-brake">BRAKE</button><button id="t-gas">GAS</button><button id="t-drift">DRIFT</button>
  <button id="t-pause" class="sm" aria-label="Pause">&#10074;&#10074;</button><button id="t-reset" class="sm">RESET</button>
</div>
<div id="rotate"><div>ROTATE YOUR PHONE<br><small>LANDSCAPE PLAYS BEST</small></div></div>

<section class="screen hidden" data-s="menu">
  <div>
    <h1 class="title">TROLLEY<span>TROUBLE</span></h1>
    <div class="panel stack">
      <button class="btn" id="b-rush">Checkout Rush</button>
      <button class="btn" id="b-endless">Endless Aisle</button>
      <button class="btn" id="b-quest">Quest</button>
<button class="btn" id="b-explore">Free Explore</button>
      <button class="btn alt" id="b-controls">Controls</button>
      <button class="btn alt" id="b-settings">Settings</button>
      <div class="best">RUSH BEST <b id="m-best">0</b> &nbsp; ENDLESS BEST <b id="m-ebest">0</b><br>ENDLESS FURTHEST <span id="m-edist">0</span> M &nbsp; ITEMS EVER <span id="m-items">0</span></div>
    </div>
  </div>
</section>

<section class="screen center hidden" data-s="controls">
  <div class="panel">
    <h2>Controls</h2>
    <div class="keys">
      <span><i class="k">W</i><i class="k">&#8593;</i></span><span>Accelerate</span>
      <span><i class="k">S</i><i class="k">&#8595;</i></span><span>Brake / reverse</span>
      <span><i class="k">A</i><i class="k">D</i><i class="k">&#8592;</i><i class="k">&#8594;</i></span><span>Steer</span>
      <span><i class="k">SPACE</i></span><span>Handbrake / drift</span>
      <span><i class="k">R</i></span><span>Reset (when slow or tipped)</span>
      <span><i class="k">ESC</i></span><span>Pause</span>
    </div>
    <button class="btn" data-back>Back</button>
  </div>
</section>

<section class="screen center hidden" data-s="settings">
  <div class="panel">
    <h2>Settings</h2>
    <label class="row">Master <input type="range" id="s-master" min="0" max="100"><output></output></label>
    <label class="row">Music <input type="range" id="s-music" min="0" max="100"><output></output></label>
    <label class="row">Effects <input type="range" id="s-sfx" min="0" max="100"><output></output></label>
    <label class="row">Graphics <select id="s-quality"><option value="auto">Auto</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
    <label class="row">Shadows <input type="checkbox" id="s-shadows"></label>
    <label class="row">Glass FX <input type="checkbox" id="s-glass"></label>
    <button class="btn alt" id="s-full">Fullscreen</button>
    <button class="btn" data-back>Back</button>
  </div>
</section>

<section class="screen center hidden" data-s="pause">
  <div class="panel stack">
    <h2>Paused</h2>
    <button class="btn" id="p-resume">Resume</button>
    <button class="btn alt" id="p-restart">Restart</button>
    <button class="btn alt" id="p-settings">Settings</button>
    <button class="btn alt" id="p-quit">Quit to menu</button>
  </div>
</section>

<section class="screen center hidden" data-s="results">
  <div class="panel">
    <h2 id="r-title">Checkout!</h2>
    <table class="res" id="r-table"></table>
    <div class="stats" id="r-stats"></div>
    <div class="stack"><button class="btn" id="r-again">Play again</button><button class="btn alt" id="r-menu">Menu</button></div>
  </div>
</section>`;

/** HTML/CSS interface: menus, HUD, results, touch controls. */
export class Ui {
  private readonly root = document.createElement('div');
  private current: Screen | null = null;
  private settingsFrom: Screen = 'menu';
  private hudCache = '';

  constructor(h: UiHandlers, private settings: Settings) {
    this.root.id = 'ui';
    this.root.innerHTML = HTML;
    document.body.appendChild(this.root);
    initTilt();
    initGlass();
    if (matchMedia('(pointer: coarse)').matches) {
      document.body.classList.add('touch');
      // Browsers only allow fullscreen from a completed tap (click, not pointerdown): retry on every tap until it sticks.
      const goFull = () => {
        if (document.fullscreenElement) return;
        document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
          .then(() => (screen.orientation as { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
          .catch(() => {});
      };
      document.addEventListener('click', goFull);
      document.addEventListener('touchend', goFull);
    }

    const on = (id: string, fn: () => void) =>
      $(id).addEventListener('click', () => {
        h.onClick();
        fn();
      });
    on('b-rush', () => h.onPlay('rush'));
    on('b-endless', () => h.onPlay('endless'));
    on('b-quest', () => h.onPlay('quest'));
    on('b-explore', () => h.onPlay('explore'));
    on('b-controls', () => this.show('controls'));
    on('b-settings', () => this.openSettings('menu'));
    on('p-resume', () => h.onResume());
    on('p-restart', () => h.onRestart());
    on('p-settings', () => this.openSettings('pause'));
    on('p-quit', () => h.onQuit());
    on('r-again', () => h.onRestart());
    on('r-menu', () => h.onQuit());
    this.root.querySelectorAll('[data-back]').forEach((b) =>
      b.addEventListener('click', () => {
        h.onClick();
        this.show(this.current === 'controls' ? 'menu' : this.settingsFrom);
      }),
    );

    for (const key of ['master', 'music', 'sfx'] as const) {
      const input = $<HTMLInputElement>(`s-${key}`);
      const out = input.nextElementSibling as HTMLOutputElement;
      input.value = String(Math.round(settings[key] * 100));
      out.textContent = input.value;
      input.addEventListener('input', () => {
        out.textContent = input.value;
        this.settings = { ...this.settings, [key]: Number(input.value) / 100 };
        h.onVolume(this.settings);
      });
    }

    const sel = $<HTMLSelectElement>('s-quality');
    sel.value = settings.quality;
    sel.addEventListener('change', () => { this.settings = { ...this.settings, quality: sel.value as Settings['quality'] }; h.onVolume(this.settings); });
    for (const key of ['shadows', 'glass'] as const) {
      const cb = $<HTMLInputElement>(`s-${key}`);
      cb.checked = settings[key];
      cb.addEventListener('change', () => { this.settings = { ...this.settings, [key]: cb.checked }; h.onVolume(this.settings); });
    }
    on('s-full', () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {}); });

    const touch: [string, string][] = [
      ['t-left', 'KeyA'], ['t-right', 'KeyD'], ['t-gas', 'KeyW'], ['t-brake', 'KeyS'], ['t-drift', 'Space'],
    ];
    $('t-pause').addEventListener('click', () => h.onPause());
    $('t-reset').addEventListener('click', () => h.onReset());
    for (const [id, code] of touch) {
      const b = $(id);
      const down = (e: PointerEvent) => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('on'); h.press(code); };
      const up = () => { b.classList.remove('on'); h.release(code); };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }

  show(s: Screen | null): void {
    this.current = s;
    this.root.querySelectorAll<HTMLElement>('[data-s]').forEach((el) => el.classList.toggle('hidden', el.dataset.s !== s));
  }

  get screen(): Screen | null {
    return this.current;
  }

  /** Back from settings returns to the screen that opened it. */
  private openSettings(from: Screen): void {
    this.settingsFrom = from;
    this.show('settings');
  }

  menuStats(d: SaveData): void {
    $('m-best').textContent = fmt(d.bestScore);
    $('m-ebest').textContent = fmt(d.bestEndlessScore);
    $('m-edist').textContent = fmt(Math.round(d.bestEndlessDistance));
    $('m-items').textContent = fmt(d.totalItems);
  }

  hudVisible(v: boolean): void {
    $('hudp').classList.toggle('hidden', !v);
    document.body.classList.toggle('playing', v);
  }

  hud(d: HudData): void {
    const key = [d.score, d.items, d.center.label, d.center.value, d.mult, Math.round(d.comboLeft * 20), Math.round(d.speedKmh), Math.round(d.condition), d.status].join('|');
    if (key === this.hudCache) return; // skip DOM writes when nothing visible changed
    this.hudCache = key;
    $('h-score').textContent = fmt(d.score);
    $('h-items').textContent = d.total ? `${d.items}/${d.total}` : String(d.items);
    $('h-clabel').textContent = d.center.label;
    $('h-time').textContent = d.center.value;
    $('h-timebox').classList.toggle('low', d.center.low);
    $('h-mult').textContent = `x${d.mult}`;
    $('h-bar').style.width = `${d.comboLeft * 100}%`;
    $('h-speed').textContent = String(Math.round(d.speedKmh));
    $('h-cond').style.width = `${d.condition}%`;
    $('h-condbox').classList.toggle('warn', d.condition < 30);
    $('h-status').textContent = d.status;
  }

  countdown(text: string | null): void {
    const el = $('cd');
    el.classList.toggle('hidden', text === null);
    el.textContent = text ?? '';
  }

  results(r: ResultInfo): void {
    const b = r.total;
    const row = (label: string, v: number, neg = false) =>
      `<tr class="${neg ? 'neg' : ''}"><td>${label}</td><td>${neg && v ? '-' : ''}${fmt(v)}</td></tr>`;
    $('r-title').textContent = r.title;
    $('r-table').innerHTML =
      row('Groceries', b.items) + row('Distance', b.distance) + (r.endless ? '' : row('Time left', b.time) + row('Cart condition', b.condition)) + row('Clean driving', b.clean) + row('Crash penalties', b.penalties, true) +
      `<tr class="tot"><td>Total${r.newBestScore ? '<span class="flag">NEW BEST</span>' : ''}</td><td>${fmt(b.total)}</td></tr>`;
    $('r-stats').innerHTML =
      `ITEMS ${b.collected}${r.itemsTotal ? `/${r.itemsTotal}` : ''} &nbsp; BEST COMBO x${b.bestMult} &nbsp; CRASHES ${b.crashes}<br>` +
      `DISTANCE ${fmt(Math.round(r.distance))} M${r.newBestDistance ? '<span class="flag">NEW BEST</span>' : ''}` +
      (r.hint ? `<br>${r.hint}` : '');
    this.show('results');
  }
}