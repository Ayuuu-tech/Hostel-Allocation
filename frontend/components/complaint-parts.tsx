'use client';

import { COMPLAINT_CATEGORIES, COMPLAINT_STATUS_LABEL, type ComplaintStatus, type ComplaintView } from '@haas/shared';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { CARD, EmptyState, Section } from './layout';
import { Alert, Button, Textarea } from './ui';

const STYLE: Record<ComplaintStatus, string> = {
  open: 'bg-bmu-sky/15 text-bmu-blue',
  in_progress: 'bg-bmu-amber/20 text-bmu-bark',
  resolved: 'bg-bmu-mint/15 text-success',
  reopened: 'bg-bmu-flame/10 text-danger',
  closed: 'bg-ink/10 text-ink-soft',
};

export const categoryLabel = (v: string) => COMPLAINT_CATEGORIES.find((c) => c.value === v)?.label ?? v;

export function ComplaintBadge({ status }: { status: ComplaintStatus }) {
  return <span className={`inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${STYLE[status]}`}>{COMPLAINT_STATUS_LABEL[status]}</span>;
}

/** One ticket in a list. */
export function ComplaintRow({ c, href, showStudent }: { c: ComplaintView; href: string; showStudent?: boolean }) {
  return (
    <li>
      <Link href={href} className={`${CARD} block p-4 transition hover:border-primary/40 hover:shadow-md sm:p-5`}>
        <div className="flex items-start justify-between gap-3">
          <p className="font-semibold leading-snug">{c.subject}</p>
          <ComplaintBadge status={c.status} />
        </div>
        <p className="mt-1 text-sm text-ink-soft">
          {categoryLabel(c.category)} · {c.hostel.name}
          {c.roomNumber && ` · room ${c.roomNumber}`}
          {showStudent && ` · ${c.student.name}`}
        </p>
        <p className="mt-1 text-xs text-ink-soft">Updated {formatDateTime(c.updatedAt)}</p>
      </Link>
    </li>
  );
}

const ACTION_LABEL: Record<ComplaintStatus, string> = {
  open: 'Reopen',
  in_progress: 'Start work',
  resolved: 'Mark resolved',
  reopened: 'Not fixed: reopen',
  closed: 'Close',
};

/**
 * Ticket detail: description, photo, the thread of replies and status changes, a reply box and
 * the status actions the viewer is allowed (computed by the API).
 */
export function ComplaintDetail({ c, apiBase, onChange, studentView }: { c: ComplaintView; apiBase: string; onChange: (c: ComplaintView) => void; studentView: boolean }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send(path: 'comments' | 'status', body: object) {
    setBusy(true);
    setError('');
    try {
      onChange(await api<ComplaintView>(`${apiBase}/${c.id}/${path}`, { method: 'POST', body }));
      setMessage('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  const closed = c.status === 'closed';
  return (
    <div className="grid gap-x-8 gap-y-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div className="space-y-8">
        <div className={`${CARD} p-5 sm:p-6`}>
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
            <ComplaintBadge status={c.status} />
            <span>{categoryLabel(c.category)}</span>·<span>{formatDateTime(c.createdAt)}</span>
          </div>
          <p className="mt-4 whitespace-pre-wrap">{c.description}</p>
          {c.photoUrl && (
            <a href={c.photoUrl} target="_blank" rel="noreferrer" className="mt-4 block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={c.photoUrl} alt="Photo attached to the complaint" className="max-h-80 rounded-lg border border-line object-contain" />
            </a>
          )}
        </div>

        <Section title="Updates">
          {!c.updates?.length ? (
            <EmptyState>No updates yet. {studentView ? 'Your warden will reply here.' : 'Reply or change the status to update the student.'}</EmptyState>
          ) : (
            <ol className="space-y-3">
              {c.updates.map((u) => {
                const mine = studentView ? u.author.role === 'student' : u.author.role !== 'student';
                return (
                  <li key={u.id} className={`rounded-xl border p-4 ${mine ? 'border-primary/20 bg-primary/5' : 'border-line bg-surface'}`}>
                    <p className="text-xs text-ink-soft">
                      <span className="font-semibold text-ink">{u.author.name}</span> ({u.author.role}) · {formatDateTime(u.createdAt)}
                    </p>
                    {u.toStatus && (
                      <p className="mt-1 text-sm">
                        Status: {u.fromStatus && `${COMPLAINT_STATUS_LABEL[u.fromStatus]} → `}
                        <strong>{COMPLAINT_STATUS_LABEL[u.toStatus]}</strong>
                      </p>
                    )}
                    {u.message && <p className="mt-1 whitespace-pre-wrap text-sm">{u.message}</p>}
                  </li>
                );
              })}
            </ol>
          )}
        </Section>
      </div>

      <div className="space-y-6 lg:sticky lg:top-24 lg:self-start">
        <div className={`${CARD} space-y-3 p-5 sm:p-6`}>
          <h2 className="text-lg font-bold">{studentView ? 'Your ticket' : 'Student'}</h2>
          <p className="text-sm">
            {c.student.name} {c.student.rollNo && <span className="text-ink-soft">· {c.student.rollNo}</span>}
            <br />
            <span className="text-ink-soft">
              {c.hostel.name}
              {c.roomNumber && ` · room ${c.roomNumber}`}
            </span>
          </p>
        </div>

        {error && <Alert>{error}</Alert>}

        {!closed && (
          <div className={`${CARD} space-y-3 p-5 sm:p-6`}>
            <Textarea label={studentView ? 'Add a reply' : 'Reply to the student'} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} placeholder="Write a message…" />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy || !message.trim()} onClick={() => send('comments', { message })}>
                Send reply
              </Button>
              {c.allowedTransitions.map((s) => (
                <Button key={s} size="sm" variant={s === 'closed' || s === 'reopened' ? 'danger' : 'secondary'} disabled={busy} onClick={() => send('status', { status: s, ...(message.trim() && { message }) })}>
                  {ACTION_LABEL[s]}
                </Button>
              ))}
            </div>
            {c.allowedTransitions.length > 0 && <p className="text-xs text-ink-soft">Anything typed above is sent along with a status change.</p>}
            {studentView && c.status === 'resolved' && <Alert tone="info">Your warden marked this resolved. Close it if it&apos;s fixed, or reopen it if not.</Alert>}
          </div>
        )}
        {closed && <Alert tone="info">This complaint is closed.</Alert>}
      </div>
    </div>
  );
}
