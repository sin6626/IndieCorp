import type { Rules } from '@indiecorp/engine';
import { CircleHelp } from 'lucide-react';
import { useI18n } from '../../app/runtime.tsx';
import { Popover } from '../../ui/Popover.tsx';

const ITEMS = ['gain', 'growth', 'cash', 'ending'] as const;

/**
 * 「今日」标题行（有决策卡时，就在卡片正上方）和账本标题行共用的「公式」说明。文案里的数逐条对应 packages/engine：
 * speakers.ts 的倡议系数，settle.ts 的获客、流失、日收支和盈利判定，endings.ts 的 D30 定级，数值取自 tables.ts。
 * 两行都是固定 40px 高、右侧空着的标题行；按钮只有 24px 高，用 ::before 上下各延伸 8px 做出 40px 触控区。
 * 不放进决策卡自己的标题行：那里让出按钮宽度后，不少语言的事件标题会多折一行，把选项和立场区往下推。
 * 弹层从按钮右缘向左下展开；顶部留 80px，翻到上方时也不进嵌框右上角的悬浮工具条（约 72px 高）。
 * 宽屏放宽到 440px、少折行：1440×900 下「今日」行上下各只剩约 400px，360px 宽时中文要 407px，会出现内部滚动。
 */
export function Formulas({ rules }: { rules: Rules }) {
  const { t } = useI18n();
  return (
    <Popover
      title={t('ui.formulas.title')}
      className="sm:w-110"
      positioner={{
        align: 'end',
        collisionPadding: { top: 80, right: 16, bottom: 16, left: 16 },
        collisionAvoidance: { side: 'flip', align: 'shift', fallbackAxisSide: 'none' },
      }}
      trigger={
        <button
          type="button"
          className="relative inline-flex h-6 shrink-0 items-center gap-1 rounded-tag px-2 text-small text-ink-2 transition-surface before:absolute before:inset-x-0 before:-inset-y-2 before:content-[''] hover:bg-paper-2 hover:text-ink-1"
        >
          <CircleHelp aria-hidden size={16} />
          {t('ui.formulas.button')}
        </button>
      }
    >
      {/* 每条是「词条 + 公式」接排的一行，下面一行小字补充。 */}
      <dl className="flex flex-col divide-y divide-rule">
        {ITEMS.map((item) => {
          const v1 = item === 'ending' && rules === 'v1';
          return (
            <div key={item} className="py-2 text-small text-ink-1 first:pt-0 last:pb-0">
              <dt className="mr-2 inline font-medium">{t(`ui.formulas.${item}.term`)}</dt>
              <dd className="inline">{t(v1 ? 'ui.formulas.ending.formulaV1' : `ui.formulas.${item}.formula`)}</dd>
              <dd className="mt-0.5 text-meta text-ink-2">{t(v1 ? 'ui.formulas.ending.noteV1' : `ui.formulas.${item}.note`)}</dd>
            </div>
          );
        })}
      </dl>
    </Popover>
  );
}
