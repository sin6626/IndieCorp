import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { IconButton } from './IconButton.tsx';

export type DialogProps = Pick<BaseDialog.Root.Props, 'open' | 'onOpenChange'> & {
  trigger?: ReactElement;
  title: ReactNode;
  description?: ReactNode;
  closeLabel: string;
  footer?: ReactNode;
  children?: ReactNode;
};

export const DialogClose = BaseDialog.Close;

export function Dialog({ trigger, title, description, closeLabel, footer, children, ...root }: DialogProps) {
  return (
    <BaseDialog.Root {...root}>
      {trigger && <BaseDialog.Trigger render={trigger} />}
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 bg-scrim transition-opacity duration-240 data-starting-style:opacity-0 data-ending-style:opacity-0 supports-[-webkit-touch-callout:none]:absolute" />
        <BaseDialog.Popup className="fixed top-1/2 left-1/2 flex max-h-[85dvh] w-[calc(100vw-32px)] max-w-120 -translate-1/2 flex-col gap-4 overflow-y-auto overscroll-contain rounded-panel bg-paper-1 p-6 shadow-float outline-none transition-[opacity,scale] duration-240 ease-ledger data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:data-starting-style:scale-98 motion-safe:data-ending-style:scale-98">
          <div className="grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-1">
            <BaseDialog.Title className="text-title font-semibold text-ink-1">{title}</BaseDialog.Title>
            <BaseDialog.Close render={<IconButton icon={X} label={closeLabel} className="-mt-1 -mr-2" />} />
            {description && (
              <BaseDialog.Description className="col-span-2 text-body text-ink-2">{description}</BaseDialog.Description>
            )}
          </div>
          {children}
          {footer && <div className="flex flex-wrap justify-end gap-2 pt-2">{footer}</div>}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
