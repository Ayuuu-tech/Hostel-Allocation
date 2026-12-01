'use client';

import { COMPLAINT_CATEGORIES, UPLOAD_LIMITS, type AllocationView, type ComplaintView } from '@haas/shared';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ComplaintRow } from '@/components/complaint-parts';
import { AppShell, CARD, EmptyState, Page, PageHeader, Section } from '@/components/layout';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Button, ButtonLink, Field, Select, Spinner, Textarea } from '@/components/ui';
import { api, apiForm } from '@/lib/api';
import { useUserLive } from '@/lib/live';

function NewComplaint({ onCreated }: { onCreated: (c: ComplaintView) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const photo = form.get('photo');
    if (photo instanceof File && photo.size === 0) form.delete('photo');
    if (photo instanceof File && photo.size > UPLOAD_LIMITS.photoMb * 1024 * 1024) return setError(`Photos must be ${UPLOAD_LIMITS.photoMb} MB or smaller`);
    setBusy(true);
    setError('');
    try {
      onCreated(await apiForm<ComplaintView>('/complaints', form));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={`${CARD} space-y-4 p-5 sm:p-6`}>
      <h2 className="text-lg font-bold">Raise a complaint</h2>
      {error && <Alert>{error}</Alert>}
      <Select label="Category" name="category" required defaultValue="">
        <option value="" disabled>
          What is it about?
        </option>
        {COMPLAINT_CATEGORIES.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </Select>
      <Field label="Subject" name="subject" required minLength={5} maxLength={120} placeholder="e.g. Bathroom tap leaking" />
      <Textarea label="Details" name="description" required minLength={10} maxLength={2000} rows={4} placeholder="What's wrong, where exactly, since when?" />
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">Photo (optional)</span>
        <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-canvas file:px-3 file:py-2 file:font-semibold file:text-ink hover:file:bg-line" />
        <span className="mt-1.5 block text-xs text-ink-soft">JPEG, PNG or WebP, up to {UPLOAD_LIMITS.photoMb} MB.</span>
      </label>
      <Button type="submit" disabled={busy}>
        {busy ? 'Submitting…' : 'Submit complaint'}
      </Button>
    </form>
  );
}

function Complaints() {
  const router = useRouter();
  const [items, setItems] = useState<ComplaintView[] | null>(null);
  const [room, setRoom] = useState<AllocationView | null | undefined>(undefined);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [c, a] = await Promise.all([api<ComplaintView[]>('/complaints/mine'), api<{ allocation: AllocationView | null }>('/allocations/me')]);
    setItems(c);
    setRoom(a.allocation);
  }, []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);
  useUserLive(true, () => load().catch(() => undefined));

  if (!items || room === undefined) return error ? <Page><Alert>{error}</Alert></Page> : <Spinner />;
  const open = items.filter((c) => c.status !== 'closed');
  const closed = items.filter((c) => c.status === 'closed');

  return (
    <Page>
      <PageHeader title="Complaints" subtitle="Report a problem in your hostel. Your warden replies here and you'll see every update." />
      <div className="grid gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div>
          {room ? (
            <NewComplaint onCreated={(c) => router.push(`/complaints/${c.id}`)} />
          ) : (
            <Alert tone="warning">
              You can raise complaints once you have a room.
              <ButtonLink href="/dashboard" size="sm" variant="secondary" className="ml-3">
                Find a room
              </ButtonLink>
            </Alert>
          )}
        </div>
        <div className="space-y-10">
          <Section title={`Open (${open.length})`}>
            {open.length ? <ul className="space-y-3">{open.map((c) => <ComplaintRow key={c.id} c={c} href={`/complaints/${c.id}`} />)}</ul> : <EmptyState>Nothing open. 🎉</EmptyState>}
          </Section>
          {closed.length > 0 && (
            <Section title={`Closed (${closed.length})`}>
              <ul className="space-y-3">{closed.map((c) => <ComplaintRow key={c.id} c={c} href={`/complaints/${c.id}`} />)}</ul>
            </Section>
          )}
        </div>
      </div>
    </Page>
  );
}

export default function ComplaintsRoute() {
  return (
    <AppShell>
      <RequireAuth roles={['student']}>
        <Complaints />
      </RequireAuth>
    </AppShell>
  );
}
