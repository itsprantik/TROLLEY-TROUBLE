/** Optional CrazyGames SDK v3 wrapper. Every call is a safe no-op when the SDK is absent (local dev, other hosts). */
interface SdkGame {
  gameplayStart(): void;
  gameplayStop(): void;
  loadingStart(): void;
  loadingStop(): void;
}
interface Sdk {
  init(): Promise<void>;
  game: SdkGame;
}

const URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';

class CrazyGamesPlatform {
  private sdk: Sdk | null = null;
  private active = false;

  /** Loads and inits the SDK. Never throws; resolves after at most `timeoutMs`. */
  async init(timeoutMs = 3000): Promise<void> {
    try {
      await Promise.race([
        (async () => {
          await new Promise<void>((res, rej) => {
            const s = document.createElement('script');
            s.src = URL;
            s.onload = () => res();
            s.onerror = () => rej(new Error('sdk load failed'));
            document.head.appendChild(s);
          });
          const sdk = (window as unknown as { CrazyGames?: { SDK?: Sdk } }).CrazyGames?.SDK;
          if (!sdk) return;
          await sdk.init();
          this.sdk = sdk;
        })(),
        new Promise<void>((_, rej) => setTimeout(() => rej(new Error('sdk timeout')), timeoutMs)),
      ]);
    } catch {
      this.sdk = null; // play without the SDK
    }
  }

  loading(on: boolean): void {
    this.call(() => (on ? this.sdk?.game.loadingStart() : this.sdk?.game.loadingStop()));
  }

  /** Reports gameplay on/off; repeated identical values are ignored. */
  gameplay(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.call(() => (on ? this.sdk?.game.gameplayStart() : this.sdk?.game.gameplayStop()));
  }

  private call(fn: () => void): void {
    try {
      fn();
    } catch {
      /* SDK errors must never break the game */
    }
  }
}

export const crazyGames = new CrazyGamesPlatform();
