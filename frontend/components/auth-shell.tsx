import { CONTAINER } from '@/lib/container';
import { AppShell } from './layout';

const POINTS = [
  'Live room availability across all eight hostels',
  'Pick your bed in seconds, with no queues or spreadsheets',
  'Room swaps and your allocation history in one place',
];

// Logo-colour circles, sized for the dark brand panel.
const CIRCLES = [
  ['bg-bmu-amber', 'left-[40%] top-[4%]'],
  ['bg-bmu-orange', 'left-[62%] top-[22%]'],
  ['bg-bmu-plum', 'left-[48%] top-[48%]'],
  ['bg-bmu-blue', 'left-[18%] top-[40%]'],
  ['bg-bmu-sky', 'left-[8%] top-[12%]'],
  ['bg-bmu-teal', 'left-[26%] top-[-2%]'],
] as const;

/**
 * Sign-in, sign-up and onboarding. Wide screens: brand panel + form side by side, so the page
 * doesn't look empty. Phones: just the form.
 */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <AppShell>
      <main className={`${CONTAINER} flex flex-1 items-center py-8 sm:py-12`}>
        <div className="grid w-full items-stretch gap-8 lg:grid-cols-2 lg:gap-12 xl:gap-16">
          <aside className="relative hidden overflow-hidden rounded-3xl bg-band p-10 text-white lg:flex lg:flex-col lg:justify-end xl:p-12">
            <div aria-hidden className="pointer-events-none absolute -right-20 -top-16 aspect-square w-[58%]">
              {CIRCLES.map(([c, pos]) => (
                <span key={c} className={`absolute size-[52%] rounded-full opacity-30 mix-blend-screen ${c} ${pos}`} />
              ))}
            </div>
            <div className="relative">
              <p className="text-sm font-semibold text-bmu-amber">BML Munjal University · Residential Life</p>
              <h2 className="mt-3 max-w-md text-3xl font-bold leading-tight xl:text-4xl">Your hostel room, sorted in real time.</h2>
              <ul className="mt-8 space-y-3">
                {POINTS.map((p) => (
                  <li key={p} className="flex items-start gap-3 text-white/85">
                    <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-bmu-mint/25 text-xs text-bmu-mint" aria-hidden>
                      ✓
                    </span>
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          </aside>

          <div className="flex items-center justify-center lg:py-6">
            <div className="w-full max-w-md">
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
              <p className="mt-1 text-ink-soft">{subtitle}</p>
              <div className="mt-6 surface-card p-5 shadow-sm sm:mt-8 sm:p-8">{children}</div>
            </div>
          </div>
        </div>
      </main>
    </AppShell>
  );
}
