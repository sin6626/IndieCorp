import { ExternalLink } from 'lucide-react';
import { useI18n } from '../../../app/runtime.tsx';
import { profileUrl } from '../../../core/index.ts';
import { shortAddress } from '../../../ui/Receipt.tsx';

/** uAgent 地址（前 10 后 4）链到 Agentverse 资料页；人才市场还没拉到地址时显示「—」。上下内边距用负外边距抵掉：命中区 26px 高（WCAG 2.5.8），行高不变。 */
export function AgentLink({ address, name }: { address: string | undefined; name: string }) {
  const { t } = useI18n();
  if (!address) return <span className="font-mono text-meta text-ink-3">—</span>;
  return (
    <a
      href={profileUrl(address)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('ui.lineup.profileLabel', { name })}
      className="relative -my-1 inline-flex items-center gap-1 py-1 font-mono text-meta text-accent underline-offset-2 hover:underline"
    >
      {shortAddress(address)}
      <ExternalLink aria-hidden size={12} />
    </a>
  );
}
