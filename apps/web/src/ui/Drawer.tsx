import { Drawer as BaseDrawer } from '@base-ui/react/drawer';
import { X } from 'lucide-react';
import { useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { cx } from './cx.ts';
import { IconButton } from './IconButton.tsx';

const WIDE = '(min-width: 40rem)';

function subscribe(onChange: () => void) {
  const query = matchMedia(WIDE);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

// 窄屏从底部升起（最高 85dvh，下滑关闭）；≥ 640px 从右侧滑入（右滑关闭）。
const sides = {
  bottom: {
    viewport: 'items-end',
    popup:
      'max-h-[85dvh] w-full rounded-t-panel px-4 pt-3 pb-[calc(16px+env(safe-area-inset-bottom))] [transform:translateY(var(--drawer-swipe-movement-y))] motion-safe:data-starting-style:[transform:translateY(100%)] motion-safe:data-ending-style:[transform:translateY(100%)]',
  },
  right: {
    viewport: 'justify-end',
    popup:
      'h-full w-100 max-w-[calc(100vw-48px)] rounded-l-panel p-6 [transform:translateX(var(--drawer-swipe-movement-x))] motion-safe:data-starting-style:[transform:translateX(100%)] motion-safe:data-ending-style:[transform:translateX(100%)]',
  },
};

export type DrawerProps = Pick<BaseDrawer.Root.Props, 'open' | 'onOpenChange'> & {
  trigger?: ReactElement;
  title: ReactNode;
  description?: ReactNode;
  closeLabel: string;
  children?: ReactNode;
};

export function Drawer({ trigger, title, description, closeLabel, children, ...root }: DrawerProps) {
  const wide = useSyncExternalStore(subscribe, () => matchMedia(WIDE).matches);
  const side = sides[wide ? 'right' : 'bottom'];
  return (
    <BaseDrawer.Root {...root} swipeDirection={wide ? 'right' : 'down'}>
      {trigger && <BaseDrawer.Trigger render={trigger} />}
      <BaseDrawer.Portal>
        <BaseDrawer.Backdrop className="fixed inset-0 bg-scrim opacity-[calc(1-var(--drawer-swipe-progress,0))] transition-opacity duration-240 data-swiping:duration-0 data-starting-style:opacity-0 data-ending-style:opacity-0 supports-[-webkit-touch-callout:none]:absolute" />
        <BaseDrawer.Viewport className={cx('fixed inset-0 flex', side.viewport)}>
          <BaseDrawer.Popup
            className={cx(
              'flex flex-col overflow-y-auto overscroll-contain bg-paper-1 shadow-float outline-none transition-[transform,opacity] duration-240 ease-ledger data-swiping:duration-0 data-swiping:select-none data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-[calc(var(--drawer-swipe-strength,1)*240ms)]',
              side.popup,
            )}
          >
            {!wide && <div aria-hidden className="mx-auto mb-3 h-1 w-10 shrink-0 rounded-full bg-paper-3" />}
            <BaseDrawer.Content className="flex flex-col gap-4">
              <div className="grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-1">
                <BaseDrawer.Title className="text-title font-semibold text-ink-1">{title}</BaseDrawer.Title>
                <BaseDrawer.Close render={<IconButton icon={X} label={closeLabel} className="-mt-1 -mr-2" />} />
                {description && (
                  <BaseDrawer.Description className="col-span-2 text-body text-ink-2">{description}</BaseDrawer.Description>
                )}
              </div>
              {children}
            </BaseDrawer.Content>
          </BaseDrawer.Popup>
        </BaseDrawer.Viewport>
      </BaseDrawer.Portal>
    </BaseDrawer.Root>
  );
}
