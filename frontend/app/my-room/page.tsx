'use client';

import type { AllocationView, HostelSummary, RoommateFeedbackStatus, RoomView, SwapView } from '@haas/shared';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { MyRoom } from '@/components/my-room';
import { RequireAuth } from '@/components/require-auth';
import { AppShell, CARD, EmptyState, Page, PageHeader, Section } from '@/components/layout';
import { SwapSummary } from '@/components/swap-card';
import { Alert, Button, Field, Select, Spinner, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDateTime } from '@/lib/format';
import { useUserLive } from '@/lib/live';

const ALLOC_LABEL = { active: 'Current', vacated: 'Vacated', swapped_out: 'Swapped out' } as const;

/** "How is living with your roommates?" — asked once per room after a few weeks; only the warden sees the result. */
function RoommateFeedback() {
  const [status, setStatus] = useState<RoommateFeedbackStatus | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api<RoommateFeedbackStatus>('/roommates/feedback').then(setStatus).catch(() => undefined);
  }, []);

  if (!status || (!status.due && !status.given)) return null;
  if (status.given) {
    return (
      <p className={`${CARD} px-5 py-4 text-sm text-ink-soft`}>
        You rated living together <strong className="text-ink">{'★'.repeat(status.given.rating)}{'☆'.repeat(5 - status.given.rating)}</strong>. Thanks. Your warden sees the ratings for each room and can help if things aren’t working.
      </p>
    );
  }

  async function send() {
    setBusy(true);
    setError('');
    try {
      setStatus(await api<RoommateFeedbackStatus>('/roommates/feedback', { method: 'POST', body: { rating, ...(comment.trim() && { comment: comment.trim() }) } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`${CARD} p-6`}>
      <h2 className="text-lg font-bold">How is living with your roommates?</h2>
      <p className="mt-1 text-sm text-ink-soft">One tap. Only your warden sees it, never your roommates.</p>
      <div className="mt-4 flex gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} star${n === 1 ? '' : 's'}`}
            onClick={() => setRating(n)}
            className={`text-3xl leading-none transition active:scale-90 ${n <= rating ? 'text-bmu-amber' : 'text-ink/20 hover:text-bmu-amber/60'}`}
          >
            ★
          </button>
        ))}
      </div>
      {rating > 0 && (
        <div className="mt-4 space-y-3">
          <Textarea label="Anything the warden should know? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
          {error && <Alert>{error}</Alert>}
          <Button onClick={send} disabled={busy}>
            {busy ? 'Sending…' : 'Send'}
          </Button>
        </div>
      )}
    </div>
  );
}

function SwapForm({ current, onDone }: { current: AllocationView; onDone: () => void }) {
  const [kind, setKind] = useState<'move' | 'exchange'>('move');
  const [hostels, setHostels] = useState<HostelSummary[]>([]);
  const [hostelId, setHostelId] = useState(current.hostel.id);
  const [rooms, setRooms] = useState<RoomView[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<HostelSummary[]>('/hostels').then(setHostels).catch(() => undefined);
  }, []);
  useEffect(() => {
    api<RoomView[]>(`/hostels/${hostelId}/rooms?available=true`)
      .then((r) => setRooms(r.filter((x) => x.id !== current.room.id)))
      .catch(() => setRooms([]));
  }, [hostelId, current.room.id]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await api('/swaps', {
        method: 'POST',
        body: { reason: f.get('reason'), ...(kind === 'move' ? { targetRoomId: f.get('roomId') } : { targetRollNo: f.get('rollNo') }) },
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit request');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={`${CARD} space-y-4 p-5 sm:p-6`}>
      <h2 className="text-lg font-bold">Request a room change</h2>
      <div role="radiogroup" className="grid grid-cols-2 gap-1 rounded-2xl bg-ink/[0.06] p-1">
        {(['move', 'exchange'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={`rounded-xl px-3 py-2 text-sm font-medium leading-snug transition duration-200 ${kind === k ? 'bg-surface text-ink shadow-[0_1px_3px_rgb(0_0_0/0.12)]' : 'text-ink-soft hover:text-ink'}`}
          >
            {k === 'move' ? 'Move to a free bed' : 'Exchange with a student'}
          </button>
        ))}
      </div>
      {error && <Alert>{error}</Alert>}
      {kind === 'move' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Hostel" value={hostelId} onChange={(e) => setHostelId(e.target.value)}>
            {hostels.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </Select>
          <Select label="Room with a free bed" name="roomId" required defaultValue="">
            <option value="" disabled>
              {rooms.length ? 'Choose a room' : 'No free rooms'}
            </option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.roomNumber} · floor {r.floor} · {r.type} ({r.capacity - r.currentOccupancy} free)
              </option>
            ))}
          </Select>
        </div>
      ) : (
        <Field label="Their roll number" name="rollNo" required placeholder="BMU24CSE001" hint="They must be in a hostel you're both eligible for." />
      )}
      <Textarea label="Reason" name="reason" required minLength={10} maxLength={1000} placeholder="Why do you need this change?" />
      <p className="text-xs text-ink-soft">An administrator reviews every request. Your current room stays yours until it is approved.</p>
      <Button type="submit" disabled={busy}>
        {busy ? 'Submitting…' : 'Submit request'}
      </Button>
    </form>
  );
}

