export interface Settings {
  master: number;
  music: number;
  sfx: number;
  quality: 'auto' | 'low' | 'medium' | 'high';
  shadows: boolean;
  glass: boolean; // refraction / blur on the UI
}

export interface SaveData {
  bestScore: number;
  bestDistance: number;
  bestEndlessScore: number;
  bestEndlessDistance: number;
  totalItems: number;
  settings: Settings;
  /** Unlocked cosmetic ids (rewards come later). */
  unlocked: string[];
}

const KEY = 'cartchaos.save.v1';
const DEFAULT: SaveData = {
  bestScore: 0,
  bestDistance: 0,
  bestEndlessScore: 0,
  bestEndlessDistance: 0,
  totalItems: 0,
  settings: { master: 0.8, music: 0.5, sfx: 0.8, quality: 'auto', shadows: true, glass: ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) > 3 },
  unlocked: [],
};

/** LocalStorage wrapper. Never throws: storage can be blocked or full. */
export class SaveSystem {
  data: SaveData = structuredClone(DEFAULT);

  constructor() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const d = JSON.parse(raw) as Partial<SaveData>;
        this.data = { ...DEFAULT, ...d, settings: { ...DEFAULT.settings, ...d.settings } };
      }
    } catch {
      /* use defaults */
    }
  }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* ignore */
    }
  }
}