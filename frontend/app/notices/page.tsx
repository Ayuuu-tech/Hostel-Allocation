'use client';

import type { HostelSummary, NoticeView } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { askConfirm } from '@/components/dialog';
import { AppShell, CARD, EmptyState, Page, PageHeader } from '@/components/layout';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Button, Field, Select, Spinner, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDateTime, toLocalInput } from '@/lib/format';
import { useUserLive } from '@/lib/live';

const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function Compose({ hostels, editing, onDone, onCancel }: { hostels: HostelSummary[]; editing: NoticeView | null; onDone: () => void; onCancel: () => void }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isAdmin = user?.role === 'admin';

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const expires = String(f.get('expiresAt') ?? '');
    const hostelId = String(f.get('hostelId') ?? '');
    setBusy(true);
    setError('');
    try {
      await api(editing ? `/notices/${editing.id}` : '/notices', {
        method: editing ? 'PUT' : 'POST',
        body: {
          title: f.get('title'),
          body: f.get('body'),
          ...(hostelId && { hostelId }),
          pinned: f.get('pinned') === 'on',
          urgent: f.get('urgent') === 'on',
          ...(expires && { expiresAt: new Date(expires).toISOString() }),
          ...(!editing && f.get('email') === 'on' && { email: true }),
        },
      });
      form.reset();
      onDone();
    } catch (err) {
      setError(errorText(err, 'Could not post the notice'));
    }
    setBusy(false);
  }

  return (
    <form key={editing?.id ?? 'new'} onSubmit={submit} className={`${CARD} space-y-4 p-5 sm:p-6`}>
      <h2 className="text-lg font-bold">{editing ? 'Edit notice' : 'Post a notice'}</h2>
      {error && <Alert>{error}</Alert>}
      <Field label="Title" name="title" required minLength={3} maxLength={120} defaultValue={editing?.title} placeholder="Water supply off 2–4 pm" />
      <Textarea label="Notice" name="body" required minLength={5} maxLength={4000} rows={5} defaultValue={editing?.body} placeholder="What students need to know, and what they should do." />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Who is it for?" name="hostelId" defaultValue={editing?.hostel?.id ?? (isAdmin ? '' : hostels[0]?.id)} required={!isAdmin}>
          {isAdmin && <option value="">Every hostel</option>}
          {hostels.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </Select>
        <Field label="Hide after (optional)" name="expiresAt" type="datetime-local" defaultValue={editing?.expiresAt ? toLocalInput(new Date(editing.expiresAt)) : ''} />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="urgent" defaultChecked={editing?.urgent} className="size-4 accent-[var(--color-primary)]" /> Urgent
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="pinned" defaultChecked={editing?.pinned} className="size-4 accent-[var(--color-primary)]" /> Pin to the top
        </label>
        {!editing && (
          <label className="flex items-center gap-2">
            <input type="checkbox" name="email" className="size-4 accent-[var(--color-primary)]" /> Also email the students
          </label>
        )}
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : editing ? 'Save changes' : 'Post notice'}
        </Button>
        {editing && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

export function NoticeCard({ n, actions }: { n: NoticeView; actions?: React.ReactNode }) {
  const expired = n.expiresAt !== null && new Date(n.expiresAt) < new Date();
  return (
    <article className={`${CARD} relative overflow-hidden p-5 sm:p-6 ${n.urgent ? 'ring-1 ring-danger/25' : ''}`}>
      {n.urgent && <span className="absolute inset-y-0 left-0 w-1 bg-danger" aria-hidden />}
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
        {n.urgent && <span className="rounded-full bg-danger/10 px-2.5 py-0.5 text-danger">Urgent</span>}
        {n.pinned && <span className="rounded-full bg-bmu-amber/20 px-2.5 py-0.5 text-bmu-bark">Pinned</span>}
        <span className="rounded-full bg-ink/[0.06] px-2.5 py-0.5 text-ink-soft">{n.hostel?.name ?? 'All hostels'}</span>
        {!n.read && <span className="rounded-full bg-primary px-2.5 py-0.5 text-white">New</span>}
        {expired && <span className="rounded-full bg-ink/10 px-2.5 py-0.5 text-ink-soft">Hidden from students</span>}
      </div>
      <h3 className="mt-3 text-lg font-bold tracking-tight">{n.title}</h3>
      <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-ink/90">{n.body}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
        <span>
          {n.author.name} · {formatDateTime(n.createdAt)}
          {n.readCount !== undefined && ` · read by ${n.readCount}`}
        </span>
        {actions}
      </div>
    </article>
  );
}

function NoticesPage() {
  const { user } = useAuth();
  const staff = user?.role !== 'student';
  const [notices, setNotices] = useState<NoticeView[] | null>(null);
  const [hostels, setHostels] = useState<HostelSummary[]>([]);
  const [editing, setEditing] = useState<NoticeView | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(
    () =>
      api<NoticeView[]>('/notices')
        .then(setNotices)
        .catch((e) => setError(errorText(e, 'Could not load notices'))),
    [],
  );
  useEffect(() => {
    // Show what was unread first, then mark it read so the badge in the menu clears.
    load().then(() => api('/notices/read', { method: 'POST' }).catch(() => undefined));
    if (staff) api<HostelSummary[]>('/hostels').then(setHostels).catch(() => undefined);
  }, [load, staff]);
  useUserLive(true, () => {
    load();
  });

  async function remove(n: NoticeView) {
    if (!(await askConfirm({ title: 'Delete this notice?', message: `"${n.title}" will disappear for everyone.`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      await api(`/notices/${n.id}`, { method: 'DELETE' });
      load();
    } catch (e) {
      setError(errorText(e, 'Could not delete'));
    }
  }

  if (!notices && !error) return <Spinner />;
  const list = (
    <div className="space-y-4">
      {notices?.length ? (
        notices.map((n) => (
          <NoticeCard
            key={n.id}
            n={n}
            actions={
              n.canEdit && (
                <span className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setEditing(n);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  >
                    Edit
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => remove(n)}>
                    Delete
                  </Button>
                </span>
              )
            }
          />
        ))
      ) : (
        <EmptyState>{staff ? 'No notices yet. Post the first one.' : 'No notices right now. New ones from your warden show up here.'}</EmptyState>
      )}
    </div>
  );

  return (
    <Page>
      <PageHeader title="Notices" subtitle={staff ? 'Tell the students in your hostels what they need to know. They see it instantly.' : 'Announcements from your warden and the hostel office.'} />
      {error && (
        <div className="mb-6">
          <Alert>{error}</Alert>
        </div>
      )}
      {staff ? (
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <Compose
            hostels={hostels}
            editing={editing}
            onCancel={() => setEditing(null)}
            onDone={() => {
              setEditing(null);
              load();
            }}
          />
          {list}
        </div>
      ) : (
        <div className="mx-auto max-w-3xl">{list}</div>
      )}
    </Page>
  );
}

export default function NoticesRoute() {
  return (
    <AppShell>
      <RequireAuth>
        <NoticesPage />
      </RequireAuth>
    </AppShell>
  );
}
