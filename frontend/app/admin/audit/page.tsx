'use client';

import type { AuditLogView, Paged } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { AppShell, Chips, EmptyState, Page, PageHeader } from '@/components/layout';
import { Alert, Button, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

const AREAS = [
  { value: '', label: 'Everything' },
  { value: 'allocation.', label: 'Allocations' },
  { value: 'swap.', label: 'Swaps' },
  { value: 'room.', label: 'Rooms' },
  { value: 'window.', label: 'Allocation windows' },
  { value: 'eligibility_rule.', label: 'Eligibility rules' },
  { value: 'user.', label: 'Accounts' },
  { value: 'registration.', label: 'Registration' },
  { value: 'complaint.', label: 'Complaints' },
  { value: 'preference.', label: 'Preferences' },
  { value: 'tour.', label: '360° tours' },
];

/** What happened, as the end of a sentence that starts with who did it. */
const ACTION_TEXT: Record<string, string> = {
  'allocation.create': 'booked a room',
  'allocation.override': 'moved a student to another room',
  'allocation.vacate': 'vacated a bed',
  'allocation_run.complete': 'ran a preference allocation',
  'complaint.create': 'raised a complaint',
  'complaint.comment': 'replied on a complaint',
  'complaint.status_change': 'updated a complaint',
  'eligibility_rule.create': 'added an eligibility rule',
  'eligibility_rule.delete': 'removed an eligibility rule',
  'preference.submit': 'submitted hostel preferences',
  'preference.withdraw': 'withdrew hostel preferences',
  'registration.academic': 'saved academic details',
  'registration.consent': 'accepted the anti-ragging undertaking',
  'room.create': 'added a room',
  'room.delete': 'deleted a room',
  'room.update': 'updated a room',
  'swap.create': 'requested a room change',
  'swap.approve': 'approved a room change',
  'swap.reject': 'rejected a room change',
  'swap.cancel': 'cancelled a room-change request',
  'tour.link': 'linked a 360° tour',
  'tour.remove': 'removed a 360° tour',
  'tour.upload': 'uploaded a 360° photo',
  'user.register': 'created an account',
  'user.register_restart': 'restarted sign-up',
  'user.email_verified': 'verified their email',
  'user.lock': 'locked an account after too many wrong passwords',
  'user.unlock': 'unlocked an account',
  'user.password_reset': 'reset their password',
  'user.status_change': 'changed an account status',
  'window.create': 'scheduled room selection',
  'window.open': 'opened room selection',
  'window.close': 'closed room selection',
  'window.auto_open': 'opened room selection on schedule',
  'window.auto_close': 'closed room selection on schedule',
};
const actionText = (a: string) => ACTION_TEXT[a] ?? a.replace(/[._]/g, ' ');

// One colour and icon per area, from the logo palette (same colours as the rest of the app).
const AREA_STYLE: { prefix: string; tone: string; icon: string }[] = [
  { prefix: 'user.lock', tone: 'bg-danger/10 text-danger', icon: 'M7 11V7a5 5 0 0 1 10 0v4 M5 11h14v10H5z' },
  { prefix: 'allocation', tone: 'bg-bmu-orange/12 text-bmu-orange', icon: 'M3 20V9l9-6 9 6v11 M9 20v-6h6v6' },
  { prefix: 'swap.', tone: 'bg-bmu-blue/10 text-bmu-blue', icon: 'M7 7h12l-3-3 M17 17H5l3 3' },
  { prefix: 'room.', tone: 'bg-bmu-teal/10 text-bmu-teal', icon: 'M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16 M9 21v-4h6v4' },
  { prefix: 'tour.', tone: 'bg-bmu-teal/10 text-bmu-teal', icon: 'M3 12a9 9 0 1 0 3-6.7 M3 4v4h4' },
  { prefix: 'window.', tone: 'bg-bmu-plum/10 text-bmu-plum', icon: 'M12 7v5l3 2 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z' },
  { prefix: 'eligibility_rule.', tone: 'bg-bmu-olive/12 text-bmu-olive', icon: 'M4 6h16 M7 12h10 M10 18h4' },
  { prefix: 'complaint.', tone: 'bg-bmu-amber/15 text-bmu-bark', icon: 'M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' },
  { prefix: 'preference.', tone: 'bg-bmu-mint/15 text-success', icon: 'M9 6h11 M9 12h11 M9 18h11 M4 6h1 M4 12h1 M4 18h1' },
  { prefix: '', tone: 'bg-bmu-sky/12 text-bmu-blue', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0' },
];
const styleFor = (action: string) => AREA_STYLE.find((s) => action.startsWith(s.prefix))!;

function Icon({ d, className = 'size-[18px]' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {d.split(' M').map((p, i) => (
        <path key={i} d={i ? `M${p}` : p} />
      ))}
    </svg>
  );
}

/** "SwapRequest" → "Swap request" */
const entityLabel = (t: string) => t.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ (\w)/g, (_, c: string) => ` ${c.toLowerCase()}`);
/** "failedLoginCount" → "Failed login count"; nested "to.roomNumber" → "To · Room number" */
const keyLabel = (k: string) =>
  k
    .split('.')
    .map((part) => {
      const t = part.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
      return t.charAt(0).toUpperCase() + t.slice(1);
    })
    .join(' · ');
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const show = (v: unknown): string => {
  if (v === undefined) return '—';
  if (v === null) return 'none';
  if (typeof v === 'string') return UUID.test(v) ? v.slice(0, 8) : v;
  if (Array.isArray(v)) return v.length ? v.map(show).join(', ') : 'none';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};

/** Nested objects become one row per field ("to.roomNumber"), so changes are easy to read. */
function flatten(value: unknown, prefix = '', out: Record<string, unknown> = {}, depth = 0) {
  if (value && typeof value === 'object' && !Array.isArray(value) && depth < 2) {
    for (const [k, v] of Object.entries(value)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, `${prefix}${k}.`, out, depth + 1);
      else out[`${prefix}${k}`] = v;
    }
  }
  return out;
}
const isIdKey = (k: string) => /(^|\.)(id|[a-z]+Ids?)$/.test(k);

