import clsx from 'clsx';
import type { ReactNode } from 'react';

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between px-3 pb-1.5 pt-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-fg-dim">{children}</h3>
      {right}
    </div>
  );
}

export function Btn({
  children,
  onClick,
  variant = 'ghost',
  size = 'md',
  disabled,
  title,
  active,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'accent' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  disabled?: boolean;
  title?: string;
  active?: boolean;
  className?: string;
}) {
  const base =
    'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 select-none';
  const sizes = { sm: 'px-2 py-1 text-[11px]', md: 'px-3 py-1.5 text-xs' };
  const variants = {
    primary: 'bg-brand text-ink-950 hover:bg-brand/90 shadow-sm shadow-brand/20',
    accent: 'bg-accent text-ink-950 hover:bg-accent/90',
    danger: 'bg-bad/90 text-ink-950 hover:bg-bad',
    ghost: clsx(
      'border border-line text-fg-soft hover:text-fg hover:bg-ink-750',
      active && 'bg-ink-750 text-fg border-ink-600',
    ),
  };
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={clsx(base, sizes[size], variants[variant], className)}
    >
      {children}
    </button>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 hover:bg-ink-850/60">
      <span className="flex flex-col">
        <span className="text-xs text-fg-soft">{label}</span>
        {hint && <span className="text-[10px] text-fg-dim">{hint}</span>}
      </span>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={clsx(
          'relative h-4 w-7 shrink-0 rounded-full transition-colors',
          checked ? 'bg-brand' : 'bg-ink-600',
        )}
      >
        <span
          className={clsx(
            'absolute top-0.5 h-3 w-3 rounded-full bg-white transition-transform',
            checked ? 'translate-x-3.5' : 'translate-x-0.5',
          )}
        />
      </button>
    </label>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  fmt,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  fmt?: (v: number) => string;
}) {
  return (
    <div className="px-3 py-1.5">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs text-fg-soft">{label}</span>
        <span className="tabular text-[11px] text-fg">{fmt ? fmt(value) : value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1 w-full cursor-pointer appearance-none rounded-full bg-ink-600 accent-brand"
      />
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="mx-3 grid grid-flow-col rounded-md border border-line bg-ink-900 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={clsx(
            'rounded px-2 py-1 text-[11px] font-medium transition-colors',
            value === o.value ? 'bg-ink-700 text-fg' : 'text-fg-dim hover:text-fg-soft',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label?: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <label className="block px-3 py-1.5">
      {label && <span className="mb-1 block text-xs text-fg-soft">{label}</span>}
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as T)}
        className="w-full rounded-md border border-line bg-ink-900 px-2 py-1.5 text-xs text-fg outline-none focus:border-brand disabled:opacity-40"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="bg-ink-900">
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: 'default' | 'ok' | 'warn' | 'bad' | 'brand' | 'accent';
}) {
  const tones = {
    default: 'text-fg',
    ok: 'text-ok',
    warn: 'text-warn',
    bad: 'text-bad',
    brand: 'text-brand',
    accent: 'text-accent',
  };
  return (
    <div className="rounded-md border border-line bg-ink-850 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wide text-fg-dim">{label}</div>
      <div className={clsx('tabular mt-0.5 text-lg font-semibold leading-none', tones[tone])}>{value}</div>
      {sub && <div className="mt-1 text-[10px] text-fg-dim">{sub}</div>}
    </div>
  );
}

export function Bar({ pct, tone }: { pct: number; tone?: 'ok' | 'warn' | 'bad' | 'brand' }) {
  const c =
    tone === 'ok' ? 'bg-ok' : tone === 'warn' ? 'bg-warn' : tone === 'bad' ? 'bg-bad' : 'bg-brand';
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink-700">
      <div className={clsx('h-full rounded-full transition-all', c)} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}

export function Badge({
  children,
  tone = 'default',
}: {
  children: ReactNode;
  tone?: 'default' | 'ok' | 'warn' | 'bad' | 'brand' | 'accent';
}) {
  const tones = {
    default: 'bg-ink-750 text-fg-soft border-line',
    ok: 'bg-ok/15 text-ok border-ok/30',
    warn: 'bg-warn/15 text-warn border-warn/30',
    bad: 'bg-bad/15 text-bad border-bad/30',
    brand: 'bg-brand/15 text-brand border-brand/30',
    accent: 'bg-accent/15 text-accent border-accent/30',
  };
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium', tones[tone])}>
      {children}
    </span>
  );
}

export function EmptyHint({ children }: { children: ReactNode }) {
  return <div className="px-3 py-6 text-center text-[11px] text-fg-dim">{children}</div>;
}
