'use client';

import { useEffect, useRef, useState } from 'react';

// A made-up floor for the preview: room number and number of beds.
const ROOMS = [
  ['201', 2], ['202', 2], ['203', 3], ['204', 2], ['205', 1], ['206', 2], ['207', 3], ['208', 2],
  ['209', 1], ['210', 2], ['211', 2], ['212', 3], ['213', 2], ['214', 1], ['215', 2], ['216', 2],
] as const;
const TOTAL = ROOMS.reduce((n, [, beds]) => n + beds, 0);

/**
 * Preview of the live room map: beds fill one by one, and now and then a second student loses
 * the race for a room, which is the real "this room just got taken" message.
 * Runs only while on screen; with reduced motion it shows a still, half-full floor.
 */
export function LiveFloor() {
  const [taken, setTaken] = useState<number[]>(() => ROOMS.map(() => 0));
  const [toast, setToast] = useState<string | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const filled = taken.reduce((a, b) => a + b, 0);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTaken(ROOMS.map(([, beds], i) => (i % 3 === 0 ? beds : i % 2)));
      return;
    }
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = () =>
      setTaken((cur) => {
        const open = cur.flatMap((t, i) => (t < ROOMS[i][1] ? [i] : []));
        if (!open.length) return ROOMS.map(() => 0); // floor full: start the next round
        const i = open[Math.floor(Math.random() * open.length)];
        const next = [...cur];
        next[i] += 1;
        setFlash(i);
        if (next[i] === ROOMS[i][1] && Math.random() < 0.45) {
          setToast(`Room ${ROOMS[i][0]}: "Sorry, this room just got taken. Please pick another."`);
          setTimeout(() => setToast(null), 2200);
        }
        return next;
      });
    const io = new IntersectionObserver(([e]) => {
      clearInterval(timer);
      if (e.isIntersecting) timer = setInterval(tick, 700);
    });
    if (box.current) io.observe(box.current);
    return () => {
      io.disconnect();
      clearInterval(timer);
    };
  }, []);

  return (
    <div ref={box} className="relative rounded-2xl border border-line bg-surface p-4 shadow-[0_30px_60px_-30px_rgb(22_32_58/0.35)] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">Bhagat Singh Hostel · Floor 2</p>
          <p className="text-xs text-ink-soft">Preview of the room map during selection</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full bg-success/10 px-3 py-1 text-xs font-semibold text-success">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
            <span className="relative inline-flex size-2 rounded-full bg-success" />
          </span>
          Live
        </span>
      </div>

      <ul className="mt-5 grid grid-cols-4 gap-2 sm:gap-3" aria-label="Rooms on this floor">
        {ROOMS.map(([no, beds], i) => {
          const full = taken[i] === beds;
          return (
            <li
              key={no}
              className={`rounded-lg border p-2 transition-all duration-500 sm:p-2.5 ${
                full ? 'border-bmu-orange/30 bg-bmu-orange/8' : 'border-line bg-canvas'
              } ${flash === i ? 'scale-[1.04] ring-2 ring-bmu-amber/60' : ''}`}
            >
              <p className={`text-xs font-bold sm:text-sm ${full ? 'text-bmu-flame' : 'text-ink'}`}>{no}</p>
              <div className="mt-1.5 flex gap-1" aria-label={`${beds - taken[i]} of ${beds} beds free`}>
                {Array.from({ length: beds }, (_, b) => (
                  <span key={b} className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${b < taken[i] ? 'bg-bmu-orange' : 'bg-bmu-mint'}`} />
                ))}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-5 flex items-center justify-between text-sm">
        <span className="text-ink-soft">
          <span className="font-bold tabular-nums text-ink">{TOTAL - filled}</span> of {TOTAL} beds free
        </span>
        <span className="flex items-center gap-3 text-xs text-ink-soft">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-4 rounded-full bg-bmu-mint" /> Free
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-4 rounded-full bg-bmu-orange" /> Taken
          </span>
        </span>
      </div>

      <div
        role="status"
        className={`pointer-events-none absolute inset-x-4 -bottom-5 rounded-lg bg-band px-4 py-2.5 text-xs text-white shadow-lg transition-all duration-300 sm:inset-x-auto sm:right-6 sm:max-w-sm ${
          toast ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
        }`}
      >
        {toast}
      </div>
    </div>
  );
}
