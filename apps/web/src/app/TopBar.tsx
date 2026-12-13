import { Menu } from '@base-ui/react/menu';
import { Check, Languages, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { LANGS } from '../core/index.ts';
import type { Lang, StatusKey } from '../core/index.ts';
import { Popover } from '../ui/Popover.tsx';
import { useI18n } from './runtime.tsx';

/**
 * 顶栏：左侧放品牌或页面信息，右端依次是系统状态位和语言切换，两者都是固定宽度（UI 3.6「固定锚定」）。
 * 不传 `status` 的页面没有对局会话，不留状态位。
 */
export function TopBar({ children, status }: { children?: ReactNode; status?: StatusKey | null }) {
  const { t } = useI18n();
  return (
    <header className="sticky top-0 z-10 border-b border-rule bg-paper-0">
      <div className="mx-auto flex h-12 max-w-360 items-center gap-3 px-4 sm:h-14 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {children ?? <span className="text-emph font-semibold text-ink-1">{t('ui.brand')}</span>}
        </div>
        {status !== undefined && <StatusSlot statusKey={status} />}
        <LanguageMenu />
      </div>
    </header>
  );
}

// 桌面 200px 文字位，移动 40px 图标位；没有状态时留空，出现时不推动任何控件。点开看全文。
function StatusSlot({ statusKey }: { statusKey: StatusKey | null }) {
  const { t } = useI18n();
  const text = statusKey && t(`content.status.${statusKey}`);
  return (
    <div aria-live="polite" className="flex w-10 shrink-0 justify-end sm:w-50">
      {text && (
        <Popover
          trigger={
            <button
              type="button"
              aria-label={`${t('ui.status.label')}: ${text}`}
              className="flex h-10 max-w-full min-w-0 items-center gap-2 rounded-control px-2 text-small text-ink-1 transition-surface hover:bg-paper-2 sm:h-8"
            >
              <TriangleAlert aria-hidden className="shrink-0 text-warn-mark" />
              <span className="hidden truncate sm:inline">{text}</span>
            </button>
          }
        >
          <p>{text}</p>
        </Popover>
      )}
    </div>
  );
}

// 语言切换固定 64px：图标 + 两字母代码（Mono），菜单里写各语言自称；切换只改 <html lang>，不刷新页面。
function LanguageMenu() {
  const { lang, t, setLang } = useI18n();
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`${t('ui.languages.label')}: ${t(`ui.languages.${lang}`)}`}
        className="flex h-10 w-16 shrink-0 items-center justify-center gap-1 rounded-control text-ink-1 transition-surface hover:bg-paper-2 data-popup-open:bg-paper-2 sm:h-8"
      >
        <Languages aria-hidden />
        <span className="font-mono text-meta font-medium">{lang.toUpperCase()}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={8} collisionPadding={16}>
          <Menu.Popup className="min-w-40 origin-(--transform-origin) rounded-card border border-rule bg-paper-1 p-1 shadow-float outline-none transition-[opacity,scale] duration-160 ease-ledger data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:data-starting-style:scale-98 motion-safe:data-ending-style:scale-98">
            <Menu.RadioGroup value={lang} onValueChange={(next: Lang) => setLang(next)}>
              {LANGS.map((code) => (
                <Menu.RadioItem
                  key={code}
                  value={code}
                  lang={code}
                  className="grid h-10 cursor-pointer grid-cols-[1fr_16px] items-center gap-3 rounded-tag px-3 text-body text-ink-1 select-none data-highlighted:bg-paper-2 sm:h-8"
                >
                  {t(`ui.languages.${code}`)}
                  <Menu.RadioItemIndicator className="text-accent">
                    <Check aria-hidden />
                  </Menu.RadioItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
