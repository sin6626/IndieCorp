/**
 * 单一日历时钟（前端数据契约 3）：日终结算和界面进度条读同一组值。时钟本身不持有定时器，由控制器唯一的定时器推动。
 *
 * 暂停原因分开记：手动暂停只能手动恢复；面板和页面隐藏的暂停在关闭或回到前台后自动恢复；
 * gate 是引擎相位（决策、摊牌、结束）带来的暂停；hold 是决策卡关闭后的 1 秒停顿（PRD 5.4 第 10 步）。
 */

export type Speed = 1 | 2;
export type PauseReason = 'manual' | 'panel' | 'hidden' | 'gate' | 'hold';

export const DAY_MS_AT_1X = 2000;

export interface ClockSnapshot {
  day: number;
  dayStartedAt: number;
  speed: Speed;
  paused: boolean;
  dayDurationMs: number;
  /** 玩家手动暂停中：顶栏显示「继续」。 */
  manualPause: boolean;
}

export class Clock {
  day: number;
  dayStartedAt: number;
  speed: Speed = 1;
  private readonly now: () => number;
  private panels = 0;
  private holdUntil = 0;
  private readonly reasons = new Set<PauseReason>();
  /** 暂停那一刻已经走过的毫秒数，继续时用它回推 dayStartedAt。 */
  private elapsedAtPause = 0;

  constructor(now: () => number, day: number) {
    this.now = now;
    this.day = day;
    this.dayStartedAt = now();
  }

  get dayDurationMs(): number {
    return DAY_MS_AT_1X / this.speed;
  }

  get paused(): boolean {
    return this.reasons.size > 0;
  }

  private elapsed(): number {
    return this.paused ? this.elapsedAtPause : this.now() - this.dayStartedAt;
  }

  progress(): number {
    return Math.min(1, this.elapsed() / this.dayDurationMs);
  }

  /** 走满一天且没有任何暂停原因时为真；顺带释放到期的 hold。 */
  due(): boolean {
    if (this.reasons.has('hold') && this.now() >= this.holdUntil) this.resume('hold');
    return !this.paused && this.progress() >= 1;
  }

  startDay(day: number): void {
    this.day = day;
    this.elapsedAtPause = 0;
    this.dayStartedAt = this.now();
  }

  pause(reason: PauseReason): void {
    if (reason === 'panel') this.panels += 1;
    if (!this.paused) this.elapsedAtPause = this.now() - this.dayStartedAt;
    this.reasons.add(reason);
  }

  resume(reason: PauseReason): void {
    if (reason === 'panel') {
      this.panels = Math.max(0, this.panels - 1);
      if (this.panels > 0) return;
    }
    if (!this.reasons.delete(reason) || this.paused) return;
    this.dayStartedAt = this.now() - this.elapsedAtPause;
  }

  setGate(closed: boolean): void {
    if (closed) {
      if (!this.reasons.has('gate')) this.pause('gate');
    } else {
      this.resume('gate');
    }
  }

  hold(ms: number): void {
    this.holdUntil = this.now() + ms;
    if (!this.reasons.has('hold')) this.pause('hold');
  }

  /** 换倍速保持当天进度比例不变。 */
  setSpeed(speed: Speed): void {
    const fraction = this.progress();
    this.speed = speed;
    if (this.paused) this.elapsedAtPause = fraction * this.dayDurationMs;
    else this.dayStartedAt = this.now() - fraction * this.dayDurationMs;
  }

  snapshot(): ClockSnapshot {
    return {
      day: this.day,
      dayStartedAt: this.dayStartedAt,
      speed: this.speed,
      paused: this.paused,
      dayDurationMs: this.dayDurationMs,
      manualPause: this.reasons.has('manual'),
    };
  }
}
