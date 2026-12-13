import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import type { ReactNode } from 'react';

export type OptionRadioGroupProps<V extends string> = {
  label: string;
  value: V | null;
  onValueChange: (value: V) => void;
  disabled?: boolean;
  children: ReactNode;
};

// 决策选项组：发丝线分隔的行，不是卡片套卡片（TS 6 护栏 7）。方向键在选项间移动。
export function OptionRadioGroup<V extends string>({ label, value, onValueChange, disabled, children }: OptionRadioGroupProps<V>) {
  return (
    <RadioGroup<V | null>
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
      disabled={disabled}
      className="flex flex-col divide-y divide-rule"
    >
      {children}
    </RadioGroup>
  );
}

export type OptionRadioProps = {
  value: string;
  title: ReactNode;
  aside?: ReactNode;
  disabled?: boolean;
  children?: ReactNode;
};

export function OptionRadio({ value, title, aside, disabled, children }: OptionRadioProps) {
  return (
    <label className="group relative grid cursor-pointer grid-cols-[16px_1fr_auto] gap-x-3 gap-y-1 px-4 py-3 transition-surface hover:bg-paper-2 has-data-checked:bg-accent-soft has-data-disabled:cursor-not-allowed has-data-disabled:hover:bg-transparent">
      <Radio.Root
        value={value}
        disabled={disabled}
        className="mt-1 grid size-4 place-items-center rounded-full border border-control-edge bg-paper-1 data-checked:border-accent data-disabled:border-rule-strong data-disabled:bg-paper-3"
      >
        <Radio.Indicator className="size-2 rounded-full bg-accent data-unchecked:hidden" />
      </Radio.Root>
      <span className="text-emph font-medium text-ink-1 group-has-[[data-disabled]]:text-ink-2">{title}</span>
      <span className="text-small text-ink-2 text-right">{aside}</span>
      {children && <div className="col-span-2 col-start-2 flex flex-col gap-1 text-body text-ink-2">{children}</div>}
    </label>
  );
}
