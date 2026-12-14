import { lazy, Suspense, useLayoutEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { HomeScreen } from '../screens/home/HomeScreen.tsx';
import { LeaderboardScreen } from '../screens/leaderboard/LeaderboardScreen.tsx';
import { ListAgentScreen } from '../screens/list-agent/ListAgentScreen.tsx';
import { ShareScreen } from '../screens/share/ShareScreen.tsx';
import { PlayRoute } from './PlayRoute.tsx';

// 只在开发环境注册。生产构建里 import.meta.env.DEV 是字面量 false，
// 这些动态导入和下面的 <Route> 都会被摇掉，dist 里没有 /dev/ui 和 /dev/replay。
const DevUiPage = import.meta.env.DEV ? lazy(() => import('./dev/DevUiPage.tsx')) : null;
const ReplayPage = import.meta.env.DEV ? lazy(() => import('./dev/ReplayPage.tsx')) : null;

function Placeholder({ name }: { name: string }) {
  return <main data-route={name}>{name}</main>;
}

export function AppRoutes() {
  // BrowserRouter 不管滚动位置：换页时回到顶部，否则从首页表单处点「开始经营」，阵容页会停在半截。
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <Routes>
      <Route path="/" element={<HomeScreen />} />
      <Route path="/play" element={<PlayRoute />} />
      <Route path="/leaderboard" element={<LeaderboardScreen />} />
      <Route path="/list-agent" element={<ListAgentScreen />} />
      <Route path="/r/:id" element={<ShareScreen />} />
      {DevUiPage && (
        <Route
          path="/dev/ui"
          element={
            <Suspense>
              <DevUiPage />
            </Suspense>
          }
        />
      )}
      {ReplayPage && (
        <Route
          path="/dev/replay"
          element={
            <Suspense>
              <ReplayPage />
            </Suspense>
          }
        />
      )}
      <Route path="*" element={<Placeholder name="not-found" />} />
    </Routes>
  );
}
