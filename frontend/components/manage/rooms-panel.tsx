'use client';

import { ROOM_TYPES, type RoomType, type RoomView } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Alert, Button, Field, Select, Spinner } from '../ui';
import { askConfirm, askPrompt } from '@/components/dialog';

const STATUS_TEXT = { available: 'Available', partial: 'Partly filled', full: 'Full', maintenance: 'Maintenance' } as const;
const STATUS_DOT = { available: 'bg-success', partial: 'bg-bmu-amber', full: 'bg-ink-soft', maintenance: 'bg-danger' } as const;

export function RoomsPanel({ hostelId, onChange }: { hostelId: string; onChange: () => void }) {
  const [rooms, setRooms] = useState<RoomView[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => api<RoomView[]>(`/hostels/${hostelId}/rooms`).then(setRooms), [hostelId]);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  async function run(id: string, fn: () => Promise<unknown>) {
    setBusyId(id);
    setError('');
    try {
      await fn();
      await load();
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusyId(null);
    }
  }

  async function toggleMaintenance(r: RoomView) {
    const on = r.status !== 'maintenance';
    const reason = on
      ? await askPrompt({
          title: `Flag room ${r.roomNumber} for maintenance?`,
          message: r.currentOccupancy
            ? `Its ${r.currentOccupancy} resident(s) stay, but no new students can book it.`
            : 'No students can book it until you mark it available again.',
          label: 'Reason (optional)',
          placeholder: 'e.g. Leaking ceiling',
          confirmLabel: 'Flag room',
        })
      : '';
    if (reason === null) return;
    run(r.id, () => api(`/manage/rooms/${r.id}/maintenance`, { method: 'PATCH', body: { maintenance: on, ...(reason && { reason }) } }));
  }

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    await run('new', () =>
      api(`/manage/hostels/${hostelId}/rooms`, {
        method: 'POST',
        body: { floor: Number(f.get('floor')), roomNumber: f.get('roomNumber'), type: f.get('type') },
      }),
    );
    form.reset();
  }

  if (!rooms) return error ? <Alert>{error}</Alert> : <Spinner />;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
      <section>
        {error && (
          <div className="mb-4">
            <Alert>{error}</Alert>
          </div>
        )}
        <ul className="space-y-2 md:hidden">
          {rooms.map((r) => (
            <li key={r.id} className="surface-card p-3">
              <div className="flex items-center justify-between gap-3">
                <p>
                  <span className="font-semibold">{r.roomNumber}</span>
                  <span className="ml-2 text-xs text-ink-soft">Floor {r.floor}</span>
                </p>
                <span className="inline-flex items-center gap-1.5 text-sm">
                  <span className={`size-2 rounded-full ${STATUS_DOT[r.status]}`} aria-hidden />
                  {STATUS_TEXT[r.status]}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select
                  aria-label={`Type of room ${r.roomNumber}`}
                  value={r.type}
                  disabled={busyId === r.id}
                  onChange={(e) => run(r.id, () => api(`/manage/rooms/${r.id}`, { method: 'PATCH', body: { type: e.target.value as RoomType } }))}
                  className="rounded-md border border-line bg-surface px-2 py-1 text-sm capitalize"
                >
                  {ROOM_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <span className="text-sm tabular-nums text-ink-soft">
                  {r.currentOccupancy}/{r.capacity} beds
                </span>
                <span className="ml-auto flex gap-2">
                  <Button variant={r.status === 'maintenance' ? 'secondary' : 'danger'} size="sm" disabled={busyId === r.id} onClick={() => toggleMaintenance(r)}>
                    {r.status === 'maintenance' ? 'Reopen' : 'Maintenance'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busyId === r.id || r.currentOccupancy > 0}
                    onClick={async () => (await askConfirm({ title: `Delete room ${r.roomNumber}?`, message: 'This cannot be undone.', confirmLabel: 'Delete', tone: 'danger' })) && run(r.id, () => api(`/manage/rooms/${r.id}`, { method: 'DELETE' }))}
                  >
                    Delete
                  </Button>
                </span>
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto surface-card md:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-canvas text-xs text-ink-soft">
              <tr>
                <th className="px-4 py-3 font-semibold">Room</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Beds taken</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rooms.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2.5">
                    <span className="font-semibold">{r.roomNumber}</span>
                    <span className="ml-2 text-xs text-ink-soft">Floor {r.floor}</span>
                  </td>
                  <td className="px-4 py-2.5">
                    <select
                      aria-label={`Type of room ${r.roomNumber}`}
                      value={r.type}
                      disabled={busyId === r.id}
                      onChange={(e) => run(r.id, () => api(`/manage/rooms/${r.id}`, { method: 'PATCH', body: { type: e.target.value as RoomType } }))}
                      className="rounded-md border border-line bg-surface px-2 py-1 text-sm capitalize"
                    >
                      {ROOM_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-2.5 tabular-nums">
                    {r.currentOccupancy} / {r.capacity}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="inline-flex items-center gap-1.5">
                      <span className={`size-2 rounded-full ${STATUS_DOT[r.status]}`} aria-hidden />
                      {STATUS_TEXT[r.status]}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-2">
                      <Button variant={r.status === 'maintenance' ? 'secondary' : 'danger'} size="sm" disabled={busyId === r.id} onClick={() => toggleMaintenance(r)}>
                        {r.status === 'maintenance' ? 'Reopen' : 'Maintenance'}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busyId === r.id || r.currentOccupancy > 0}
                        title={r.currentOccupancy > 0 ? 'Occupied rooms cannot be deleted' : undefined}
                        onClick={async () => (await askConfirm({ title: `Delete room ${r.roomNumber}?`, message: 'This cannot be undone.', confirmLabel: 'Delete', tone: 'danger' })) && run(r.id, () => api(`/manage/rooms/${r.id}`, { method: 'DELETE' }))}
                      >
                        Delete
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <form onSubmit={add} className="h-fit space-y-4 surface-card p-5 sm:p-6 lg:sticky lg:top-24">
        <h3 className="text-base font-bold sm:text-lg">Add a room</h3>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Floor" name="floor" type="number" min={0} max={50} required />
          <Field label="Room no." name="roomNumber" required placeholder="109" />
        </div>
        <Select label="Type" name="type" defaultValue="double">
          {ROOM_TYPES.map((t) => (
            <option key={t} value={t}>
              {t[0].toUpperCase() + t.slice(1)}
            </option>
          ))}
        </Select>
        <Button type="submit" disabled={busyId === 'new'} className="w-full">
          Add room
        </Button>
      </form>
    </div>
  );
}
