'use client';

import { useEffect, useState } from 'react';
import { API_URL } from '@/lib/api';

type State = 'checking' | 'up' | 'down';

const LABEL: Record<State, string> = { checking: 'Connecting…', up: 'System online', down: 'API offline' };
const DOT: Record<State, string> = { checking: 'bg-bmu-amber', up: 'bg-bmu-mint', down: 'bg-bmu-flame' };

export function ApiStatus() {
  const [state, setState] = useState<State>('checking');

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`${API_URL}/api/health`, { signal: ctrl.signal })
      .then((r) => setState(r.ok ? 'up' : 'down'))
      .catch(() => !ctrl.signal.aborted && setState('down'));
    return () => ctrl.abort();
  }, []);

  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/90">
      <span className={`size-2 rounded-full ${DOT[state]}`} aria-hidden />
      {LABEL[state]}
    </span>
  );
}
