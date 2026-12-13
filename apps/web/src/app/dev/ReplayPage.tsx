import { useState } from 'react';
import { useNavigate } from 'react-router';
import { CURRENT_RULES, GameSession, loadFromLog } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { useI18n, usePlays, useRuntime } from '../runtime.tsx';
import './dev.css';

/**
 * 只在开发环境注册的 /dev/replay：粘贴 `{ seed, rules, log }`（批量模拟脚本输出的种子和操作日志，或 N19 的
 * `packages/engine/test/fixtures/endings/*.json`），用 core 的 loadFromLog 重建对局，再走「继续上局」同一条路进入 /play。
 * 先向本机编排服务签发一个会话，结局后的复盘官请求才能真发出去；签发失败时是本地种子局（不可上榜，AI 请求直接未送达）。
 */
export default function ReplayPage() {
  const { t } = useI18n();
  const plays = usePlays();
  const navigate = useNavigate();
  const [json, setJson] = useState('');
  const [error, setError] = useState('');
  const { api, openEvents, storage } = useRuntime();

  const replay = async () => {
    try {
      const { seed, log, rules = CURRENT_RULES } = JSON.parse(json);
      const state = loadFromLog(seed, log, rules);
      const issuer = new GameSession({ api, openEvents, storage });
      const { sessionId } = await issuer.start();
      issuer.dispose();
      const idea = {
        name: t('content.presets.relayPost.name'),
        oneLiner: t('content.presets.relayPost.oneLiner'),
        targetUsers: t('content.presets.relayPost.targetUsers'),
      };
      plays.resume({ state, idea, startedAt: new Date().toISOString(), sessionId, texts: [] });
      navigate('/play');
    } catch (cause) {
      setError(String(cause));
    }
  };

  return (
    <main className="mx-auto flex max-w-180 flex-col gap-4 px-4 py-8 sm:px-6">
      <h1 className="font-mono text-title font-medium text-ink-1">/dev/replay</h1>
      <label className="flex flex-col gap-2 text-small text-ink-2">
        {'{ "seed": 0, "rules": "v2", "log": [...] }'}
        <textarea
          value={json}
          onChange={(event) => setJson(event.target.value)}
          rows={8}
          className="rounded-control border border-control-edge bg-paper-1 px-3 py-2 font-mono text-meta text-ink-1"
        />
      </label>
      {error && <p className="text-small text-loss">{error}</p>}
      <Button variant="primary" onClick={() => void replay()} className="self-start">
        loadFromLog
      </Button>
    </main>
  );
}
