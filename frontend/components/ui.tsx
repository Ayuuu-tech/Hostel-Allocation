import type { UserStatus } from '@haas/shared';
import Link from 'next/link';
import { PasswordInput } from './password-input';

// Apple-style pills: filled blue for the main action, soft grey for the rest.
const BUTTON = {
  primary: 'bg-primary text-white shadow-[0_1px_2px_rgb(0_0_0/0.08)] hover:bg-primary-hover disabled:opacity-50',
  secondary: 'bg-ink/[0.06] text-ink hover:bg-ink/[0.1] disabled:opacity-50',
  danger: 'bg-danger/[0.08] text-danger hover:bg-danger/[0.14] disabled:opacity-50',
};
const BUTTON_BASE =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition duration-200 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:active:scale-100';
const SIZE = { md: 'px-5 py-2.5 text-[15px]', sm: 'px-3.5 py-1.5 text-xs' };

type ButtonStyle = { variant?: keyof typeof BUTTON; size?: keyof typeof SIZE };

export function Button({ variant = 'primary', size = 'md', className = '', ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & ButtonStyle) {
  return <button className={`${BUTTON_BASE} ${SIZE[size]} ${BUTTON[variant]} ${className}`} {...props} />;
}

export function ButtonLink({ variant = 'primary', size = 'md', className = '', ...props }: React.ComponentProps<typeof Link> & ButtonStyle) {
  return <Link className={`${BUTTON_BASE} ${SIZE[size]} ${BUTTON[variant]} ${className}`} {...props} />;
}

const FIELD_INPUT =
  'w-full rounded-xl border border-line bg-surface px-4 py-3 text-[15px] outline-none transition placeholder:text-ink-soft/60 hover:border-ink/20 focus:border-primary focus:ring-4 focus:ring-primary/15';

export function Field({ label, hint, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-ink">{label}</span>
      {/* Password boxes get an eye button to show or hide what was typed */}
      {props.type === 'password' ? <PasswordInput className={FIELD_INPUT} {...props} /> : <input className={FIELD_INPUT} {...props} />}
      {hint && <span className="mt-1.5 block text-xs text-ink-soft">{hint}</span>}
    </label>
  );
}

export function Alert({ tone = 'danger', children }: { tone?: 'danger' | 'info' | 'warning'; children: React.ReactNode }) {
  const tones = {
    danger: 'border-danger/15 bg-danger/[0.06] text-danger',
    info: 'border-bmu-blue/15 bg-bmu-blue/[0.06] text-bmu-blue',
    warning: 'border-bmu-amber/30 bg-bmu-amber/10 text-bmu-bark',
  };
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={`rounded-2xl border px-4 py-3 text-sm leading-relaxed ${tones[tone]}`}>
      {children}
    </div>
  );
}

const STATUS_STYLE: Record<UserStatus, string> = {
  active: 'bg-bmu-mint/15 text-success',
  pending_verification: 'bg-bmu-amber/20 text-bmu-bark',
  suspended: 'bg-bmu-flame/10 text-danger',
  deactivated: 'bg-ink/10 text-ink-soft',
};

export const STATUS_LABEL: Record<UserStatus, string> = {
  active: 'Active',
  pending_verification: 'Pending',
  suspended: 'Suspended',
  deactivated: 'Deactivated',
};

export function StatusBadge({ status }: { status: UserStatus }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Spinner() {
  return (
    <div className="flex justify-center py-24" aria-label="Loading">
      <span className="size-7 animate-spin rounded-full border-[2.5px] border-ink/10 border-t-ink/60" />
    </div>
  );
}

export function Select({
  label,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-ink">{label}</span>
      <select
        className="w-full rounded-xl border border-line bg-surface px-4 py-3 text-[15px] outline-none transition placeholder:text-ink-soft/60 hover:border-ink/20 focus:border-primary focus:ring-4 focus:ring-primary/15"
        {...props}
      >
        {children}
      </select>
    </label>
  );
}

export function Textarea({ label, hint, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-ink">{label}</span>
      <textarea
        className="w-full rounded-xl border border-line bg-surface px-4 py-3 text-[15px] outline-none transition placeholder:text-ink-soft/60 hover:border-ink/20 focus:border-primary focus:ring-4 focus:ring-primary/15"
        rows={3}
        {...props}
      />
      {hint && <span className="mt-1.5 block text-xs text-ink-soft">{hint}</span>}
    </label>
  );
}
