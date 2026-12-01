'use client';

import type { AllocationView, HostelMatches, HostelSummary, RoommatesOverview, RoomMatchView, RoomStatus, RoomView } from '@haas/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { AppShell, Page, PageHeader } from '@/components/layout';
import { MatchBadge } from '@/components/roommates/match';
import { TourButton, TourModal } from '@/components/tour-viewer';
import { Alert, Button, ButtonLink, Spinner } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDateTime } from '@/lib/format';
import { HOSTEL_ACCENT } from '@/lib/hostel-style';
import { LiveDot, useHostelLive } from '@/lib/live';

const ROOM_STYLE: Record<RoomStatus, { tile: string; label: string }> = {
  available: { tile: 'border-bmu-mint/50 bg-bmu-mint/10', label: 'Available' },
  partial: { tile: 'border-bmu-amber/60 bg-bmu-amber/10', label: 'Partly filled' },
  full: { tile: 'border-line bg-canvas text-ink-soft', label: 'Full' },
  maintenance: { tile: 'border-dashed border-ink-soft/40 bg-ink/5 text-ink-soft', label: 'Maintenance' },
};

const FRIENDLY: Record<string, string> = {
  ROOM_FULL: 'Someone just took the last bed in that room. Pick another one; the map is up to date.',
  ROOM_MAINTENANCE: 'That room was just closed for maintenance. Please pick another.',
  ALREADY_ALLOCATED: 'You already have a room.',
  WINDOW_CLOSED: 'Room selection is closed for this hostel right now.',
};

function Beds({ room }: { room: RoomView }) {
  return (
    <span className="flex gap-1" aria-label={`${room.currentOccupancy} of ${room.capacity} beds taken`}>
      {Array.from({ length: room.capacity }, (_, i) => (
        <span key={i} className={`size-2.5 rounded-full ${i < room.currentOccupancy ? 'bg-bmu-orange' : 'border border-ink-soft/40'}`} />
      ))}
    </span>
  );
}

/** Why a student can't book this room right now, or null when they can. */
function blockedReason(room: RoomView, hostel: HostelSummary, opts: { isStudent: boolean; mine: AllocationView | null; open: boolean }) {
  if (room.status === 'maintenance') return 'This room is closed for maintenance.';
  if (room.status === 'full') return 'Every bed in this room is taken.';
  if (!opts.isStudent) return 'Only students pick rooms. You can look around in 360°.';
  if (opts.mine) return opts.mine.room.id === room.id ? 'This is your room.' : 'You already have a room. To move, request a change from My room.';
  if (!opts.open) return hostel.window ? `Room selection opens ${formatDateTime(hostel.window.startAt)}.` : 'Room selection hasn\'t opened yet. Your warden will announce the dates.';
  return null;
}

/**
 * Room card, opened by tapping any room: details, why it can or can't be booked, an optional
 * 360° view (only when asked for) and "Confirm bed" when booking is allowed.
 */
