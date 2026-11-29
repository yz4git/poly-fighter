/** Presentation-only, fixed-window frame pacing; never changes the 60 Hz combat clock. */
export const TPS_FRAME_BUDGET_MS = 1000 / 60;
const WINDOW_FRAMES = 90;
const LEVELS = [1, 0.875, 0.75] as const;

export interface TpsFrameReport {
  averageMs: number;
  slowFraction: number;
  scale: number;
  changed: boolean;
}

export class TpsFrameBudget {
  private level = 0;
  private frames = 0;
  private total = 0;
  private slow = 0;
  private healthyWindows = 0;
  private warmup = 60;

  get scale(): number { return LEVELS[this.level] ?? 1; }

  reset(resetScale = false): void {
    this.frames = this.total = this.slow = this.healthyWindows = 0;
    this.warmup = 60;
    if (resetScale) this.level = 0;
  }

  sample(milliseconds: number, adaptive: boolean): TpsFrameReport | null {
    // Visibility and pause handlers reset suspension explicitly. Visible slow
    // frames must count toward adaptive quality, even under severe overload.
    // A single extreme hitch is winsorized, not allowed to dominate a window.
    if (!Number.isFinite(milliseconds) || milliseconds <= 0) return null;
    const measured = Math.min(milliseconds, 250);
    if (this.warmup > 0) { this.warmup -= 1; return null; }
    this.frames += 1;
    this.total += measured;
    if (milliseconds > TPS_FRAME_BUDGET_MS * 1.3) this.slow += 1;
    if (this.frames < WINDOW_FRAMES) return null;

    const averageMs = this.total / this.frames;
    const slowFraction = this.slow / this.frames;
    const oldLevel = this.level;
    this.frames = this.total = this.slow = 0;
    if (adaptive && averageMs > 20 && slowFraction > 0.30) {
      this.level = Math.min(LEVELS.length - 1, this.level + 1);
      this.healthyWindows = 0;
    } else if (adaptive && averageMs <= 17.5 && slowFraction < 0.08) {
      this.healthyWindows += 1;
      if (this.healthyWindows >= 3 && this.level > 0) {
        this.level -= 1;
        this.healthyWindows = 0;
      }
    } else {
      this.healthyWindows = 0;
    }
    const changed = this.level !== oldLevel;
    if (changed) this.warmup = 60;
    return { averageMs, slowFraction, scale: this.scale, changed };
  }
}
