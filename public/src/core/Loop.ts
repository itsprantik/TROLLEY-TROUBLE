import { STEP } from './Config';

/** Fixed-step simulation, variable-rate render with interpolation alpha. */
export class Loop {
  private acc = 0;
  private last = 0;
  private raf = 0;

  constructor(
    private readonly step: (dt: number) => void,
    private readonly render: (alpha: number, frameDt: number) => void,
  ) {}

  start(): void {
    this.last = performance.now();
    const tick = (t: number) => {
      const frame = Math.min((t - this.last) / 1000, 0.1);
      this.last = t;
      this.acc += frame;
      while (this.acc >= STEP) {
        this.step(STEP);
        this.acc -= STEP;
      }
      this.render(this.acc / STEP, frame);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }
}
