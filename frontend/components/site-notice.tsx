'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { CONTAINER } from '@/lib/container';

/** The one-line banner an admin sets in Settings. Closing it hides that text for this browser tab. */
export function SiteNotice() {
  const [text, setText] = useState('');
  const [closed, setClosed] = useState('');

  useEffect(() => {
    setClosed(sessionStorage.getItem('haas-notice-closed') ?? '');
    api<{ siteNotice: string }>('/site-notice')
      .then((r) => setText(r.siteNotice))
      .catch(() => undefined);
  }, []);

  if (!text || text === closed) return null;
  return (
    <div role="status" className="border-b border-bmu-amber/30 bg-[#fff6dc] text-bmu-bark">
      <div className={`${CONTAINER} flex items-center justify-between gap-3 py-2 text-sm font-medium`}>
        <span className="min-w-0">{text}</span>
        <button
          onClick={() => {
            sessionStorage.setItem('haas-notice-closed', text);
            setClosed(text);
          }}
          aria-label="Hide this message"
          className="shrink-0 rounded-full p-1 transition-colors hover:bg-bmu-bark/10"
        >
          <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M5 5l10 10M15 5L5 15" />
          </svg>
        </button>
      </div>
    </div>
  );
}
