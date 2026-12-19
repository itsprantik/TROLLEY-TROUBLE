/** What Game needs from a level. */
export interface Level {
  /** Grip multiplier at a floor position (1 = dry). */
  gripAt(x: number, z: number): number;
  /** Fixed-step update (moving platforms). */
  update(dt: number): void;
  /** Copy dynamic body transforms to meshes. */
  sync(): void;
  /** Put loose boxes back and remove extras (new run). */
  reset(): void;
  /** Drop extra loose boxes into free spots (Endless difficulty). */
  spawnBoxes(n: number): void;
}