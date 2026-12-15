import { BadgeCheck, CircleAlert, FlaskConical, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useI18n, useRuntime } from '../../app/runtime.tsx';
import { SITE_URL_MAX, SiteInspectFailure } from '../../core/index.ts';
import type { SiteInspectResult, SiteInspectStatusKey } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { cx } from '../../ui/cx.ts';
import { IconButton } from '../../ui/IconButton.tsx';

/** 开局时随点子带上的官网上下文。`check` 是这次抓取的体检结果；从阵容页回来改点子时只有草稿里的摘要和地址。 */
export type SiteContext = { brief: string; url?: string; check?: SiteInspectResult };

type SiteImportProps = {
  initialUrl: string;
  /** Blaze 沙盘链接带了 `?url=`：挂载后自动抓一次 */
  autoInspect: boolean;
  site: SiteContext | null;
  onResult: (result: SiteInspectResult) => void;
  onClear: () => void;
};

/**
 * 首页「从现有官网导入」：地址 + 抓取按钮，下面一行固定 40px 的状态位，依次放说明、抓取中、失败原因或体检结果，
 * 换内容不推动下面的点子表单（护栏 11）。抓取只填表单、不锁表单；失败不动玩家已经写的内容。
 */
export function SiteImport({ initialUrl, autoInspect, site, onResult, onClear }: SiteImportProps) {
  const { t } = useI18n();
  const { inspectUrl } = useRuntime();
  const inputId = useId();
  const statusId = useId();
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SiteInspectStatusKey | null>(null);
  // StrictMode 会先卸载再挂载一次，标记跟着复位：请求回来时页面还在才写状态。
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // 重新抓取先摘掉旧的官网上下文：状态位显示什么，开局就带什么。
  const inspect = async (raw: string) => {
    const target = raw.trim();
    if (!target) return;
    setBusy(true);
    setError(null);
    onClear();
    try {
      const result = await inspectUrl(target);
      if (mounted.current) onResult(result);
    } catch (failure) {
      if (mounted.current) setError(failure instanceof SiteInspectFailure ? failure.statusKey : 'inspect.offline');
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  // ref 在 StrictMode 的二次挂载之间保留：只发一次请求。
  const auto = useRef(autoInspect);
  useEffect(() => {
    if (!auto.current) return;
    auto.current = false;
    void inspect(initialUrl);
    // 只在挂载时看一次链接参数。
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy) void inspect(url);
  };

  return (
    // noValidate：裸域名（linear.app）由编排服务补成 https://，不让浏览器的网址校验气泡拦住。
    <form onSubmit={submit} noValidate className="flex flex-col gap-1">
      <label htmlFor={inputId} className="text-small font-medium text-ink-1">
        {t('ui.home.site.label')}
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          type="url"
          inputMode="url"
          autoComplete="url"
          spellCheck={false}
          placeholder="https://yourproduct.com"
          maxLength={SITE_URL_MAX}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          aria-invalid={error !== null}
          aria-describedby={statusId}
          className="h-10 min-w-0 flex-1 rounded-control border border-control-edge bg-paper-1 px-3 text-body text-ink-1 transition-surface placeholder:text-ink-3 aria-invalid:border-loss sm:h-9"
        />
        <Button type="submit" focusableWhenDisabled disabled={busy || url.trim() === ''}>
          {/* 两个文案叠在同一格，按钮取较宽的那个：换成「抓取中」时输入框不跟着伸缩。 */}
          <span className="grid justify-items-center">
            <span className={cx('col-start-1 row-start-1', busy && 'invisible')}>{t('ui.home.site.inspect')}</span>
            <span className={cx('col-start-1 row-start-1', !busy && 'invisible')}>{t('ui.home.site.inspecting')}</span>
          </span>
        </Button>
      </div>
      <div className="flex h-10 items-center gap-2">
        <div id={statusId} role="status" className="flex min-w-0 flex-1 flex-col">
          {busy ? (
            <p className="text-meta text-ink-2">{t('ui.home.site.loading')}</p>
          ) : error ? (
            <p className="flex items-start gap-1 text-meta text-loss">
              <CircleAlert aria-hidden size={16} className="shrink-0" />
              {t(`content.status.${error}`)}
            </p>
          ) : site ? (
            <SiteLine site={site} />
          ) : (
            <p className="text-meta text-ink-3">{t('ui.home.site.hint')}</p>
          )}
        </div>
        {site && !busy && <IconButton icon={X} label={t('ui.home.site.remove')} title={t('ui.home.site.remove')} onClick={onClear} />}
      </div>
    </form>
  );
}

/** 体检结果：第 1 行「已实时抓取 · 域名 · HTTP 200 · 312ms」（本地模拟推理写「本地模拟数据」），第 2 行说明员工会围绕页面辩论。 */
function SiteLine({ site }: { site: SiteContext }) {
  const { t } = useI18n();
  const { check } = site;
  const line = check
    ? t(check.simulated ? 'ui.home.site.simulated' : 'ui.home.site.live', { domain: check.domain, status: check.statusCode, ms: Math.round(check.ttfbMs) })
    : [t('ui.home.site.attached'), site.url].filter(Boolean).join(' · ');
  const Icon = check?.simulated ? FlaskConical : BadgeCheck;
  return (
    <>
      <p className={cx('flex min-w-0 items-center gap-1 text-small font-medium', check?.simulated ? 'text-ink-2' : 'text-verified')}>
        <Icon aria-hidden size={16} className="shrink-0" />
        <span title={line} className="truncate">
          {line}
        </span>
      </p>
      <p className="truncate text-meta text-ink-2">{t('ui.home.site.debate')}</p>
    </>
  );
}
