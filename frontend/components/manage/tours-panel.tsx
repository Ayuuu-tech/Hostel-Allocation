'use client';

import { isStreetViewEmbed, isTourEmbed, UPLOAD_LIMITS, type HostelSummary, type RoomView } from '@haas/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, apiForm } from '@/lib/api';
import { CARD, Section } from '../layout';
import { TourModal } from '../tour-viewer';
import { Alert, Button, Spinner } from '../ui';
import { askConfirm, askPrompt } from '@/components/dialog';

const THUMB = 'flex h-20 w-40 shrink-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl text-xs font-semibold';
const TURN_ICON = (
  <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 12a9 9 0 1 0 3-6.7" />
    <path d="M3 4v4h4" />
  </svg>
);

/** Small preview of a tour: the photo itself, or a labelled tile for embedded tours (they aren't images). */
function TourThumb({ url }: { url: string | null }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  if (!url) return <div className={`${THUMB} bg-ink/[0.05] font-medium text-ink-soft`}>No tour yet</div>;
  if (isStreetViewEmbed(url)) {
    return (
      <div className={`${THUMB} bg-bmu-blue/10 text-bmu-blue`}>
        {TURN_ICON}
        Google 360° view
      </div>
    );
  }
  if (isTourEmbed(url)) {
    return (
      <div className={`${THUMB} relative bg-band text-white`}>
        {TURN_ICON}
        BMU virtual tour
        <span className="spectrum absolute inset-x-0 bottom-0 h-1" aria-hidden />
      </div>
    );
  }
  if (broken) {
    return (
      <div className={`${THUMB} bg-ink/[0.05] font-medium text-ink-soft`}>
        {TURN_ICON}
        360° photo
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="360° photo of the hostel" onError={() => setBroken(true)} className="h-20 w-40 shrink-0 rounded-2xl object-cover ring-1 ring-black/5" />;
}

const ACCEPT = 'image/jpeg,image/png,image/webp';

/** Hidden file input behind a button; uploads as soon as a file is chosen. */
function UploadButton({ label, busy, onFile }: { label: string; busy: boolean; onFile: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Uploading…' : label}
      </Button>
    </>
  );
}

export function ToursPanel({ hostel, onChange }: { hostel: HostelSummary; onChange: () => void }) {
  const [rooms, setRooms] = useState<RoomView[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [viewing, setViewing] = useState<{ url: string; title: string } | null>(null);

  const load = useCallback(() => api<RoomView[]>(`/hostels/${hostel.id}/rooms`).then(setRooms), [hostel.id]);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  async function run(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    setError('');
    try {
      await fn();
      await Promise.all([load(), onChange()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(null);
    }
  }

  const uploadTo = (path: string) => (f: File) => {
    if (f.size > UPLOAD_LIMITS.tourMb * 1024 * 1024) return setError(`Images must be ${UPLOAD_LIMITS.tourMb} MB or smaller`);
    const form = new FormData();
    form.append('file', f);
    run(path, () => apiForm(path, form));
  };

  /** Ask for a Google Maps 360° link and attach it. */
  const linkTo = async (path: string, opts: { roomType?: string } = {}) => {
    const url = await askPrompt({
      title: 'Link a Google 360° view',
      message: 'In Google Maps open the 360° photo, then Share → Copy link.',
      label: 'Link, embed code or panorama id',
      placeholder: 'https://maps.app.goo.gl/…',
      confirmLabel: 'Link view',
      minLength: 1,
    });
    if (!url?.trim()) return;
    const applyToType = opts.roomType
      ? await askConfirm({
          title: `Use it for every ${opts.roomType} room?`,
          message: `Also show this view for the other ${opts.roomType} rooms in this hostel that have no tour yet.`,
          confirmLabel: 'Yes, all of them',
          cancelLabel: 'Only this room',
        })
      : false;
    run(path, () => api(path, { method: 'POST', body: { url, ...(applyToType && { applyToType }) } }));
  };

  if (!rooms) return error ? <Alert>{error}</Alert> : <Spinner />;

  return (
    <div className="space-y-8">
      <Alert tone="info">
        <p>
          Two ways to add a tour: <strong>upload</strong> an equirectangular 360° photo (about 2:1, e.g. 4096×2048, JPEG/PNG/WebP up to {UPLOAD_LIMITS.tourMb}{' '}
          MB) from a 360° camera or a phone&apos;s photo-sphere mode, or <strong>link a Google 360°</strong> view that&apos;s already on Google Maps (like
          BMU&apos;s official virtual tour). Students can look around before picking a room.
        </p>
      </Alert>
      {error && <Alert>{error}</Alert>}

      <Section title="Hostel tour" hint="Shown on the hostel page, e.g. the common area or entrance.">
        <div className={`${CARD} flex flex-wrap items-center gap-4 p-4 sm:p-5`}>
          <TourThumb url={hostel.tourAssetUrl} />
          <div className="flex flex-wrap gap-2">
            {hostel.tourAssetUrl && (
              <Button size="sm" variant="secondary" onClick={() => setViewing({ url: hostel.tourAssetUrl!, title: hostel.name })}>
                Preview
              </Button>
            )}
            <UploadButton label={hostel.tourAssetUrl ? 'Replace with photo' : 'Upload 360° photo'} busy={busy === `/manage/hostels/${hostel.id}/tour`} onFile={uploadTo(`/manage/hostels/${hostel.id}/tour`)} />
            <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => linkTo(`/manage/hostels/${hostel.id}/tour-link`)}>
              Link Google 360°
            </Button>
            {hostel.tourAssetUrl && (
              <Button size="sm" variant="danger" disabled={!!busy} onClick={async () => (await askConfirm({ title: 'Remove the hostel tour?', confirmLabel: 'Remove', tone: 'danger' })) && run('hostel-del', () => api(`/manage/hostels/${hostel.id}/tour`, { method: 'DELETE' }))}>
                Remove
              </Button>
            )}
          </div>
        </div>
      </Section>

      <Section title="Room tours" hint={`${rooms.filter((r) => r.tourAssetUrl).length} of ${rooms.length} rooms have a tour. One photo per room type is often enough.`}>
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {rooms.map((r) => {
            const path = `/manage/rooms/${r.id}/tour`;
            return (
              <li key={r.id} className={`${CARD} flex items-center justify-between gap-3 px-4 py-3`}>
                <div className="min-w-0">
                  <p className="font-semibold">
                    {r.roomNumber} <span className="text-xs font-normal capitalize text-ink-soft">· floor {r.floor} · {r.type}</span>
                  </p>
                  <p className={`text-xs ${r.tourAssetUrl ? 'text-success' : 'text-ink-soft'}`}>
                    {isStreetViewEmbed(r.tourAssetUrl) ? 'Google 360° linked' : r.tourAssetUrl ? '360° photo added' : 'No tour'}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  {r.tourAssetUrl && (
                    <Button size="sm" variant="secondary" onClick={() => setViewing({ url: r.tourAssetUrl!, title: `${hostel.name} · room ${r.roomNumber}` })}>
                      View
                    </Button>
                  )}
                  <UploadButton label={r.tourAssetUrl ? 'Photo' : 'Upload'} busy={busy === path} onFile={uploadTo(path)} />
                  <Button size="sm" variant="secondary" aria-label={`Link a Google 360° view to room ${r.roomNumber}`} disabled={!!busy} onClick={() => linkTo(`/manage/rooms/${r.id}/tour-link`, { roomType: r.type })}>
                    Link
                  </Button>
                  {r.tourAssetUrl && (
                    <Button size="sm" variant="danger" aria-label={`Remove tour of room ${r.roomNumber}`} disabled={!!busy} onClick={() => run(`${path}-del`, () => api(path, { method: 'DELETE' }))}>
                      ✕
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Section>
      {viewing && <TourModal url={viewing.url} title={viewing.title} onClose={() => setViewing(null)} />}
    </div>
  );
}
