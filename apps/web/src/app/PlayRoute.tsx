import { useEffect, useLayoutEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { readSave, useGame } from '../core/index.ts';
import type { GameController } from '../core/index.ts';
import { EndingScreen } from '../screens/ending/EndingScreen.tsx';
import { LineupScreen } from '../screens/lineup/LineupScreen.tsx';
import { PlayShell } from '../screens/play/shell/PlayShell.tsx';
import { Toaster } from '../ui/Toast.tsx';
import { useI18n, usePlay, usePlays, useRuntime } from './runtime.tsx';
import type { Play } from './runtime.tsx';

/**
 * `/play`：开局前是阵容页，开局后是经营界面，对局结束后是结局页。
 * 刷新后内存里没有对局：已结束的对局直接恢复结局页（PRD 15，开新局前可再次导出）；未结束的回首页走「继续上局」。
 */
export function PlayRoute() {
  const play = usePlay();
  const started = Boolean(play?.controller);
  // 阵容页和经营界面同一路由：开局后同样回到顶部。
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [started]);
  if (!play) return <RestoreEnded />;
  if (!play.controller) return <LineupScreen play={play} />;
  return <Game play={play} controller={play.controller} />;
}

function Game({ play, controller }: { play: Play; controller: GameController }) {
  const { t } = useI18n();
  const { ending } = useGame(controller);
  useLayoutEffect(() => {
    if (ending) window.scrollTo(0, 0);
  }, [ending]);
  return (
    <>
      {ending ? <EndingScreen play={play} controller={controller} /> : <PlayShell play={play} controller={controller} />}
      <Toaster closeLabel={t('ui.close')} />
    </>
  );
}

function RestoreEnded() {
  const { storage } = useRuntime();
  const plays = usePlays();
  const [saved] = useState(() => readSave(storage));
  const ended = saved?.ok && saved.game.state.phase === 'over' ? saved.game : null;
  useEffect(() => {
    if (ended && !plays.getSnapshot()) plays.resume(ended);
  }, [ended, plays]);
  return ended ? null : <Navigate to="/" replace />;
}
