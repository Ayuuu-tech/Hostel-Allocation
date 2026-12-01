'use client';

import { LIVE_NAMESPACE, type ClientToServerEvents, type RoomUpdatedEvent, type ServerToClientEvents, type SwapUpdatedEvent, type WindowUpdatedEvent } from '@haas/shared';
import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL, getAccessToken, refreshSession } from './api';

type LiveSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
export type LiveState = 'connecting' | 'live' | 'offline';

/**
 * When the server refuses the socket (usually an expired access token), refresh the token and
 * try again, but at most once every 30 s. A socket the server keeps refusing must not loop:
 * that would flood /auth/refresh until the rate limit signs the user out.
 */
function retryWithFreshToken(socket: LiveSocket, onRefused?: () => void) {
  let lastTry = 0;
  socket.on('connect_error', async () => {
    onRefused?.();
    if (Date.now() - lastTry < 30_000) return;
    lastTry = Date.now();
    if (await refreshSession()) socket.connect();
  });
}

/**
 * Subscribes to live updates for one hostel. The server re-checks access on subscribe, so a
 * student can only follow hostels they are allowed to see. Reconnects automatically, refreshing
 * the access token first if the socket was refused.
 */
export function useHostelLive(
  hostelId: string | undefined,
  handlers: { onRoom?: (e: RoomUpdatedEvent) => void; onWindow?: (e: WindowUpdatedEvent) => void },
): LiveState {
  const [state, setState] = useState<LiveState>('connecting');
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (!hostelId) return;
    const socket: LiveSocket = io(`${API_URL}${LIVE_NAMESPACE}`, {
      auth: (cb) => cb({ token: getAccessToken() }),
      transports: ['websocket'],
    });
    const subscribe = () =>
      socket.emit('hostel:subscribe', hostelId, (ack) => setState(ack.ok ? 'live' : 'offline'));

    socket.on('connect', subscribe);
    socket.on('disconnect', () => setState('offline'));
    retryWithFreshToken(socket, () => setState('offline'));
    socket.on('room:updated', (e) => ref.current.onRoom?.(e));
    socket.on('window:updated', (e) => ref.current.onWindow?.(e));
    return () => {
      socket.disconnect();
    };
  }, [hostelId]);

  return state;
}

/**
 * Personal live events for the signed-in user (their swap requests; admins get every swap).
 * Also re-runs `onSwap` when the tab regains focus, so a page left open never shows stale data.
 */
export function useUserLive(enabled: boolean, onSwap: (e: SwapUpdatedEvent | null) => void) {
  const ref = useRef(onSwap);
  ref.current = onSwap;

  useEffect(() => {
    if (!enabled) return;
    const socket: LiveSocket = io(`${API_URL}${LIVE_NAMESPACE}`, {
      auth: (cb) => cb({ token: getAccessToken() }),
      transports: ['websocket'],
    });
    socket.on('swap:updated', (e) => ref.current(e));
    socket.on('allocation:updated', () => ref.current(null)); // e.g. placed by a preference run
    socket.on('complaint:updated', () => ref.current(null)); // a reply or status change on a ticket
    socket.on('roommate:updated', () => ref.current(null)); // a roommate request or group change
    socket.on('notice:updated', () => ref.current(null)); // a notice was posted or removed
    socket.on('leave:updated', () => ref.current(null)); // a leave request was decided or a pass was used
    retryWithFreshToken(socket);
    const onFocus = () => document.visibilityState === 'visible' && ref.current(null);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      socket.disconnect();
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [enabled]);
}

export function LiveDot({ state }: { state: LiveState }) {
  const style = { live: 'bg-success', connecting: 'bg-bmu-amber', offline: 'bg-ink-soft' }[state];
  const label = { live: 'Live', connecting: 'Connecting…', offline: 'Offline, refresh for latest' }[state];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-soft">
      <span className={`size-2 rounded-full ${style} ${state === 'live' ? 'animate-pulse' : ''}`} aria-hidden />
      {label}
    </span>
  );
}
