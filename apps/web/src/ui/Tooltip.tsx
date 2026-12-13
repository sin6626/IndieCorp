import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import type { ReactElement, ReactNode } from 'react';

export const TooltipProvider = BaseTooltip.Provider;

export type TooltipProps = {
  content: ReactNode;
  children: ReactElement;
};

// 触屏没有悬停，Tooltip 只放补充说明；必须看到的信息不能只放这里。
export function Tooltip({ content, children }: TooltipProps) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner sideOffset={8} collisionPadding={8}>
          <BaseTooltip.Popup className="max-w-60 origin-(--transform-origin) rounded-tag bg-ink-1 px-2 py-1 text-meta text-on-ink transition-[opacity,scale] duration-160 ease-ledger data-instant:transition-none data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:data-starting-style:scale-98 motion-safe:data-ending-style:scale-98">
            {content}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}
