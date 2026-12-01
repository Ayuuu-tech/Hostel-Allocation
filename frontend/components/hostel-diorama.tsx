'use client';

import { HOSTELS } from '@haas/shared';
import { useState } from 'react';
import styles from './hostel-diorama.module.css';

/** Logo colour per hostel, as raw values for the 3D faces (same mapping as lib/hostel-style). */
const ROOF: Record<string, string> = {
  BSH: 'var(--color-bmu-orange)',
  RTH: 'var(--color-bmu-blue)',
  APTA: 'var(--color-bmu-teal)',
  APTB: 'var(--color-bmu-sky)',
  MAITRI: 'var(--color-bmu-olive)',
  GARGI: 'var(--color-bmu-plum)',
  KCH: 'var(--color-bmu-amber)',
  APJ: 'var(--color-bmu-mint)',
};

// Footprint on the 380px plinth: x, y, width, depth, height (px). Boys' hostels on one side of the path, girls' on the other.
const LAYOUT: Record<string, [number, number, number, number, number]> = {
  BSH: [34, 36, 74, 46, 170],
  RTH: [124, 36, 50, 62, 150],
  MAITRI: [34, 104, 58, 58, 110],
  APTA: [222, 36, 62, 58, 78],
  APTB: [296, 44, 50, 50, 64],
  GARGI: [34, 226, 66, 58, 140],
  KCH: [118, 236, 50, 50, 96],
  APJ: [222, 222, 92, 64, 160],
};

function Tower({ code, state, index }: { code: string; state: 'idle' | 'active' | 'muted'; index: number }) {
  const [x, y, w, d, h] = LAYOUT[code]!;
  const vars = {
    left: x,
    top: y,
    width: w,
    height: d,
    '--h': `${h}px`,
    '--d': `${d}px`,
    '--accent': ROOF[code],
    // Dusk mode: each tower lights a different set of windows and twinkles at its own pace.
    '--lit': `${(index % 3) * 13}px`,
    '--twinkle': `${3.5 + (index % 4) * 1.3}s`,
  } as React.CSSProperties;
  return (
    <div className={styles.tower} style={vars} data-state={state}>
      <div className={`${styles.face} ${styles.wide} ${styles.back}`} />
      <div className={`${styles.face} ${styles.deep} ${styles.left}`} />
      <div className={`${styles.face} ${styles.deep} ${styles.right}`} />
      <div className={`${styles.face} ${styles.wide} ${styles.front}`} />
      <div className={`${styles.face} ${styles.top}`} />
    </div>
  );
}

/**
 * Hero model of BMU's eight hostels. Hovering or focusing a hostel in the list lifts its tower;
 * the model pauses its turn and tilts toward the pointer while it's over it.
 * `night` renders it at dusk with lit windows, for a dark background.
 */
export function HostelDiorama({ night = false }: { night?: boolean }) {
  const [active, setActive] = useState<string | null>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const stateOf = (code: string) => (active === null ? 'idle' : active === code ? 'active' : 'muted');

  return (
    <div>
      <div
        className={`${styles.stage} ${night ? styles.night : ''}`}
        aria-hidden
        style={{ '--tx': `${tilt.x}deg`, '--ty': `${tilt.y}deg` } as React.CSSProperties}
        onPointerMove={(e) => {
          if (e.pointerType !== 'mouse') return;
          const r = e.currentTarget.getBoundingClientRect();
          setTilt({ x: ((e.clientY - r.top) / r.height - 0.5) * -10, y: ((e.clientX - r.left) / r.width - 0.5) * 12 });
        }}
        onPointerLeave={() => setTilt({ x: 0, y: 0 })}
      >
        <div className={styles.scale}>
          <div className={styles.plinth}>
            {HOSTELS.map((h, i) => (
              <Tower key={h.code} code={h.code} state={stateOf(h.code)} index={i} />
            ))}
          </div>
        </div>
      </div>
      <ul className="mx-auto grid max-w-3xl grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4" aria-label="BMU hostels">
        {HOSTELS.map((h) => (
          <li key={h.code}>
            <button
              type="button"
              onMouseEnter={() => setActive(h.code)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(h.code)}
              onBlur={() => setActive(null)}
              onClick={() => setActive((a) => (a === h.code ? null : h.code))}
              aria-pressed={active === h.code}
              className={`flex w-full items-start gap-2 rounded-md leading-snug px-2 py-1.5 text-left text-sm transition-colors ${
                night
                  ? active === h.code
                    ? 'bg-white/10 font-semibold text-white'
                    : 'text-white/65 hover:text-white'
                  : active === h.code
                    ? 'bg-surface font-semibold text-ink shadow-sm'
                    : 'text-ink-soft hover:text-ink'
              }`}
            >
              <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: ROOF[h.code] }} aria-hidden />
              <span>{h.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
