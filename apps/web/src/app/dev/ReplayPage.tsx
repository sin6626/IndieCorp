import { useState } from 'react';
import { useNavigate } from 'react-router';
import { loadFromLog } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { useI18n, usePlays } from '../runtime.tsx';
import './dev.css';

/**
 * 只在开发环境注册的 /dev/replay：粘贴 `{ seed, rules, log }`（批量模拟脚本输出的种子和操作日志），
 * 用 core 的 loadFromLog 重建对局，再走「继续上局」同一条路进入 /play，用来复现指定结局页。会话为空：本地种子局，不可上榜。
 */
export default function ReplayPage() {
  const { t } = useI18n();
  const plays = usePlays();
  const navigate = useNavigate();
  const [json, setJson] = useState('');
  const [error, setError] = useState('');

  const replay = () => {
    try {
      const { seed, log, rules = 'v1' } = JSON.parse(json);
      const state = loadFromLog(seed, log, rules);
      const idea = {
        name: t('content.presets.relayPost.name'),
        oneLiner: t('content.presets.relayPost.oneLiner'),
        targetUsers: t('content.presets.relayPost.targetUsers'),
      };
      plays.resume({ state, idea, startedAt: new Date().toISOString(), sessionId: null, texts: [] });
      navigate('/play');
    } catch (cause) {
      setError(String(cause));
    }
  };

  return (
    <main className="mx-auto flex max-w-180 flex-col gap-4 px-4 py-8 sm:px-6">
      <h1 className="font-mono text-title font-medium text-ink-1">/dev/replay</h1>
      <label className="flex flex-col gap-2 text-small text-ink-2">
        {'{ "seed": 0, "rules": "v1", "log": [...] }'}
        <textarea
          value={json}
          onChange={(event) => setJson(event.target.value)}
          rows={8}
          className="rounded-control border border-control-edge bg-paper-1 px-3 py-2 font-mono text-meta text-ink-1"
        />
      </label>
      {error && <p className="text-small text-loss">{error}</p>}
      <Button variant="primary" onClick={replay} className="self-start">
        loadFromLog
      </Button>
    </main>
  );
}
