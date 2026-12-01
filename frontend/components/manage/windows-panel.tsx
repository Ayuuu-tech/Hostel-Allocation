'use client';

import type { AllocationWindowView } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatDateTime, toLocalInput } from '@/lib/format';
import { Alert, Button, Field, Spinner } from '../ui';
import { askConfirm } from '@/components/dialog';

const BADGE = {
  open: 'bg-bmu-mint/15 text-success',
  scheduled: 'bg-bmu-amber/20 text-bmu-bark',
  closed: 'bg-ink/10 text-ink-soft',
} as const;

export function WindowsPanel({ hostelId, onChange }: { hostelId: string; onChange: () => void }) {
  const [windows, setWindows] = useState<AllocationWindowView[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<AllocationWindowView[]>(`/manage/hostels/${hostelId}/windows`).then(setWindows), [hostelId]);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await run(() =>
      api(`/manage/hostels/${hostelId}/windows`, {
        method: 'POST',
        body: { startAt: new Date(String(f.get('startAt'))).toISOString(), endAt: new Date(String(f.get('endAt'))).toISOString() },
      }),
    );
  }

  if (!windows) return error ? <Alert>{error}</Alert> : <Spinner />;
  const live = windows.filter((w) => w.effectiveStatus !== 'closed');
  const now = new Date();

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
      <section className="space-y-4">
        {error && <Alert>{error}</Alert>}
        {live.length === 0 && <Alert tone="warning">No open or upcoming window. Students cannot pick rooms in this hostel.</Alert>}
        <ul className="divide-y divide-line surface-card">
          {windows.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <span className={`mr-3 inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${BADGE[w.effectiveStatus]}`}>
                  {w.effectiveStatus}
                </span>
                <span className="text-sm">
                  {formatDateTime(w.startAt)} → {formatDateTime(w.endAt)}
                </span>
              </div>
              {w.effectiveStatus !== 'closed' && (
                <div className="flex gap-2">
                  {w.effectiveStatus === 'scheduled' && (
                    <Button size="sm" disabled={busy} onClick={() => run(() => api(`/manage/hostels/${hostelId}/windows/${w.id}/open`, { method: 'POST' }))}>
                      Open now
                    </Button>
                  )}
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={async () =>
                      (await askConfirm(
                        w.effectiveStatus === 'open'
                          ? { title: 'Close room selection now?', message: 'Students will no longer be able to pick rooms.', confirmLabel: 'Close now', tone: 'danger' }
                          : { title: 'Cancel this scheduled window?', confirmLabel: 'Cancel window', cancelLabel: 'Keep it', tone: 'danger' },
                      )) && run(() => api(`/manage/hostels/${hostelId}/windows/${w.id}/close`, { method: 'POST' }))
                    }
                  >
                    {w.effectiveStatus === 'open' ? 'Close now' : 'Cancel'}
                  </Button>
                </div>
              )}
            </li>
          ))}
          {windows.length === 0 && <li className="px-4 py-6 text-center text-sm text-ink-soft">No windows yet.</li>}
        </ul>
      </section>

      <form onSubmit={create} className="h-fit space-y-4 surface-card p-5 sm:p-6 lg:sticky lg:top-24">
        <h3 className="text-base font-bold sm:text-lg">Schedule a window</h3>
        <p className="text-xs text-ink-soft">It opens and closes automatically at these times. You can also open it early or close it at any time.</p>
        <Field label="Opens" name="startAt" type="datetime-local" required defaultValue={toLocalInput(new Date(now.getTime() + 60 * 60_000))} />
        <Field label="Closes" name="endAt" type="datetime-local" required defaultValue={toLocalInput(new Date(now.getTime() + 49 * 60 * 60_000))} />
        <Button type="submit" disabled={busy} className="w-full">
          Schedule
        </Button>
      </form>
    </div>
  );
}