function MyRoomPage() {
  const { user } = useAuth();
  const [history, setHistory] = useState<AllocationView[] | null>(null);
  const [swaps, setSwaps] = useState<SwapView[]>([]);
  const [error, setError] = useState('');
  const [key, setKey] = useState(0);
  const [notice, setNotice] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    const [h, s] = await Promise.all([api<AllocationView[]>('/allocations/me/history'), api<SwapView[]>('/swaps/mine')]);
    setHistory(h);
    setSwaps(s);
    setKey((k) => k + 1);
  }, []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  // Live: an admin decision (or the other student's cancel) shows up immediately.
  useUserLive(true, async (e) => {
    await load().catch(() => undefined);
    if (!e) return;
    const s = await api<SwapView[]>('/swaps/mine').then((all) => all.find((x) => x.id === e.swapId)).catch(() => undefined);
    if (!s) return;
    const mineToo = s.requester.id === user?.id || s.targetStudent?.id === user?.id;
    if (!mineToo) return;
    if (e.status === 'applied') setNotice({ tone: 'info', text: `Your swap was approved and applied. Your room is updated below.${s.adminRemarks ? ` Note from ${s.admin?.name ?? 'admin'}: ${s.adminRemarks}` : ''}` });
    if (e.status === 'rejected') setNotice({ tone: 'danger', text: `Your swap request was rejected${s.adminRemarks ? `: ${s.adminRemarks}` : '.'}` });
    if (e.status === 'pending' && s.requester.id !== user?.id) setNotice({ tone: 'info', text: `${s.requester.name} asked to exchange rooms with you. An admin will review it.` });
  });

  if (error) return <Page><Alert>{error}</Alert></Page>;
  if (!history) return <Spinner />;

  const current = history.find((h) => h.status === 'active');
  const mine = swaps.filter((s) => s.requester.id === user?.id);
  const incoming = swaps.filter((s) => s.requester.id !== user?.id);
  const pending = mine.find((s) => s.status === 'pending');
  const past = mine.filter((s) => s.status !== 'pending');

  return (
    <Page>
      <PageHeader title="My room" subtitle="Your current room, room-change requests and history." />
      {notice && (
        <div className="mb-6" aria-live="polite">
          <Alert tone={notice.tone}>{notice.text}</Alert>
        </div>
      )}

      <div className="grid gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* Left: the room and what you can do about it */}
        <div className="space-y-8">
          {current ? (
            <>
              <MyRoom key={key} />
              <RoommateFeedback />
            </>
          ) : (
            <Alert tone="warning">
              You don&apos;t have a room yet.{' '}
              <Link href="/dashboard" className="font-semibold underline">
                Pick one from your eligible hostels
              </Link>{' '}
              when selection opens.
            </Alert>
          )}
          {current &&
            (pending ? (
              <Section title="Your pending request" hint="Waiting for a decision. It will show up here the moment it's made.">
                <SwapSummary swap={pending}>
                  <Button variant="danger" size="sm" onClick={() => api(`/swaps/${pending.id}/cancel`, { method: 'POST' }).then(load)}>
                    Cancel request
                  </Button>
                </SwapSummary>
              </Section>
            ) : (
              <SwapForm current={current} onDone={load} />
            ))}
        </div>

        {/* Right: everything that already happened */}
        <div className="space-y-10">
          {incoming.length > 0 && (
            <Section title="Requests involving you">
              <div className="space-y-3">{incoming.map((s) => <SwapSummary key={s.id} swap={s} />)}</div>
            </Section>
          )}
          <Section title="Past requests">
            {past.length ? <div className="space-y-3">{past.map((s) => <SwapSummary key={s.id} swap={s} />)}</div> : <EmptyState>No earlier requests.</EmptyState>}
          </Section>
          <Section title="Allocation history">
            {history.length ? (
              <ol className={`${CARD} divide-y divide-line`}>
                {history.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <span className="font-semibold">
                      {h.hostel.name} · {h.room.roomNumber}
                    </span>
                    <span className="text-ink-soft">
                      {ALLOC_LABEL[h.status]} · from {formatDateTime(h.allocatedAt)}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState>No allocations yet.</EmptyState>
            )}
          </Section>
        </div>
      </div>
    </Page>
  );
}

export default function MyRoomRoute() {
  return (
    <AppShell>
      <RequireAuth roles={['student']}>
        <MyRoomPage />
      </RequireAuth>
    </AppShell>
  );
}
