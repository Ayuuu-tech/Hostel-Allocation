import { matchBand } from '@haas/shared';

const BAND = {
  great: 'bg-success/12 text-success',
  good: 'bg-bmu-blue/10 text-bmu-blue',
  fair: 'bg-bmu-amber/15 text-bmu-bark',
  poor: 'bg-danger/10 text-danger',
  none: 'bg-ink/[0.05] text-ink-soft',
} as const;

/** "87% match" pill, coloured by how good the match is. Nothing when there's no score. */
export function MatchBadge({ score, notAMatch, compact = false }: { score: number | null; notAMatch: boolean; compact?: boolean }) {
  if (score === null && !notAMatch) return null;
  const band = matchBand(score, notAMatch);
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full font-semibold tabular-nums ${BAND[band]} ${compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'}`}>
      {notAMatch ? (compact ? '✕' : 'Not a match') : compact ? `${score}%` : `${score}% match`}
    </span>
  );
}

/** Big round score for suggestion cards. */
export function MatchRing({ score, notAMatch }: { score: number | null; notAMatch: boolean }) {
  const band = matchBand(score, notAMatch);
  const pct = notAMatch || score === null ? 0 : score;
  const color = { great: '#00896f', good: '#3d67b1', fair: '#c77700', poor: '#d42400', none: '#6e6e73' }[band];
  return (
    <span className="relative flex size-14 shrink-0 items-center justify-center" aria-label={notAMatch ? 'Not a match' : `${score}% match`}>
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r="15.5" fill="none" stroke="currentColor" strokeWidth="3" className="text-ink/[0.07]" />
        <circle cx="18" cy="18" r="15.5" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(pct / 100) * 97.4} 97.4`} />
      </svg>
      <span className={`font-bold tabular-nums tracking-tight ${pct === 100 ? 'text-[11px]' : 'text-[13px]'}`} style={{ color }}>
        {notAMatch ? '✕' : score === null ? '–' : `${score}%`}
      </span>
    </span>
  );
}
