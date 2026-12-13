import { useLayoutEffect } from 'react';
import { Navigate } from 'react-router';
import { LineupScreen } from '../screens/lineup/LineupScreen.tsx';
import { PlayShell } from '../screens/play/shell/PlayShell.tsx';
import { usePlay } from './runtime.tsx';

/** `/play`：开局前是阵容页，开局后是经营界面。刷新后内存里没有对局，回首页走「继续上局」。 */
export function PlayRoute() {
  const play = usePlay();
  const started = Boolean(play?.controller);
  // 阵容页和经营界面同一路由：开局后同样回到顶部。
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [started]);
  if (!play) return <Navigate to="/" replace />;
  if (!play.controller) return <LineupScreen play={play} />;
  return <PlayShell play={play} controller={play.controller} />;
}
