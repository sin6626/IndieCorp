import { ArrowUpRight, ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { shortAddress, useI18n } from '../../../app/runtime.tsx';
import { profileUrl } from '../../../core/index.ts';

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

/** 去 ASI:One 直接和 Blaze 聊天（`useRuntime().blazeAsi1Url`，没配 handle 时调用方不渲染）。行高 20px、上下各 4px 命中区：命中 28px 高，行高不变。 */
export function AsiOneLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="relative -my-1 inline-flex items-center gap-1 self-start py-1 leading-5 whitespace-nowrap text-accent underline-offset-4 hover:underline">
      {children}
      <ArrowUpRight aria-hidden size={12} />
    </a>
  );
}
