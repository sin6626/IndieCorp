import { Toast as BaseToast } from '@base-ui/react/toast';
import { BadgeCheck, CircleX, Info, TrendingUp, TriangleAlert, X } from 'lucide-react';
import { cx } from './cx.ts';
import { IconButton } from './IconButton.tsx';

const tones = {
  info: { icon: Info, color: 'text-ink-2' },
  profit: { icon: TrendingUp, color: 'text-profit' },
  warn: { icon: TriangleAlert, color: 'text-warn-mark' },
  loss: { icon: CircleX, color: 'text-loss' },
  verified: { icon: BadgeCheck, color: 'text-verified' },
};
type Tone = keyof typeof tones;

const manager = BaseToast.createToastManager();

export function toast({ title, description, tone = 'info', timeout }: {
  title: string;
  description?: string;
  tone?: Tone;
  timeout?: number;
}) {
  return manager.add({ title, description, type: tone, timeout, priority: tone === 'loss' ? 'high' : 'low' });
}

// 桌面左下，窄屏在吸顶顶栏 + 指标条（约 137px）下方；两处都不盖确认拍板条和开局按钮（UI 3.8）。
// 新提示总是排在远离锚定边的一端，已在屏上的提示不被推动。
export function Toaster({ closeLabel }: { closeLabel: string }) {
  return (
    <BaseToast.Provider toastManager={manager}>
      <BaseToast.Portal>
        <BaseToast.Viewport className="fixed top-36 right-4 left-4 z-10 flex flex-col-reverse gap-2 sm:top-auto sm:right-auto sm:bottom-6 sm:left-6 sm:w-90 sm:flex-col">
          <ToastList closeLabel={closeLabel} />
        </BaseToast.Viewport>
      </BaseToast.Portal>
    </BaseToast.Provider>
  );
}

function ToastList({ closeLabel }: { closeLabel: string }) {
  const { toasts } = BaseToast.useToastManager();
  return toasts.map((item) => {
    const tone = tones[item.type as Tone];
    return (
      <BaseToast.Root
        key={item.id}
        toast={item}
        swipeDirection={['left', 'up']}
        className="[transform:translate(var(--toast-swipe-movement-x),var(--toast-swipe-movement-y))] rounded-card border border-rule bg-paper-1 shadow-float transition-[opacity,translate] duration-160 ease-ledger select-none data-limited:hidden data-swiping:duration-0 data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:data-starting-style:translate-y-2"
      >
        <BaseToast.Content className="grid grid-cols-[auto_1fr_auto] items-start gap-x-3 gap-y-1 py-3 pr-2 pl-4">
          <tone.icon aria-hidden className={cx('mt-1', tone.color)} size={16} />
          <div className="flex min-w-0 flex-col gap-1">
            <BaseToast.Title className="text-body font-medium text-ink-1" />
            <BaseToast.Description className="text-small text-ink-2" />
          </div>
          <BaseToast.Close render={<IconButton icon={X} label={closeLabel} className="-my-1" />} />
        </BaseToast.Content>
      </BaseToast.Root>
    );
  });
}
