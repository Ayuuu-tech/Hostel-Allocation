const STEPS = ['Personal', 'Academic', 'Consent'];

/** Registration progress. `current` is 0-based. */
export function Stepper({ current }: { current: number }) {
  return (
    <ol className="mb-6 flex gap-2" aria-label="Registration steps">
      {STEPS.map((s, i) => (
        <li key={s} className="flex-1" aria-current={i === current ? 'step' : undefined}>
          <span className={`block h-1.5 rounded-full ${i < current ? 'bg-bmu-teal' : i === current ? 'bg-bmu-orange' : 'bg-line'}`} />
          <span className={`mt-1.5 block text-xs ${i === current ? 'font-semibold text-ink' : 'text-ink-soft'}`}>
            {i < current ? '✓' : `${i + 1}.`} {s}
          </span>
        </li>
      ))}
    </ol>
  );
}
