'use client';

import { OUTCOME_LABEL, type AllocationRunView, type PreferenceOutcome, type RunResult } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { AppShell, CARD, EmptyState, Page, PageHeader, Section } from '@/components/layout';
import { RequireAuth } from '@/components/require-auth';
import { MatchBadge } from '@/components/roommates/match';
import { Alert, Button, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { askConfirm } from '@/components/dialog';

const OUTCOME_STYLE: Record<PreferenceOutcome, string> = {
  allocated: 'bg-bmu-mint/15 text-success',
  no_capacity: 'bg-bmu-amber/20 text-bmu-bark',
  not_eligible: 'bg-bmu-flame/10 text-danger',
  already_allocated: 'bg-ink/10 text-ink-soft',
  inactive: 'bg-ink/10 text-ink-soft',
  withdrawn: 'bg-ink/10 text-ink-soft',
};

function Outcome({ o }: { o: PreferenceOutcome }) {
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${OUTCOME_STYLE[o]}`}>{o === 'allocated' ? 'Allocated' : OUTCOME_LABEL[o]}</span>;
}

function ResultTable({ result }: { result: RunResult }) {
  const counts = result.items.reduce<Record<string, number>>((m, i) => ({ ...m, [i.outcome]: (m[i.outcome] ?? 0) + 1 }), {});
  return (
    <Section
      title={result.dryRun ? 'Preview: nothing has been changed yet' : 'Run result'}
      hint={`${result.items.length} ${result.items.length === 1 ? 'preference' : 'preferences'} · ${counts.allocated ?? 0} allocated · ${(counts.no_capacity ?? 0) + (counts.not_eligible ?? 0)} not placed · ${(counts.already_allocated ?? 0) + (counts.inactive ?? 0)} skipped`}
    >
      {result.items.length === 0 ? (
        <EmptyState>No pending preferences.</EmptyState>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {result.items.map((i) => (
              <li key={i.preferenceId} className={`${CARD} p-4`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{i.student.name}</p>
                    <p className="text-xs text-ink-soft">{i.student.rollNo ?? '—'} · submitted {formatDateTime(i.submittedAt)}</p>
                  </div>
                  <Outcome o={i.outcome} />
                </div>
                {i.hostel && (
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    {i.hostel.name} · room {i.roomNumber} <span className="text-ink-soft">(choice #{i.rank})</span>
                    {i.match && <MatchBadge score={i.match.score} notAMatch={i.match.notAMatch} />}
                  </p>
                )}
              </li>
            ))}
          </ul>
          <div className={`${CARD} hidden overflow-x-auto md:block`}>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-canvas text-xs text-ink-soft">
                <tr>
                  <th className="px-4 py-3 font-semibold">#</th>
                  <th className="px-4 py-3 font-semibold">Student</th>
                  <th className="px-4 py-3 font-semibold">Submitted</th>
                  <th className="px-4 py-3 font-semibold">Outcome</th>
                  <th className="px-4 py-3 font-semibold">Room</th>
                  <th className="px-4 py-3 font-semibold">Choice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {result.items.map((i, n) => (
                  <tr key={i.preferenceId}>
                    <td className="px-4 py-2.5 text-ink-soft">{n + 1}</td>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold">{i.student.name}</p>
                      <p className="text-xs text-ink-soft">{i.student.rollNo ?? '—'}</p>
                    </td>
                    <td className="px-4 py-2.5 text-ink-soft">{formatDateTime(i.submittedAt)}</td>
                    <td className="px-4 py-2.5">
                      <Outcome o={i.outcome} />
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="flex flex-wrap items-center gap-2">
                        {i.hostel ? `${i.hostel.name} · ${i.roomNumber}` : '—'}
                        {i.match && <MatchBadge score={i.match.score} notAMatch={i.match.notAMatch} />}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-ink-soft">{i.rank ? `#${i.rank}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Section>
  );
}

