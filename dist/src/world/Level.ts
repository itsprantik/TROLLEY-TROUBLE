/** Waht Game needs from a level */
export interface Level {
  //** Grip multiplier at a floor position ( 1 = dry).  */
  gripAt(x: number, z: number): number;
  /** Fixed-step upadate ( moving platforms). */
  update(dt: number): void;
  /** Copy dynamic body transform to meshes */
  sync(): void;
  /**Put the level back to its start (new run) */
  reset(): void;
  /** Streaming levels: called with the cart's z so the can build ahead and drop behing. */
  advance?(z: number): void;
}