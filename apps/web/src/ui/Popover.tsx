import { Popover as BasePopover } from '@base-ui/react/popover';
import type { ReactElement, ReactNode } from 'react';
import { cx } from './cx.ts';

export type PopoverProps = Pick<BasePopover.Root.Props, 'open' | 'onOpenChange'> & {
  trigger: ReactElement;
  title?: ReactNode;
  children: ReactNode;
  positioner?: Pick<BasePopover.Positioner.Props, 'align' | 'collisionPadding' | 'collisionAvoidance'>;
  className?: string;
};

export function Popover({ trigger, title, children, positioner, className, ...root }: PopoverProps) {
  return (
    <BasePopover.Root {...root}>
      <BasePopover.Trigger render={trigger} />
      <BasePopover.Portal>
        <BasePopover.Positioner align="start" sideOffset={8} collisionPadding={16} {...positioner}>
          <BasePopover.Popup
            className={cx(
              'flex max-h-(--available-height) w-[min(360px,calc(100vw-32px))] origin-(--transform-origin) flex-col gap-2 overflow-y-auto rounded-card border border-rule bg-paper-1 p-4 text-body text-ink-1 shadow-float outline-none transition-[opacity,scale] duration-160 ease-ledger data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:data-starting-style:scale-98 motion-safe:data-ending-style:scale-98',
              className,
            )}
          >
            {title && <BasePopover.Title className="text-emph font-medium">{title}</BasePopover.Title>}
            {children}
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}
