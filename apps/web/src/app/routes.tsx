import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';

// 只在开发环境注册。生产构建里 import.meta.env.DEV 是字面量 false，
// 这个动态导入和下面的 <Route> 都会被摇掉，dist 里没有 /dev/ui。
const DevUiPage = import.meta.env.DEV ? lazy(() => import('./dev/DevUiPage.tsx')) : null;

function Placeholder({ name }: { name: string }) {
  return <main data-route={name}>{name}</main>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Placeholder name="home" />} />
      <Route path="/play" element={<Placeholder name="play" />} />
      <Route path="/leaderboard" element={<Placeholder name="leaderboard" />} />
      <Route path="/list-agent" element={<Placeholder name="list-agent" />} />
      <Route path="/r/:id" element={<Placeholder name="share" />} />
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
      <Route path="*" element={<Placeholder name="not-found" />} />
    </Routes>
  );
}
