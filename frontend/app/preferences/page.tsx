'use client';

import { MAX_RANKED_HOSTELS, OUTCOME_LABEL, type AllocationView, type HostelSummary, type PreferenceView } from '@haas/shared';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AppShell, CARD, EmptyState, Page, PageHeader, Section } from '@/components/layout';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Button, ButtonLink, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { HOSTEL_ACCENT } from '@/lib/hostel-style';
import { useUserLive } from '@/lib/live';
import { askConfirm } from '@/components/dialog';

function Dot({ code }: { code: string }) {
  return <span className={`size-8 shrink-0 rounded-full ${HOSTEL_ACCENT[code] ?? 'bg-bmu-blue'}`} aria-hidden />;
}

function StatusCard({ pref, onWithdraw }: { pref: PreferenceView; onWithdraw: () => void }) {
  if (!pref.processed) {
    return (
      <Alert tone="info">
        <p className="font-semibold">Submitted {formatDateTime(pref.submittedAt)}. Waiting for the next allocation run.</p>
        <p className="mt-1">Earlier submissions are served first. You can change your ranking until the run happens.</p>
        <Button variant="danger" size="sm" className="mt-3" onClick={onWithdraw}>
          Withdraw preferences
        </Button>
      </Alert>
    );
  }
  if (pref.outcome === 'allocated' && pref.allocation) {
    return (
      <Alert tone="info">
        <p className="font-semibold">
          You were allocated {pref.allocation.hostelName} · room {pref.allocation.roomNumber}.
        </p>
        <Link href="/my-room" className="mt-1 inline-block font-semibold underline">
          Go to My room
        </Link>
      </Alert>
    );
  }
  if (pref.outcome === 'withdrawn') return null;
  return (
    <Alert tone="warning">
      <p className="font-semibold">Last run ({pref.processedAt && formatDateTime(pref.processedAt)}): {pref.outcome && OUTCOME_LABEL[pref.outcome]}.</p>
      <p className="mt-1">You can submit a new ranking below for the next run.</p>
    </Alert>
  );
}

