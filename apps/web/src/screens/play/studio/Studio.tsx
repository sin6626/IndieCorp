import { useEffect, useRef, useState } from 'react';
import type { GameController, GameSnapshot } from '../../../core/index.ts';
import { AvatarRow } from './AvatarRow.tsx';
import { Floor } from './Floor.tsx';
import { useSeatViews } from './parts.tsx';

export type StudioActions = {
  /** 点在职员工的工位：打开员工详情抽屉 */
  onDetail: (staffId: string) => void;
  /** 点空工位：打开人才市场 */
  onHire: () => void;
};

/**
 * v3 2D 工作室（PRD 12，UI 1.9、3.9）：DOM 座位表，状态只读 `snapshot.studio`（N26 选择器）。
 * ≥ 640px 是 2 × 4 固定工位的地板（高 280），更窄时收成 64px 的头像行；同一时间只渲染一种，所以警报呼吸同屏最多 1 个。
 *
 * 一个 requestAnimationFrame 循环同时管两件事：把当天日历进度写进 CSS 变量 `--day`（工作中的进度线 / 进度弧，
 * 读的是触发日终的同一个时钟，暂停时自然停住）；有人在思考或失联时按秒刷新「思考中 · Ns」「请假 · Ns」（不另开定时器）。
 * 两件事都不需要时循环停掉。
 */
export function Studio({ controller, snapshot, wide, actions }: { controller: GameController; snapshot: GameSnapshot; wide: boolean; actions: StudioActions }) {
  const root = useRef<HTMLElement>(null);
  const ticking = snapshot.studio.seats.some((seat) => seat.state === 'thinking' || seat.state === 'offline');
  const [nowSeconds, setNowSeconds] = useState(() => Math.floor(Date.now() / 1000));
  const running = !snapshot.clock.paused && snapshot.ending === null;

  useEffect(() => {
    const paint = () => root.current?.style.setProperty('--day', String(controller.clock.progress()));
    paint();
    if (!running && !ticking) return;
    let frame = requestAnimationFrame(function loop() {
      paint();
      if (ticking) setNowSeconds(Math.floor(Date.now() / 1000));
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  }, [controller, running, ticking, wide]);

  const views = useSeatViews(snapshot, nowSeconds);
  // 引擎只在日历推进时允许雇佣：决策卡、摊牌期间空工位不可点（与团队栏「招聘」一致）。
  const hireOpen = snapshot.state.phase === 'open';
  const props = { snapshot, views, actions, hireOpen, rootRef: root };
  return wide ? <Floor {...props} /> : <AvatarRow {...props} nowSeconds={nowSeconds} />;
}
