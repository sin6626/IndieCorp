import { Field as BaseField } from '@base-ui/react/field';
import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type FieldProps = {
  label: ReactNode;
  value: string;
  onValueChange: (value: string) => void;
  description?: ReactNode;
  error?: ReactNode;
  maxLength?: number;
  multiline?: boolean;
  disabled?: boolean;
};

// 说明和错误共用标签下方同一行位置：出错时替换说明，不新增一行把下面的控件推走（护栏 11）。
// 计数不算首尾空白，与各表单提交前 trim 后的校验一致：只敲空格时显示 0，不会显示「10/200」却提交不了。
export function Field({ label, value, onValueChange, description, error, maxLength, multiline, disabled }: FieldProps) {
  return (
    <BaseField.Root invalid={Boolean(error)} disabled={disabled} className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-4">
        <BaseField.Label className="text-small font-medium text-ink-1">{label}</BaseField.Label>
        {maxLength !== undefined && (
          <span aria-hidden className="min-w-[5ch] text-right text-meta text-ink-3">
            {value.trim().length}/{maxLength}
          </span>
        )}
      </div>
      <BaseField.Control
        value={value}
        onValueChange={onValueChange}
        maxLength={maxLength}
        render={multiline ? <textarea rows={5} /> : undefined}
        className={cx(
          'w-full rounded-control border border-control-edge bg-paper-1 px-3 text-body text-ink-1 transition-surface placeholder:text-ink-3 data-disabled:cursor-not-allowed data-disabled:border-rule-strong data-disabled:bg-paper-2 data-disabled:text-ink-3 data-invalid:border-loss',
          multiline ? 'resize-none py-2' : 'h-10 sm:h-9',
        )}
      />
      {error ? (
        <BaseField.Error match className="flex items-start gap-1 text-meta text-loss">
          <CircleAlert aria-hidden className="shrink-0" size={16} />
          {error}
        </BaseField.Error>
      ) : (
        description && <BaseField.Description className="text-meta text-ink-3">{description}</BaseField.Description>
      )}
    </BaseField.Root>
  );
}
