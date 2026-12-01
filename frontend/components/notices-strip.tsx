'use client';

import type { NoticeView } from '@haas/shared';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useUserLive } from '@/lib/live';
import { CARD } from './layout';

/** The newest notices on the dashboard: urgent and unread ones first. Nothing is shown when there are none. */
export function NoticesStrip() {
  const [notices, setNotices] = useState<NoticeView[]>([]);
  const load = useCallback(() => {
    api<NoticeView[]>('/notices')
      .then((all) => setNotices(all.filter((n) => !n.expiresAt || new Date(n.expiresAt) > new Date())))
      .catch(() => undefined);
  }, []);
  useEffect(load, [load]);
  useUserLive(true, load);

  if (!notices.length) return null;
  const rank = (n: NoticeView) => (n.urgent ? 0 : 2) + (n.read ? 1 : 0);
  const top = [...notices].sort((a, b) => rank(a) - rank(b)).slice(0, 2);
  const unread = notices.filter((n) => !n.read).length;

  return (
    <section aria-label="Notices" className="mb-8">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-ink-soft">
          Notices
          {unread > 0 && <span className="rounded-full bg-bmu-orange px-2 py-0.5 text-xs font-bold normal-case tracking-normal text-white">{unread} new</span>}
        </h2>
        <Link href="/notices" className="text-sm font-medium text-primary hover:underline">
          See all {notices.length}
        </Link>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {top.map((n) => (
          <Link key={n.id} href="/notices" className={`${CARD} relative block overflow-hidden p-4 transition hover:-translate-y-0.5 sm:p-5`}>
            {n.urgent && <span className="absolute inset-y-0 left-0 w-1 bg-danger" aria-hidden />}
            <p className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              {n.urgent && <span className="rounded-full bg-danger/10 px-2 py-0.5 text-danger">Urgent</span>}
              {!n.read && <span className="rounded-full bg-primary px-2 py-0.5 text-white">New</span>}
              <span className="font-medium text-ink-soft">
                {n.hostel?.name ?? 'All hostels'} · {formatDateTime(n.createdAt)}
              </span>
            </p>
            <p className="mt-2 font-semibold">{n.title}</p>
            <p className="mt-1 line-clamp-2 text-sm text-ink-soft">{n.body}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
