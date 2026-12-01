import Link from 'next/link';
import { CONTAINER } from '@/lib/container';
import { InstallAppButton } from './pwa';
import { SiteHeader } from './site-header';

export { CONTAINER };

/**
 * One layout kit for every page, so widths, spacing and headings match everywhere.
 * Width grows a little on large screens (2xl ≥ 1536px: 15.6" at 100–125% zoom).
 */

/** Header + content + footer. The footer stays at the bottom on short pages. */
export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <div className="flex flex-1 flex-col">{children}</div>
      <SiteFooter />
    </div>
  );
}

/** Standard page body: container width and vertical rhythm. */
export function Page({ children, narrow = false }: { children: React.ReactNode; narrow?: boolean }) {
  return <main className={`${CONTAINER} flex-1 py-10 sm:py-14 2xl:py-16 ${narrow ? 'max-w-3xl 2xl:max-w-3xl' : ''}`}>{children}</main>;
}

export function PageHeader({
  title,
  subtitle,
  back,
  icon,
  badge,
  actions,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  back?: { href: string; label: string };
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-10">
      {back && (
        <Link href={back.href} className="mb-5 inline-flex items-center gap-1 text-[15px] font-medium text-primary hover:underline">
          <span aria-hidden>‹</span> {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        {icon}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl xl:text-5xl">{title}</h1>
            {badge}
          </div>
          {subtitle && <p className="mt-2 max-w-3xl text-[17px] leading-relaxed text-ink-soft">{subtitle}</p>}
        </div>
        {actions && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">{actions}</div>}
      </div>
    </div>
  );
}

export function Section({ title, hint, actions, children, className = '' }: { title?: React.ReactNode; hint?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`mt-14 first:mt-0 ${className}`}>
      {(title || actions) && (
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            {title && <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{title}</h2>}
            {hint && <p className="mt-1 text-[15px] text-ink-soft">{hint}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

// Apple-style card: white, large radius, hairline ring and a soft shadow instead of a hard border.
export const CARD = 'rounded-3xl border border-black/[0.04] bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.03),0_12px_32px_-16px_rgb(0_0_0/0.12)]';

export function Card({ children, className = '', accent }: { children: React.ReactNode; className?: string; accent?: string }) {
  return <div className={`${CARD} p-6 sm:p-7 ${accent ? `accent-top ${accent}` : ''} ${className}`}>{children}</div>;
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="rounded-3xl border border-dashed border-ink/15 bg-surface/60 px-6 py-12 text-center text-[15px] text-ink-soft">{children}</p>;
}

/** Pill filters (status, area…). */
export function Chips<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
            value === o.value ? 'bg-ink text-white' : 'bg-ink/[0.05] text-ink-soft hover:bg-ink/[0.08] hover:text-ink'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Underlined tabs on wide screens, a 2-column segmented control on phones. */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: readonly { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    // Apple segmented control: a grey track with a white pill on the selected tab.
    <div role="tablist" className="grid grid-cols-2 gap-1 rounded-2xl bg-ink/[0.06] p-1 sm:inline-flex sm:flex-wrap sm:rounded-full">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={`rounded-xl px-3 py-2 text-sm font-medium transition duration-200 sm:rounded-full sm:px-5 ${
            value === t.id ? 'bg-surface text-ink shadow-[0_1px_3px_rgb(0_0_0/0.12)]' : 'text-ink-soft hover:text-ink'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-black/[0.06] bg-canvas">
      <div className={`${CONTAINER} py-8 text-xs text-ink-soft`}>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 border-b border-black/[0.06] pb-5 text-[13px]">
          <Link href="/" className="hover:text-ink">Home</Link>
          <Link href="/tour" className="hover:text-ink">Virtual tour</Link>
          <Link href="/dashboard" className="hover:text-ink">Dashboard</Link>
          <InstallAppButton className="font-medium text-primary hover:underline" />
        </nav>
        <div className="flex flex-col gap-1 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <span>Copyright © {new Date().getFullYear()} BML Munjal University. All rights reserved.</span>
          <span>Hostel Allocation Automated System</span>
        </div>
      </div>
    </footer>
  );
}
