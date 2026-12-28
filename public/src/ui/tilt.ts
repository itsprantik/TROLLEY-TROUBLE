// 3D press/tilt feedback: buttons and panels lean toward the cursor or finger (sets --rx/--ry, used by ui.css).
const SEL = '.btn,.panel,#touch button';

export function initTilt(): void {
  let cur: HTMLElement | null = null;
  const clear = (el: HTMLElement) => { el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); };
  const aim = (e: PointerEvent) => {
    const el = (e.target as Element | null)?.closest?.(SEL) as HTMLElement | null;
    if (cur && cur !== el) clear(cur);
    cur = el;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--ry', `${(((e.clientX - r.left) / r.width - 0.5) * 16).toFixed(1)}deg`);
    el.style.setProperty('--rx', `${(-((e.clientY - r.top) / r.height - 0.5) * 16).toFixed(1)}deg`);
  };
  const reset = () => { if (cur) { clear(cur); cur = null; } };
  addEventListener('pointermove', aim, { passive: true });
  addEventListener('pointerdown', aim, { passive: true });
  addEventListener('pointerup', reset, { passive: true });
  addEventListener('pointercancel', reset, { passive: true });
}