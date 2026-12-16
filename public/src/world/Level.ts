/** What Game needs from a level. */
export interface Level {
  /** Grip multiplier at a floor position (1 = dry). */
  gripAt(x: number, z: number): number;
  /** Copy dynamic body transforms to meshes. */
  sync(): void;
}
