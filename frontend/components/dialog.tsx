'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Apple-style alert sheets that replace the browser's confirm() and prompt().
 * Call askConfirm / askPrompt from anywhere; <DialogHost /> (in the root layout) shows them one at a time.
 */

type Tone = 'default' | 'danger';

interface Base {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: Tone;
}

export interface PromptOptions extends Base {
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  /** Text the person must type before they can confirm (e.g. a rejection reason). */
  minLength?: number;
  multiline?: boolean;
  /** 'password' hides what is typed (and never trims it). */
  inputType?: 'text' | 'password';
}

type Request =
  | ({ kind: 'confirm'; resolve: (v: boolean) => void } & Base)
  | ({ kind: 'prompt'; resolve: (v: string | null) => void } & PromptOptions);

let enqueue: ((r: Request) => void) | null = null;
const waiting: Request[] = []; // asked before the host mounted

const add = (r: Request) => (enqueue ? enqueue(r) : waiting.push(r));

/** Resolves true when confirmed, false when cancelled. */
export const askConfirm = (opts: Base) => new Promise<boolean>((resolve) => add({ kind: 'confirm', resolve, ...opts }));

/** Resolves the typed text when confirmed (may be ''), or null when cancelled. */
export const askPrompt = (opts: PromptOptions) => new Promise<string | null>((resolve) => add({ kind: 'prompt', resolve, ...opts }));

const ICON = {
  default: { ring: 'bg-primary/10 text-primary', path: 'M12 8v5 M12 16.5h.01 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z' },
  danger: { ring: 'bg-danger/10 text-danger', path: 'M12 9v4 M12 16.5h.01 M10.3 3.9 2.4 17.6A2 2 0 0 0 4.1 20.6h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z' },
};

export function DialogHost() {
  const [queue, setQueue] = useState<Request[]>([]);
  const [text, setText] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  const current = queue[0];

  useEffect(() => {
    enqueue = (r) => setQueue((q) => [...q, r]);
    if (waiting.length) setQueue((q) => [...q, ...waiting.splice(0)]);
    return () => {
      enqueue = null;
    };
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (current && !d.open) {
      setText(current.kind === 'prompt' ? (current.defaultValue ?? '') : '');
      d.showModal(); // top layer, focus trap and Esc come from the browser
    } else if (!current && d.open) d.close();
  }, [current]);

  const finish = (ok: boolean) => {
    if (!current) return;
    if (current.kind === 'confirm') current.resolve(ok);
    else current.resolve(ok ? (current.inputType === 'password' ? text : text.trim()) : null);
    setQueue((q) => q.slice(1));
  };

  const tone = current?.tone ?? 'default';
  const tooShort = current?.kind === 'prompt' && text.trim().length < (current.minLength ?? 0);
  const field =
    'w-full rounded-xl border border-line bg-surface px-4 py-3 text-[15px] outline-none transition placeholder:text-ink-soft/60 focus:border-primary focus:ring-4 focus:ring-primary/15';

  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault(); // Esc: resolve as cancelled instead of a bare close
        finish(false);
      }}
      onClick={(e) => e.target === ref.current && finish(false)} // tap outside the card
      className="m-auto w-[min(92vw,26rem)] overflow-visible bg-transparent p-0 backdrop:bg-black/35 backdrop:backdrop-blur-[6px] max-sm:mb-0 max-sm:w-full max-sm:max-w-none"
    >
      {current && (
        <form
          method="dialog"
          onSubmit={(e) => {
            e.preventDefault();
            if (!tooShort) finish(true);
          }}
          className="animate-pop rounded-[1.75rem] bg-surface/95 p-6 text-center shadow-[0_30px_80px_-20px_rgb(0_0_0/0.45)] ring-1 ring-black/5 backdrop-blur-xl max-sm:rounded-b-none max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] max-sm:animate-sheet sm:p-7"
        >
          <span className={`mx-auto flex size-12 items-center justify-center rounded-full ${ICON[tone].ring}`} aria-hidden>
            <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {ICON[tone].path.split(' M').map((d, i) => (
                <path key={i} d={i ? `M${d}` : d} />
              ))}
            </svg>
          </span>
          <h2 id="dialog-title" className="mt-4 text-lg font-semibold tracking-tight text-ink">
            {current.title}
          </h2>
          {current.message && <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-ink-soft">{current.message}</p>}

          {current.kind === 'prompt' && (
            <label className="mt-5 block text-left">
              {current.label && <span className="mb-2 block text-sm font-medium text-ink">{current.label}</span>}
              {current.multiline ? (
                <textarea autoFocus rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={current.placeholder} className={field} />
              ) : (
                <input autoFocus type={current.inputType ?? 'text'} autoComplete={current.inputType === 'password' ? 'current-password' : 'off'} value={text} onChange={(e) => setText(e.target.value)} placeholder={current.placeholder} className={field} />
              )}
              {!!current.minLength && tooShort && (
                <span className="mt-1.5 block text-xs text-ink-soft">At least {current.minLength} characters.</span>
              )}
            </label>
          )}

          <div className="mt-6 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => finish(false)}
              className="rounded-full bg-ink/[0.06] px-4 py-3 text-[15px] font-semibold text-ink transition hover:bg-ink/[0.1] active:scale-[0.98]"
            >
              {current.cancelLabel ?? 'Cancel'}
            </button>
            <button
              type="submit"
              autoFocus={current.kind === 'confirm'}
              disabled={tooShort}
              className={`rounded-full px-4 py-3 text-[15px] font-semibold text-white transition active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100 ${
                tone === 'danger' ? 'bg-danger hover:bg-danger/90' : 'bg-primary hover:bg-primary-hover'
              }`}
            >
              {current.confirmLabel ?? 'OK'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
