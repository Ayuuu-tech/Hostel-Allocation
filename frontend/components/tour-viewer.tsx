'use client';

import 'pannellum/build/pannellum.css';
import { BMU_VIRTUAL_TOUR, isStreetViewEmbed, isTourEmbed } from '@haas/shared';
import { useEffect, useRef, useState } from 'react';
import { Button } from './ui';

type Viewer = { destroy: () => void; on: (event: string, fn: (...args: unknown[]) => void) => void };
declare global {
  interface Window {
    pannellum?: { viewer: (el: HTMLElement, config: Record<string, unknown>) => Viewer };
  }
}

/** Interactive 360° view of an equirectangular panorama (Pannellum, open source). */
function Panorama({ url, title }: { url: string; title: string }) {
  const el = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let viewer: Viewer | undefined;
    let cancelled = false;
    let loaded = false;
    const fail = () => !cancelled && setError("This 360° view couldn't be loaded. Reload the page and try again.");
    // Never leave people staring at "Loading…": give up with a clear message after 20 s.
    const timer = setTimeout(() => !loaded && fail(), 20_000);
    import('pannellum/build/pannellum.js').then(() => {
      if (cancelled || !el.current || !window.pannellum) return;
      viewer = window.pannellum.viewer(el.current, {
        type: 'equirectangular',
        panorama: url,
        autoLoad: true,
        autoRotate: -2,
        showFullscreenCtrl: true,
        compass: false,
        title,
        strings: { loadingLabel: 'Loading 360° view…' },
      });
      viewer.on('load', () => (loaded = true));
      viewer.on('error', fail);
    }, fail);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      viewer?.destroy();
    };
  }, [url, title]);

  if (error)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-white/85">
        <p>{error}</p>
        <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>
          Reload page
        </Button>
      </div>
    );
  return <div ref={el} className="h-full w-full" aria-label={`360° view of ${title}. Drag to look around.`} />;
}

/** Full-screen-ish modal with the 360° viewer. Close with the button, Esc or a click outside. */
export function TourModal({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 p-2 sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`360° tour: ${title}`} className="flex h-[80dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-band shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-white">
          <p className="truncate font-semibold">360° · {title}</p>
          <Button variant="secondary" size="sm" onClick={onClose} autoFocus>
            Close
          </Button>
        </div>
        <div className="min-h-0 flex-1">
          {isTourEmbed(url) ? (
            // Provider-hosted tour (Google Maps 360° view, or BMU's official EasyTourz tour), shown via its own embed.
            <iframe
              src={url}
              title={`360° view of ${title}`}
              className="h-full w-full border-0"
              allow="fullscreen; gyroscope; accelerometer"
              allowFullScreen
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          ) : (
            <Panorama url={url} title={title} />
          )}
        </div>
        <p className="px-4 py-2 text-xs text-white/60">
          {url === BMU_VIRTUAL_TOUR.embedUrl
            ? "BMU's official virtual tour: press Enter, then open Section Menu → Hostel for the entrance, rooms and common rooms."
            : `Drag to look around · scroll or pinch to zoom${isStreetViewEmbed(url) ? ' · use the arrows to walk to nearby views' : ''}`}
        </p>
      </div>
    </div>
  );
}

/** "360° tour" button that opens the viewer. Renders nothing when there's no tour. */
export function TourButton({ url, title, size = 'sm' }: { url: string | null | undefined; title: string; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false);
  if (!url) return null;
  return (
    <>
      <Button variant="secondary" size={size} onClick={() => setOpen(true)}>
        <span aria-hidden>◎</span> 360° tour
      </Button>
      {open && <TourModal url={url} title={title} onClose={() => setOpen(false)} />}
    </>
  );
}
