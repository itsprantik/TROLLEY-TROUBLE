import { SCORE as S } from '../core/Config';

export interface Breakdown {
  items: number;
  distance: number;
  time: number;
  condition: number;
  clean: number;
  penalties: number;
  total: number;
  collected: number;
  bestMult: number;
  crashes: number;
}

/** Score, combo and cart condition. Time is passed in by the game mode. */
export class Scoring {
  score = 0; // running score (items + clean bonuses - penalties)
  chain = 0;
  condition = 100;
  collected = 0;
  crashes = 0;
  distance = 0;
  private items = 0;
  private clean = 0;
  private penalties = 0;
  private sinceLast = Infinity;
  private cleanTime = 0;
  private bestMult = 1;

  get mult(): number {
    return Math.min(1 + Math.floor(this.chain / S.chainPerLevel), S.maxMult);
  }

  /** Returns points awarded (multiplier applied). */
  pickup(value: number): number {
    this.chain++;
    this.sinceLast = 0;
    this.collected++;
    this.bestMult = Math.max(this.bestMult, this.mult);
    const pts = value * this.mult;
    this.items += pts;
    this.score += pts;
    return pts;
  }

  /** Crash with the given absorbed velocity change; returns true if it counted. */
  hit(impact: number): boolean {
    if (impact < S.hitImpact) return false;
    this.chain = 0;
    this.cleanTime = 0;
    this.crashes++;
    this.condition = Math.max(0, this.condition - (impact - S.hitImpact) * S.conditionLoss - 2);
    this.penalties += S.hitPenalty;
    this.score -= S.hitPenalty;
    return true;
  }

  /** Passive condition loss (Endless). */
  wear(amount: number): void {
    this.condition = Math.max(0, this.condition - amount);
  }

  repair(amount: number): void {
    this.condition = Math.min(100, this.condition + amount);
  }

  tipped(): void {
    this.penalties += S.tipPenalty;
    this.score -= S.tipPenalty;
  }

  /** Call every fixed step. z = cart world z (start at 0, route runs toward -Z). */
  update(dt: number, z: number): void {
    this.distance = Math.max(this.distance, -z);
    this.sinceLast += dt;
    if (this.sinceLast > S.comboWindow) this.chain = 0;
    this.cleanTime += dt;
    if (this.cleanTime >= S.cleanInterval) {
      this.cleanTime -= S.cleanInterval;
      this.clean += S.cleanBonus;
      this.score += S.cleanBonus;
    }
  }

  /** Fraction of the combo window left (for the HUD bar). */
  get comboLeft(): number {
    return this.chain > 0 ? Math.max(0, 1 - this.sinceLast / S.comboWindow) : 0;
  }

  /** Final score. timeLeft only counts when the run finished at the checkout. */
  breakdown(timeLeft = 0, finished = false): Breakdown {
    const distance = Math.round(this.distance * S.perMetre);
    const time = finished ? Math.round(timeLeft * S.perSecondLeft) : 0;
    const condition = finished ? Math.round(this.condition * S.perConditionPoint) : 0;
    const total = Math.max(0, this.items + this.clean + distance + time + condition - this.penalties);
    return {
      items: this.items, distance, time, condition, clean: this.clean, penalties: this.penalties,
      total, collected: this.collected, bestMult: this.bestMult, crashes: this.crashes,
    };
  }

  reset(): void {
    Object.assign(this, new Scoring());
  }
}