function Preferences() {
  const [hostels, setHostels] = useState<HostelSummary[] | null>(null);
  const [pref, setPref] = useState<PreferenceView | null>(null);
  const [room, setRoom] = useState<AllocationView | null>(null);
  const [ranked, setRanked] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [h, p, a] = await Promise.all([
      api<HostelSummary[]>('/hostels'),
      api<{ preference: PreferenceView | null }>('/preferences/me'),
      api<{ allocation: AllocationView | null }>('/allocations/me'),
    ]);
    setHostels(h);
    setPref(p.preference);
    setRoom(a.allocation);
    setRanked(p.preference && !p.preference.processed ? p.preference.rankedHostels.map((x) => x.id) : []);
  }, []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);
  useUserLive(true, () => load().catch(() => undefined));

  const move = (i: number, d: -1 | 1) =>
    setRanked((r) => {
      const n = [...r];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });

  async function save() {
    setBusy(true);
    setError('');
    setSaved('');
    try {
      setPref(await api<PreferenceView>('/preferences/me', { method: 'PUT', body: { rankedHostelIds: ranked } }));
      setSaved('Your ranking is saved.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    const ok = await askConfirm({
      title: 'Withdraw your preferences?',
      message: 'You will not be included in the next allocation run.',
      confirmLabel: 'Withdraw',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await api('/preferences/me', { method: 'DELETE' });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not withdraw');
    }
  }

  if (!hostels) return error ? <Page><Alert>{error}</Alert></Page> : <Spinner />;
  const byId = new Map(hostels.map((h) => [h.id, h]));
  const unranked = hostels.filter((h) => !ranked.includes(h.id));
  const unchanged = pref && !pref.processed && pref.rankedHostels.map((h) => h.id).join() === ranked.join();

  return (
    <Page>
      <PageHeader
        back={{ href: '/dashboard', label: 'Dashboard' }}
        title="Hostel preferences"
        subtitle="If you miss live room selection, rank the hostels you want. An allocation run places students in order of submission, each in their highest-ranked hostel with a free bed."
      />

      {room ? (
        <Alert tone="info">
          {pref?.outcome === 'allocated' && pref.allocation ? (
            <>
              <p className="font-semibold">
                The allocation run placed you in {pref.allocation.hostelName} · room {pref.allocation.roomNumber}
                {pref.processedAt && ` (${formatDateTime(pref.processedAt)})`}.
              </p>
              <p className="mt-1">
                Your room is confirmed.{' '}
                <Link href="/my-room" className="font-semibold underline">
                  Go to My room
                </Link>
              </p>
            </>
          ) : (
            <>
              You already have a room ({room.hostel.name} · {room.room.roomNumber}), so preferences aren&apos;t needed.{' '}
              <Link href="/my-room" className="font-semibold underline">
                Request a change from My room
              </Link>
              .
            </>
          )}
        </Alert>
      ) : (
        <div className="grid gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            {pref && <StatusCard pref={pref} onWithdraw={withdraw} />}
            {error && <Alert>{error}</Alert>}
            {saved && <Alert tone="info">{saved}</Alert>}
            <Section title="Your ranking" hint={`Most wanted first. Up to ${MAX_RANKED_HOSTELS} hostels.`}>
              {ranked.length === 0 ? (
                <EmptyState>Add hostels from the list to rank them.</EmptyState>
              ) : (
                <ol className={`${CARD} divide-y divide-line`}>
                  {ranked.map((id, i) => {
                    const h = byId.get(id);
                    if (!h) return null;
                    return (
                      <li key={id} className="flex items-center gap-3 px-4 py-3">
                        <span className="w-6 text-center text-lg font-bold text-bmu-orange">{i + 1}</span>
                        <Dot code={h.code} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{h.name}</p>
                          <p className="text-xs text-ink-soft">{h.bedsAvailable} beds free now</p>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <Button variant="secondary" size="sm" aria-label={`Move ${h.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                            ↑
                          </Button>
                          <Button variant="secondary" size="sm" aria-label={`Move ${h.name} down`} disabled={i === ranked.length - 1} onClick={() => move(i, 1)}>
                            ↓
                          </Button>
                          <Button variant="danger" size="sm" aria-label={`Remove ${h.name}`} onClick={() => setRanked((r) => r.filter((x) => x !== id))}>
                            ✕
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
              <Button className="mt-4" disabled={busy || ranked.length === 0 || !!unchanged} onClick={save}>
                {busy ? 'Saving…' : pref && !pref.processed ? 'Update ranking' : 'Submit preferences'}
              </Button>
            </Section>
          </div>

          <Section title="Hostels you can choose" hint="Only hostels you're eligible for are listed.">
            {unranked.length === 0 ? (
              <EmptyState>{hostels.length ? 'All your eligible hostels are ranked.' : 'No hostel currently matches your academic details.'}</EmptyState>
            ) : (
              <ul className="space-y-2">
                {unranked.map((h) => (
                  <li key={h.id} className={`${CARD} flex items-center gap-3 px-4 py-3`}>
                    <Dot code={h.code} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{h.name}</p>
                      <p className="text-xs text-ink-soft">
                        {h.bedsAvailable} of {h.totalCapacity} beds free
                      </p>
                    </div>
                    <Button variant="secondary" size="sm" disabled={ranked.length >= MAX_RANKED_HOSTELS} onClick={() => setRanked((r) => [...r, h.id])}>
                      Add
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <ButtonLink href="/dashboard" variant="secondary" size="sm" className="mt-4">
              See live availability
            </ButtonLink>
          </Section>
        </div>
      )}
    </Page>
  );
}

export default function PreferencesRoute() {
  return (
    <AppShell>
      <RequireAuth roles={['student']}>
        <Preferences />
      </RequireAuth>
    </AppShell>
  );
}