function RoomSheet({
  room,
  hostel,
  reason,
  busy,
  onClose,
  onConfirm,
  onTour,
  match,
  hasProfile,
  groupSize,
  withGroup,
  setWithGroup,
}: {
  room: RoomView;
  hostel: HostelSummary;
  reason: string | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
  onTour: () => void;
  /** Roommate matching: fit with the people already in the room (students only). */
  match: RoomMatchView | null;
  hasProfile: boolean | null;
  /** Size of the student's roommate group, including them (1 = no group). */
  groupSize: number;
  withGroup: boolean;
  setWithGroup: (v: boolean) => void;
}) {
  const free = room.capacity - room.currentOccupancy;
  const party = withGroup ? groupSize : 1;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 backdrop-blur-[6px] sm:items-center sm:p-4" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="room-title"
        className="w-full animate-sheet rounded-t-[1.75rem] bg-surface/95 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-[0_30px_80px_-20px_rgb(0_0_0/0.45)] ring-1 ring-black/5 backdrop-blur-xl sm:max-w-sm sm:animate-pop sm:rounded-[1.75rem] sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="room-title" className="text-2xl font-bold tracking-tight">
              Room {room.roomNumber}
            </h2>
            <p className="mt-1 text-[15px] text-ink-soft">
              {hostel.name} · Floor {room.floor} · <span className="capitalize">{room.type}</span>
            </p>
          </div>
          <span className={`size-10 shrink-0 rounded-full ${HOSTEL_ACCENT[hostel.code] ?? 'bg-bmu-blue'}`} aria-hidden />
        </div>

        <div className="mt-5 flex items-center gap-3 rounded-2xl bg-canvas p-4 text-[15px]">
          {room.status === 'maintenance' ? <span className="text-ink-soft">Closed for maintenance</span> : (
            <>
              <Beds room={room} />
              <span>
                <strong>{free}</strong> of {room.capacity} bed{room.capacity > 1 ? 's' : ''} free
              </span>
            </>
          )}
        </div>

        {match && (match.score !== null || match.notAMatch) ? (
          <div className="mt-3 rounded-2xl bg-canvas p-4">
            <div className="flex flex-wrap items-center gap-2">
              <MatchBadge score={match.score} notAMatch={match.notAMatch} />
              <span className="text-sm text-ink-soft">
                with {match.profiled === 1 ? 'the roommate' : `the ${match.profiled} roommates`} who shared preferences
              </span>
            </div>
            {match.reasons.length > 0 && (
              <p className="mt-2 flex flex-wrap gap-1.5">
                {match.reasons.map((r) => (
                  <span key={r} className={`rounded-full px-2 py-0.5 text-xs ${r.startsWith('Different') ? 'bg-bmu-amber/12 text-bmu-bark' : 'bg-success/10 text-success'}`}>
                    {r}
                  </span>
                ))}
              </p>
            )}
          </div>
        ) : hasProfile === false && room.currentOccupancy > 0 ? (
          <p className="mt-3 text-sm text-ink-soft">
            <Link href="/roommates" className="font-medium text-primary hover:underline">
              Fill in your roommate preferences
            </Link>{' '}
            to see how you’d get on with the people in this room.
          </p>
        ) : hasProfile && room.currentOccupancy > 0 ? (
          <p className="mt-3 text-sm text-ink-soft">The people in this room haven’t shared their preferences yet.</p>
        ) : null}

        {!reason && groupSize > 1 && (
          <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-2xl bg-primary/[0.05] p-4 text-sm">
            <input type="checkbox" checked={withGroup} onChange={(e) => setWithGroup(e.target.checked)} className="mt-0.5 size-4 accent-primary" />
            <span>
              <span className="font-semibold">Book for my roommate group too</span>
              <span className="block text-ink-soft">
                {groupSize} people together{free < groupSize ? `: this room has only ${free} free bed${free === 1 ? '' : 's'}` : ''}.
              </span>
            </span>
          </label>
        )}

        <p className={`mt-4 text-[15px] leading-relaxed ${reason ? 'text-ink-soft' : 'text-ink'}`}>
          {reason ?? 'Once confirmed, the bed is yours. To change later you\'ll need to request a room change.'}
        </p>

        <div className="mt-6 grid gap-3">
          {room.tourAssetUrl && (
            <Button variant="secondary" onClick={onTour} disabled={busy}>
              <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M3 12a9 9 0 1 0 3-6.7" />
                <path d="M3 4v4h4" />
              </svg>
              View in 360°
            </Button>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={onClose} disabled={busy} className={reason ? 'col-span-2' : ''}>
              {reason ? 'Close' : 'Cancel'}
            </Button>
            {!reason && (
              <Button onClick={onConfirm} disabled={busy || free < party} autoFocus>
                {busy ? 'Booking…' : party > 1 ? `Confirm ${party} beds` : 'Confirm bed'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function HostelRooms() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const isStudent = user?.role === 'student';
  const [hostel, setHostel] = useState<HostelSummary | null>(null);
  const [rooms, setRooms] = useState<RoomView[] | null>(null);
  const [mine, setMine] = useState<AllocationView | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ tone: 'danger' | 'info'; text: string } | null>(null);
  const [picking, setPicking] = useState<RoomView | null>(null);
  const [touring, setTouring] = useState<RoomView | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  // Roommate matching (students): match with each occupied room, and their roommate group.
  const [matches, setMatches] = useState<Map<string, RoomMatchView>>(new Map());
  const [hasProfile, setHasProfile] = useState<boolean | null>(null);
  const [groupSize, setGroupSize] = useState(1);
  const [withGroup, setWithGroup] = useState(true);
  const matchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const loadMatches = useCallback(async () => {
    if (!isStudent) return;
    const [m, o] = await Promise.all([api<HostelMatches>(`/hostels/${id}/matches`).catch(() => null), api<RoommatesOverview>('/roommates').catch(() => null)]);
    if (m) {
      setHasProfile(m.hasProfile);
      setMatches(new Map(m.rooms.map((r) => [r.roomId, r])));
    }
    if (o) setGroupSize(1 + (o.group?.members.length ?? 0));
  }, [id, isStudent]);
  useEffect(() => {
    loadMatches().catch(() => undefined);
  }, [loadMatches]);

  const load = useCallback(async () => {
    const [h, r, m] = await Promise.all([
      api<HostelSummary>(`/hostels/${id}`),
      api<RoomView[]>(`/hostels/${id}/rooms`),
      isStudent ? api<{ allocation: AllocationView | null }>('/allocations/me') : Promise.resolve({ allocation: null }),
    ]);
    setHostel(h);
    setRooms(r);
    setMine(m.allocation);
  }, [id, isStudent]);

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : 'Could not load hostel'));
  }, [load]);

  const live = useHostelLive(hostel?.id, {
    onRoom: (e) => {
      // Someone moved in or out: refresh match scores shortly after (bursts collapse into one call).
      clearTimeout(matchTimer.current);
      matchTimer.current = setTimeout(() => loadMatches().catch(() => undefined), 800);
      setRooms((prev) => {
        if (!prev) return prev;
        if (!e.room) return prev.filter((r) => r.id !== e.roomId);
        const exists = prev.some((r) => r.id === e.roomId);
        return exists ? prev.map((r) => (r.id === e.roomId ? e.room! : r)) : [...prev, e.room].sort((a, b) => a.floor - b.floor || a.roomNumber.localeCompare(b.roomNumber));
      });
      setHostel((h) => h && { ...h, bedsAvailable: e.bedsAvailable });
      setPicking((p) => (p && p.id === e.roomId && e.room ? e.room : p));
      setFlash((f) => new Set(f).add(e.roomId));
      setTimeout(() => setFlash((f) => { const n = new Set(f); n.delete(e.roomId); return n; }), 1200);
    },
    onWindow: (e) =>
      setHostel((h) => h && { ...h, window: e.window.effectiveStatus === 'closed' ? null : { status: e.window.effectiveStatus, startAt: e.window.startAt, endAt: e.window.endAt } }),
  });

  async function confirm() {
    if (!picking) return;
    setBusy(true);
    setNotice(null);
    try {
      const allocation = await api<AllocationView>(`/rooms/${picking.id}/select`, { method: 'POST', body: { withGroup: groupSize > 1 && withGroup } });
      setMine(allocation);
      setNotice({
        tone: 'info',
        text: `Done! Room ${allocation.room.roomNumber} in ${allocation.hostel.name} is yours${groupSize > 1 && withGroup ? ', and your roommate group’s' : ''}.`,
      });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      setNotice({ tone: 'danger', text: (code && FRIENDLY[code]) || (e instanceof Error ? e.message : 'Booking failed') });
      if (code === 'WINDOW_CLOSED' || code === 'ALREADY_ALLOCATED') load().catch(() => undefined);
    } finally {
      setBusy(false);
      setPicking(null);
    }
  }

  if (error) {
    return (
      <Page>
        <PageHeader title="Hostel" back={{ href: '/dashboard', label: 'Dashboard' }} />
        <Alert>{error}</Alert>
      </Page>
    );
  }
  if (!hostel || !rooms) return <Spinner />;

  const open = hostel.window?.status === 'open';
  const canPick = isStudent && open && !mine;
  const floors = [...new Set(rooms.map((r) => r.floor))];

  return (
    <Page>
      <PageHeader
        back={{ href: '/dashboard', label: 'Dashboard' }}
        icon={<span className={`size-12 shrink-0 rounded-full ${HOSTEL_ACCENT[hostel.code] ?? 'bg-bmu-blue'}`} aria-hidden />}
        title={hostel.name}
        subtitle={
          <span aria-live="polite">
            {hostel.bedsAvailable} of {hostel.totalCapacity} beds free · {hostel.rooms} rooms
          </span>
        }
        actions={
          <>
            <LiveDot state={live} />
            <TourButton url={hostel.tourAssetUrl} title={hostel.name} />
            {user && !isStudent && (
              <ButtonLink href={`/manage/hostels/${hostel.id}`} variant="secondary" size="sm">
                Manage this hostel
              </ButtonLink>
            )}
          </>
        }
      />

      <div className="max-w-4xl space-y-3" aria-live="polite">
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        {isStudent && mine && (
          <Alert tone="info">
            Your room: <strong>{mine.room.roomNumber}</strong> in {mine.hostel.name} (floor {mine.room.floor}).
          </Alert>
        )}
        {isStudent && !mine && (
          <Alert tone={open ? 'info' : 'warning'}>
            {open
              ? `Selection is open until ${formatDateTime(hostel.window!.endAt)}. Tap a green or amber room to pick a bed.`
              : hostel.window
                ? `Room selection opens ${formatDateTime(hostel.window.startAt)}. Until then, tap any room to see it or look around in 360°.`
                : 'Room selection has not been scheduled yet; your warden will announce it. Meanwhile, tap any room to see it or look around in 360°.'}
          </Alert>
        )}
      </div>

      <ul className="mt-6 flex flex-wrap gap-4 text-xs text-ink-soft" aria-label="Legend">
        {Object.values(ROOM_STYLE).map((s) => (
          <li key={s.label} className="flex items-center gap-1.5">
            <span className={`size-3.5 rounded border ${s.tile}`} /> {s.label}
          </li>
        ))}
        {mine && (
          <li className="flex items-center gap-1.5">
            <span className="size-3.5 rounded border-2 border-primary" /> Your room
          </li>
        )}
      </ul>

      {isStudent && !mine && hasProfile === false && (
        <p className="mt-6 rounded-2xl bg-primary/[0.05] px-4 py-3 text-sm">
          <Link href="/roommates" className="font-semibold text-primary hover:underline">
            Fill in your roommate preferences
          </Link>{' '}
          to see which rooms have people you’d get on with.
        </p>
      )}
      {isStudent && !mine && (() => {
        const best = rooms
          // Only genuinely good fits (60%+, the same bar automatic matching uses).
          .filter((r) => (r.status === 'available' || r.status === 'partial') && (matches.get(r.id)?.score ?? 0) >= 60 && !matches.get(r.id)!.notAMatch)
          .sort((a, b) => matches.get(b.id)!.score! - matches.get(a.id)!.score!)
          .slice(0, 4);
        return (
          best.length > 0 && (
            <section className="mt-8" aria-label="Best matches for you">
              <h2 className="mb-3 text-sm font-semibold text-ink-soft">Best matches for you</h2>
              <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {best.map((r) => {
                  const m = matches.get(r.id)!;
                  return (
                    <li key={r.id}>
                      <button onClick={() => setPicking(r)} className="surface-card block w-full p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary">
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-lg font-bold">Room {r.roomNumber}</span>
                          <MatchBadge score={m.score} notAMatch={false} compact />
                        </span>
                        <span className="mt-1 block text-xs capitalize text-ink-soft">
                          Floor {r.floor} · {r.type} · {r.capacity - r.currentOccupancy} free
                        </span>
                        {m.reasons[0] && <span className={`mt-2 block truncate text-xs ${m.reasons[0].startsWith('Different') ? 'text-bmu-bark' : 'text-success'}`}>{m.reasons[0]}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )
        );
      })()}

      {floors.map((floor) => (
        <section key={floor} className="mt-8">
          <h2 className="mb-3 text-sm font-semibold text-ink-soft">Floor {floor}</h2>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 md:grid-cols-6 lg:grid-cols-8">
            {rooms
              .filter((r) => r.floor === floor)
              .map((r) => {
                const selectable = canPick && (r.status === 'available' || r.status === 'partial');
                const content = (
                  <>
                    <p className="flex items-center justify-between gap-1 font-bold">
                      {r.roomNumber}
                      {r.tourAssetUrl && (
                        <span className="rounded bg-bmu-blue/10 px-1 text-[10px] font-semibold text-bmu-blue" title="Has a 360° tour">
                          360°
                        </span>
                      )}
                    </p>
                    <p className="mb-2 flex items-center justify-between gap-1 text-xs capitalize text-ink-soft">
                      {r.type}
                      {matches.get(r.id) && <MatchBadge score={matches.get(r.id)!.score} notAMatch={matches.get(r.id)!.notAMatch} compact />}
                    </p>
                    {r.status === 'maintenance' ? <span className="text-xs">Closed</span> : <Beds room={r} />}
                  </>
                );
                const cls = `block w-full rounded-lg border p-2.5 text-left transition sm:p-3 ${ROOM_STYLE[r.status].tile} ${
                  mine?.room.id === r.id ? 'ring-2 ring-primary' : ''
                } ${flash.has(r.id) ? 'ring-2 ring-bmu-orange' : ''}`;
                return (
                  <li key={r.id}>
                    <button
                      className={`${cls} cursor-pointer hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary ${selectable ? '' : 'hover:translate-y-0'}`}
                      onClick={() => setPicking(r)}
                      aria-label={`Room ${r.roomNumber}, ${r.type}, ${ROOM_STYLE[r.status].label}${matches.get(r.id)?.notAMatch ? ', not a match' : matches.get(r.id)?.score != null ? `, ${matches.get(r.id)!.score}% match` : ''}${r.tourAssetUrl ? ', has a 360° view' : ''}`}
                    >
                      {content}
                    </button>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}

      {picking && (
        <RoomSheet
          room={picking}
          hostel={hostel}
          reason={blockedReason(picking, hostel, { isStudent, mine, open })}
          busy={busy}
          onClose={() => setPicking(null)}
          onConfirm={confirm}
          match={matches.get(picking.id) ?? null}
          hasProfile={isStudent ? hasProfile : null}
          groupSize={groupSize}
          withGroup={withGroup}
          setWithGroup={setWithGroup}
          onTour={() => {
            setTouring(picking);
            setPicking(null);
          }}
        />
      )}
      {touring?.tourAssetUrl && <TourModal url={touring.tourAssetUrl} title={`${hostel.name} · room ${touring.roomNumber}`} onClose={() => setTouring(null)} />}
    </Page>
  );
}

export default function HostelPage() {
  return (
    <AppShell>
      <RequireAuth>
        <HostelRooms />
      </RequireAuth>
    </AppShell>
  );
}
