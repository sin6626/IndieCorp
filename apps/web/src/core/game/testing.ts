/** 只给 node --test 用的假时钟、假页面可见性和开局助手，应用代码不引用这个文件。 */

import type { Rules } from '@indiecorp/engine';
import { GameController } from './controller.ts';
import type { ControllerDeps, Scheduler, VisibilitySource } from './controller.ts';

/** 假时钟：手动推进时间，按顺序触发到期的定时器，并记录一共创建了几个定时器。 */
export class FakeScheduler implements Scheduler {
  time = 1_000_000;
  created = 0;
  private timers: { callback: () => void; ms: number; next: number }[] = [];

  now = (): number => this.time;

  setInterval = (callback: () => void, ms: number): unknown => {
    this.created += 1;
    const timer = { callback, ms, next: this.time + ms };
    this.timers.push(timer);
    return timer;
  };

  clearInterval = (handle: unknown): void => {
    this.timers = this.timers.filter((timer) => timer !== handle);
  };

  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      const timer = [...this.timers].sort((a, b) => a.next - b.next)[0];
      if (!timer || timer.next > end) break;
      this.time = timer.next;
      timer.next += timer.ms;
      timer.callback();
    }
    this.time = end;
  }
}

export class FakeVisibility implements VisibilitySource {
  private isHidden = false;
  private listeners = new Set<(hidden: boolean) => void>();
  hidden = (): boolean => this.isHidden;
  subscribe = (listener: (hidden: boolean) => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  set(hidden: boolean): void {
    this.isHidden = hidden;
    for (const listener of this.listeners) listener(hidden);
  }
}

export const IDEA = { name: 'RelayPost', oneLiner: 'Write one product update and post it everywhere.', targetUsers: 'indie developers' };

export function newGame(extra: Partial<ControllerDeps> = {}, seed = 7, rules: Rules = 'v1') {
  const scheduler = new FakeScheduler();
  const visibility = new FakeVisibility();
  const controller = GameController.create({ seed, rules, sessionId: 'session-1', idea: IDEA, team: ['mira', 'blaze'] }, { scheduler, visibility, ...extra });
  return { controller, scheduler, visibility };
}
