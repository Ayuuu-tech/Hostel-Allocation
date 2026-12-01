'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useUserLive } from '@/lib/live';
import { ActionCard } from './action-card';

/** Swap requests this staff member can decide. Updates live. */
export function PendingSwapsCard() {
  const [count, setCount] = useState<number | null>(null);
  const load = useCallback(
    () =>
      api<{ total: number }>('/manage/swaps?status=pending&actionable=true&pageSize=1')
        .then((r) => setCount(r.total))
        .catch(() => undefined),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  useUserLive(true, load);

  return (
    <ActionCard
      title="Swap requests"
      text={count === null ? 'Loading…' : count === 0 ? 'Nothing waiting for your decision.' : `${count} waiting for your decision.`}
      href="/manage/swaps"
      cta="Review requests"
      accent="border-t-bmu-orange"
      primary={!!count}
    />
  );
}