function AllocationRuns() {
  const [overview, setOverview] = useState<{ pendingCount: number; runs: AllocationRunView[] } | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState<'preview' | 'run' | null>(null);
  const [error, setError] = useState('');
  const [matchRoommates, setMatchRoommates] = useState(true);

  const load = useCallback(() => api<{ pendingCount: number; runs: AllocationRunView[] }>('/admin/allocation-runs').then(setOverview), []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  async function go(kind: 'preview' | 'run') {
    if (
      kind === 'run' &&
      !(await askConfirm({
        title: `Allocate rooms for ${overview?.pendingCount ?? 0} pending preferences?`,
        message: 'Students are placed right away. This cannot be undone automatically.',
        confirmLabel: 'Run now',
      }))
    )
      return;
    setBusy(kind);
    setError('');
    try {
      setResult(await api<RunResult>(kind === 'preview' ? '/admin/allocation-runs/preview' : '/admin/allocation-runs', { method: 'POST', body: { matchRoommates } }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(null);
    }
  }

  if (!overview) return error ? <Page><Alert>{error}</Alert></Page> : <Spinner />;

  return (
    <Page>
      <PageHeader
        title="Allocation runs"
        subtitle="Places students who submitted hostel preferences: first come, first served, each in their highest-ranked eligible hostel with a free bed."
        actions={
          <>
            <Button variant="secondary" disabled={!!busy || overview.pendingCount === 0} title={overview.pendingCount === 0 ? 'No student has submitted preferences yet' : 'See who would go where, without saving'} onClick={() => go('preview')}>
              {busy === 'preview' ? 'Previewing…' : 'Preview'}
            </Button>
            <Button disabled={!!busy || overview.pendingCount === 0} title={overview.pendingCount === 0 ? 'No student has submitted preferences yet' : 'Place every pending student now'} onClick={() => go('run')}>
              {busy === 'run' ? 'Running…' : 'Run now'}
            </Button>
          </>
        }
      />

      {overview.pendingCount === 0 && <NothingToRun />}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className={`${CARD} accent-top border-t-bmu-orange p-4 sm:p-5`}>
          <p className="text-sm text-ink-soft">Pending preferences</p>
          <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{overview.pendingCount}</p>
        </div>
        <div className={`${CARD} accent-top border-t-bmu-blue p-4 sm:p-5`}>
          <p className="text-sm text-ink-soft">Runs so far</p>
          <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{overview.runs.length}</p>
        </div>
        <div className={`${CARD} accent-top border-t-bmu-mint p-4 sm:p-5`}>
          <p className="text-sm text-ink-soft">Allocated in last run</p>
          <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{overview.runs[0]?.allocated ?? 0}</p>
        </div>
        <div className={`${CARD} accent-top border-t-bmu-plum p-4 sm:p-5`}>
          <p className="text-sm text-ink-soft">Last run</p>
          <p className="mt-1 text-lg font-bold">{overview.runs[0] ? formatDateTime(overview.runs[0].startedAt) : 'Never'}</p>
        </div>
      </div>

      <label className="mt-6 flex max-w-xl cursor-pointer items-start gap-3 rounded-2xl bg-ink/[0.03] p-4">
        <input type="checkbox" checked={matchRoommates} onChange={(e) => setMatchRoommates(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary" />
        <span className="text-sm leading-relaxed">
          <span className="font-semibold">Match roommates by lifestyle</span>
          <span className="block text-ink-soft">Within each student’s chosen hostel, prefer rooms with people they’ll get on with (from their roommate preferences).</span>
        </span>
      </label>

      {error && <div className="mt-6"><Alert>{error}</Alert></div>}
      {result && <ResultTable result={result} />}

      <Section title="History">
        {overview.runs.length === 0 ? (
          <EmptyState>No runs yet.</EmptyState>
        ) : (
          <ul className={`${CARD} divide-y divide-line`}>
            {overview.runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 text-sm">
                <span className="font-semibold">
                  {formatDateTime(r.startedAt)} · {r.triggeredBy?.name ?? 'System'}
                </span>
                <span className="text-ink-soft">
                  {r.status === 'completed'
                    ? `${r.considered} considered · ${r.allocated} allocated · ${r.unallocated} not placed · ${r.skipped} skipped`
                    : r.status === 'failed'
                      ? `Failed: ${r.error}`
                      : 'Running…'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </Page>
  );
}

// The order a preference reaches this page, so numbering is meaningful here.
const HOW = [
  ['A student without a room ranks hostels', 'On their Preferences page, e.g. 1. Bhagat Singh, 2. Ratan Tata. Students who already have a room can’t.'],
  ['It shows up here as pending', 'The count above goes up and Preview and Run now switch on.'],
  ['You preview, then run', 'Preview shows who would go where without saving. Run now places everyone, in the order they submitted.'],
];

/** Shown while nothing is pending, so disabled buttons don't look broken. */
function NothingToRun() {
  return (
    <div className={`${CARD} mb-6 p-6 sm:p-8`}>
      <div className="flex items-start gap-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-bmu-blue/10 text-bmu-blue" aria-hidden>
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 8v5" />
            <path d="M12 16.5h.01" />
            <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z" />
          </svg>
        </span>
        <div>
          <h2 className="text-xl font-bold tracking-tight">Nothing to run yet</h2>
          <p className="mt-1 max-w-2xl text-[15px] leading-relaxed text-ink-soft">
            No student has submitted hostel preferences, so there&apos;s no one to place. Preview and Run now switch on as soon as someone does.
          </p>
        </div>
      </div>
      <ol className="mt-6 grid gap-5 sm:grid-cols-3">
        {HOW.map(([title, text], i) => (
          <li key={title} className="flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-bmu-blue/25 text-xs font-bold text-bmu-blue">{i + 1}</span>
            <div>
              <p className="font-semibold leading-snug">{title}</p>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function AllocationRunsRoute() {
  return (
    <AppShell>
      <RequireAuth roles={['admin']}>
        <AllocationRuns />
      </RequireAuth>
    </AppShell>
  );
}