/** Before → after, one row per field; changed fields are highlighted. */
function Changes({ before, after }: { before: unknown; after: unknown }) {
  const [raw, setRaw] = useState(false);
  const b = flatten(before);
  const a = flatten(after);
  // Unchanged internal ids are noise; changed ones (e.g. a new room) stay.
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !(isIdKey(k) && show(b[k]) === show(a[k])));

  return (
    <div className="mt-3 rounded-2xl bg-canvas p-3 sm:p-4">
      {raw ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[
            ['Before', before],
            ['After', after],
          ].map(([label, v]) => (
            <div key={label as string}>
              <p className="mb-1 text-xs font-medium text-ink-soft">{label as string}</p>
              <pre className="max-h-56 overflow-auto rounded-xl bg-surface p-3 text-xs leading-relaxed">{v == null ? '—' : JSON.stringify(v, null, 2)}</pre>
            </div>
          ))}
        </div>
      ) : keys.length === 0 ? (
        <p className="text-sm text-ink-soft">No extra details were recorded for this change.</p>
      ) : (
        <dl className="divide-y divide-black/[0.06] text-sm">
          {keys.map((k) => {
            const changed = show(b[k]) !== show(a[k]);
            return (
              <div key={k} className="grid gap-1 py-2 sm:grid-cols-[11rem_1fr] sm:gap-4">
                <dt className="text-ink-soft">{keyLabel(k)}</dt>
                <dd className="flex min-w-0 flex-wrap items-center gap-2 break-all">
                  {k in b && changed && <span className="rounded-md bg-danger/[0.07] px-1.5 py-0.5 text-danger line-through decoration-danger/40">{show(b[k])}</span>}
                  {k in b && changed && k in a && <span className="text-ink-soft" aria-hidden>→</span>}
                  {k in a ? (
                    <span className={changed ? 'rounded-md bg-success/10 px-1.5 py-0.5 font-medium text-success' : ''}>{show(a[k])}</span>
                  ) : (
                    !changed && <span>{show(b[k])}</span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      {(before != null || after != null) && (
        <button className="mt-2 text-xs font-medium text-primary hover:underline" onClick={() => setRaw((r) => !r)}>
          {raw ? 'Show as a table' : 'Show raw data'}
        </button>
      )}
    </div>
  );
}

function Entry({ e, open, onToggle }: { e: AuditLogView; open: boolean; onToggle: () => void }) {
  const s = styleFor(e.action);
  return (
    <li>
      <button onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-ink/[0.025] sm:gap-4 sm:px-5">
        <span className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full ${s.tone}`}>
          <Icon d={s.icon} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] leading-snug">
            <strong className="font-semibold">{e.actor ? e.actor.name : 'System'}</strong> {actionText(e.action)}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-soft">
            {e.actor ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="flex size-5 items-center justify-center rounded-full bg-ink/[0.07] text-[10px] font-bold text-ink">{initials(e.actor.name)}</span>
                <span className="capitalize">{e.actor.role}</span>
              </span>
            ) : (
              <span>Automatic</span>
            )}
            <span aria-hidden>·</span>
            <span>
              {entityLabel(e.entityType)} <span className="font-mono">{e.entityId.slice(0, 8)}</span>
            </span>
            <span className="hidden font-mono text-ink-soft/70 sm:inline">{e.action}</span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2 pt-0.5 text-sm text-ink-soft">
          <time dateTime={e.createdAt} title={formatDateTime(e.createdAt)}>
            {time(e.createdAt)}
          </time>
          <Icon d="M9 6l6 6-6 6" className={`size-4 transition-transform duration-200 ${open ? 'rotate-90' : ''}`} />
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4 sm:pl-[4.25rem] sm:pr-5">
          <Changes before={e.beforeState} after={e.afterState} />
        </div>
      )}
    </li>
  );
}

function AuditLog() {
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<AuditLogView> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const q = new URLSearchParams({ page: String(page), pageSize: '50' });
    if (action) q.set('action', action);
    return api<Paged<AuditLogView>>(`/admin/audit?${q}`).then(setData);
  }, [action, page]);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  // Group the page's entries by day, newest first (the API already sorts them).
  const days: { label: string; items: AuditLogView[] }[] = [];
  for (const e of data?.items ?? []) {
    const label = dayLabel(e.createdAt);
    if (days.at(-1)?.label === label) days.at(-1)!.items.push(e);
    else days.push({ label, items: [e] });
  }

  return (
    <Page>
      <PageHeader
        title="Audit log"
        subtitle="Every change to allocations, rooms, windows, rules and accounts. Entries cannot be edited or deleted."
        badge={
          data && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-0.5 text-xs font-semibold text-success">
              <Icon d="M7 11V7a5 5 0 0 1 10 0v4 M5 11h14v10H5z" className="size-3.5" />
              {data.total} entries · tamper-proof
            </span>
          )
        }
      />
      <div className="-mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        <div className="w-max sm:w-auto">
          <Chips
            label="Area"
            value={action}
            onChange={(v) => {
              setAction(v);
              setPage(1);
              setOpen(null);
            }}
            options={AREAS}
          />
        </div>
      </div>
      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}
      {!data ? (
        <Spinner />
      ) : days.length === 0 ? (
        <div className="mt-8">
          <EmptyState>Nothing recorded here yet.</EmptyState>
        </div>
      ) : (
        <div className="mt-8 space-y-8">
          {days.map((d) => (
            <section key={d.label} aria-label={d.label}>
              <h2 className="sticky top-[60px] z-10 -mx-1 mb-3 inline-flex rounded-full bg-canvas/85 px-3 py-1 text-sm font-semibold text-ink backdrop-blur">
                {d.label}
                <span className="ml-2 font-normal text-ink-soft">{d.items.length}</span>
              </h2>
              <ul className="surface-card divide-y divide-black/[0.06] overflow-hidden">
                {d.items.map((e) => (
                  <Entry key={e.id} e={e} open={open === e.id} onToggle={() => setOpen(open === e.id ? null : e.id)} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {data && pages > 1 && (
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-soft">
          <span>
            Page {data.page} of {pages} · {data.total} entries
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Newer
            </Button>
            <Button variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
              Older
            </Button>
          </div>
        </div>
      )}
    </Page>
  );
}

export default function AuditRoute() {
  return (
    <AppShell>
      <RequireAuth roles={['admin']}>
        <AuditLog />
      </RequireAuth>
    </AppShell>
  );
}
