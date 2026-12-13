import { Route, Routes } from 'react-router';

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
      <Route path="*" element={<Placeholder name="not-found" />} />
    </Routes>
  );
}
