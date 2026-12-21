/** What Game needs from a level. */
export interface Level {
  /** Grip multiplier at a floor position (1 = dry). */
  gripAt(x: number, z: number, y?: number): number;
  /** Fixed-step update (moving platforms). */
  update(dt: number): void;
  /** Copy dynamic body transforms to meshes. */
  sync(): void;
  /** Put the level back to its start (new run). */
  reset(): void;
  /** Streaming levels: called with the cart's height so they can build ahead and drop behind. */
  advance?(y: number): void;
}