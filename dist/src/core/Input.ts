export interface InputState {
  throttle: number;
  brake: number;
  /** -1 left … +1 right */
  steer: number;
  handbrake: boolean;
}

const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyR', 'Escape',
]);

export class Input {
  private readonly keys = new Set<string>();
  /** Called once per R key press. */
  onReset: () => void = () => {};
  onPause: () => void = () => {};

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (!GAME_KEYS.has(e.code)) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement) return; // keep menus keyboard-usable
      e.preventDefault();
      if (e.code === 'KeyR' && !e.repeat) this.onReset();
      if (e.code === 'Escape' && !e.repeat) this.onPause();
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  /** Touch buttons act as virtual keys. */
  press(code: string): void { this.keys.add(code); }
  release(code: string): void { this.keys.delete(code); }

  private any(...codes: string[]): number {
    return codes.some((c) => this.keys.has(c)) ? 1 : 0;
  }

  get state(): InputState {
    return {
      throttle: this.any('KeyW', 'ArrowUp'),
      brake: this.any('KeyS', 'ArrowDown'),
      steer: this.any('KeyD', 'ArrowRight') - this.any('KeyA', 'ArrowLeft'),
      handbrake: this.keys.has('Space'),
    };
  }
}
