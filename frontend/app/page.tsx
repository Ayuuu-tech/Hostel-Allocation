import { HOSTELS } from '@haas/shared';
import Image from 'next/image';
import Link from 'next/link';
import { AppShell } from '@/components/layout';
import { HostelDiorama } from '@/components/hostel-diorama';
import { LiveFloor } from '@/components/landing/live-floor';
import { CONTAINER } from '@/lib/container';
import { HOSTEL_ACCENT } from '@/lib/hostel-style';

const ICON = {
  check: 'M5 12l5 5L20 7',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z M9 12l2 2 4-4',
  swap: 'M7 7h12l-3-3 M17 17H5l3 3',
  rank: 'M9 6h11 M9 12h11 M9 18h11 M4 6h1 M4 12h1 M4 18h1',
  chat: 'M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z M11 18h2',
  turn: 'M3 12a9 9 0 1 0 3-6.7 M3 4v4h4',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
} as const;

function Icon({ d, className = 'size-5' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {d.split(' M').map((p, i) => (
        <path key={i} d={i ? `M${p}` : p} />
      ))}
    </svg>
  );
}

// The real order a student goes through, so numbering is meaningful here.
const STEPS = [
  { title: 'Create your account', text: 'Sign up with your BMU email and enter the code we send you.' },
  { title: 'Tell us about you', text: 'Add your programme and year, and accept the anti-ragging undertaking.' },
  { title: 'Look around', text: 'You only see hostels you can live in. Walk through them on the 360° tour.' },
  { title: 'Pick your bed', text: 'When selection opens, choose a room. It is yours the moment you confirm.' },
];

const CTA_PRIMARY =
  'inline-flex items-center justify-center gap-2 rounded-full bg-bmu-amber px-6 py-3 text-sm font-bold text-band shadow-[0_10px_30px_-8px_rgb(255_179_0/0.7)] transition hover:-translate-y-0.5 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
const CTA_GHOST =
  'inline-flex items-center justify-center gap-2 rounded-full border border-white/25 px-6 py-3 text-sm font-semibold text-white transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

/** Two small cards floating over the model: what a student actually sees in the app. */
function PreviewCards() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 hidden lg:block">
      <div className="animate-float absolute left-0 top-10 w-56 rounded-2xl bg-white p-4 text-ink shadow-2xl shadow-black/40 xl:-left-6">
        <div className="flex items-center gap-2">
          <span className="h-8 w-1.5 rounded-full bg-bmu-orange" />
          <div>
            <p className="text-sm font-bold">Room 204 · Double</p>
            <p className="text-xs text-ink-soft">Bhagat Singh Hostel</p>
          </div>
        </div>
        <div className="mt-3 flex gap-1.5">
          <span className="h-2 flex-1 rounded-full bg-bmu-orange" />
          <span className="h-2 flex-1 rounded-full bg-bmu-mint" />
        </div>
        <p className="mt-2 text-xs font-semibold text-success">1 bed left</p>
        <span className="mt-3 block rounded-lg bg-primary py-2 text-center text-xs font-bold text-white">Confirm bed</span>
      </div>

      <div className="animate-float absolute bottom-40 right-0 w-60 rounded-2xl border border-white/15 bg-band/80 p-4 text-white shadow-2xl shadow-black/40 backdrop-blur-md [animation-delay:-3s] xl:-right-4">
        <p className="text-xs font-semibold text-bmu-amber">Sign-in code</p>
        <div className="mt-2 flex gap-1.5">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="flex h-9 flex-1 items-center justify-center rounded-md bg-white/10 text-lg font-bold">
              {i < 4 ? '•' : ''}
            </span>
          ))}
        </div>
        <p className="mt-2 text-xs text-white/60">Sent to aa•••@bmu.edu.in</p>
      </div>
    </div>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden bg-band text-white">
      {/* Dusk sky: logo-colour glows and a faint field of lights */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-40 -top-40 size-[34rem] rounded-full bg-bmu-plum/30 blur-3xl" />
        <div className="absolute -right-24 top-20 size-[38rem] rounded-full bg-bmu-sky/15 blur-3xl" />
        <div className="absolute bottom-[-12rem] left-1/3 size-[30rem] rounded-full bg-bmu-orange/15 blur-3xl" />
        <div className="absolute inset-0 bg-[radial-gradient(rgb(255_255_255/0.07)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
      </div>

      <div className={`${CONTAINER} relative grid grid-cols-[minmax(0,1fr)] items-center gap-4 pb-10 pt-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:pb-14 lg:pt-16`}>
        <div className="max-w-xl">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold text-white/80">
            <span className="spectrum size-2 rounded-full" aria-hidden />
            BML Munjal University hostels
          </p>
          <h1 className="mt-6 text-5xl font-bold leading-[1.02] tracking-tight sm:text-6xl xl:text-7xl">Pick your hostel bed, live.</h1>
          <div className="spectrum mt-6 h-1 w-28 rounded-full" aria-hidden />
          <p className="mt-6 text-lg leading-relaxed text-white/70">
            Watch every bed across BMU&apos;s eight hostels fill up in real time, walk through the rooms in 360°, and lock in yours the
            moment selection opens. Wardens run it all from the same place.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/register" className={CTA_PRIMARY}>
              Create student account
              <Icon d={ICON.arrow} className="size-4" />
            </Link>
            <Link href="/login" className={CTA_GHOST}>
              Sign in
            </Link>
            <Link href="/tour" className={CTA_GHOST}>
              <Icon d={ICON.turn} className="size-4" />
              360° tour
            </Link>
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/65">
            {['Email-verified sign-in', '360° view of every hostel', 'Works on your phone'].map((t) => (
              <li key={t} className="flex items-center gap-2">
                <Icon d={ICON.check} className="size-4 text-bmu-mint" />
                {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative">
          <HostelDiorama night />
          <PreviewCards />
        </div>
      </div>
      <div className="spectrum h-1" aria-hidden />
    </section>
  );
}

function Hostels() {
  return (
    <section className={`${CONTAINER} py-16 lg:py-24`}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Eight hostels, one live map</h2>
          <p className="mt-3 text-lg text-ink-soft">Boys&apos; and girls&apos; hostels and the senior apartments, each with its own colour across the app.</p>
        </div>
        <Link href="/tour" className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">
          Look inside on the 360° tour
          <Icon d={ICON.arrow} className="size-4" />
        </Link>
      </div>
      <ul className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {HOSTELS.map((h) => (
          <li key={h.code}>
            <Link
              href="/tour"
              className="group block overflow-hidden rounded-2xl border border-line bg-surface transition duration-300 hover:-translate-y-1 hover:shadow-[0_24px_48px_-24px_rgb(22_32_58/0.45)]"
            >
              {/* A facade: the hostel's colour with the same window grid as the 3D model */}
              <div className={`relative h-28 ${HOSTEL_ACCENT[h.code]} sm:h-32`}>
                <div className="facade absolute inset-0 opacity-45 transition-opacity duration-300 group-hover:opacity-80" />
                <span className="absolute bottom-3 left-4 text-3xl font-bold tracking-tight text-white drop-shadow sm:text-4xl">{h.code}</span>
              </div>
              <div className="p-4">
                <p className="font-semibold leading-snug">{h.name}</p>
                <p className="mt-1 text-xs text-ink-soft">
                  {h.gender === 'male' ? 'Boys' : 'Girls'} · {h.name.startsWith('Apartment') ? 'Apartments, senior years' : 'Hostel'}
                </p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LiveSelection() {
  const points = [
    ['Rooms update without refreshing', 'The moment someone books, every open screen shows the bed as taken.'],
    ['No double bookings', 'A room is locked while one booking finishes, so two students can never get the same bed.'],
    ['You know straight away', 'Lose the race for a room and you are told at once, with the room map still in front of you.'],
  ];
  return (
    <section className="relative overflow-hidden border-y border-line bg-surface">
      <div aria-hidden className="pointer-events-none absolute -right-40 top-0 size-[32rem] rounded-full bg-bmu-mint/10 blur-3xl" />
      <div className={`${CONTAINER} relative grid items-center gap-12 py-16 lg:grid-cols-2 lg:py-24`}>
        <div>
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Everyone sees the same map, at the same moment</h2>
          <ul className="mt-8 space-y-6">
            {points.map(([title, text]) => (
              <li key={title} className="flex gap-4">
                <span className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-full bg-bmu-mint/15 text-success">
                  <Icon d={ICON.check} className="size-4" />
                </span>
                <div>
                  <p className="font-semibold">{title}</p>
                  <p className="mt-1 text-ink-soft">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <LiveFloor />
      </div>
    </section>
  );
}

function Features() {
  const small = [
    { icon: ICON.swap, colour: 'bg-bmu-blue/10 text-bmu-blue', title: 'Change rooms the right way', text: 'Ask to move to a free bed or swap with a friend. The warden approves it and both rooms update.' },
    { icon: ICON.rank, colour: 'bg-bmu-plum/10 text-bmu-plum', title: 'Missed the rush?', text: 'Rank the hostels you want and the allocation run places you in the best one with space.' },
    { icon: ICON.chat, colour: 'bg-bmu-teal/10 text-bmu-teal', title: 'Report a problem in a minute', text: 'Raise a complaint with a photo and follow the warden’s replies until it’s fixed.' },
    { icon: ICON.phone, colour: 'bg-bmu-amber/15 text-bmu-bark', title: 'On your phone, like an app', text: 'Install it from the browser. Pages you’ve opened still load when the Wi-Fi drops.' },
  ];
  return (
    <section className={`${CONTAINER} py-16 lg:py-24`}>
      <h2 className="max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">Everything about hostel life, in one place</h2>
      <div className="mt-10 grid gap-4 lg:grid-cols-6">
        <Link
          href="/tour"
          className="group relative min-h-80 overflow-hidden rounded-3xl bg-band text-white lg:col-span-3 lg:row-span-2"
        >
          <Image
            src="/campus/hostel-towers.png"
            alt="BMU hostel towers"
            fill
            sizes="(min-width: 1024px) 50vw, 100vw"
            className="object-cover opacity-80 transition duration-700 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-linear-to-t from-band via-band/50 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8">
            <span className="inline-flex size-10 items-center justify-center rounded-full bg-white/15 backdrop-blur">
              <Icon d={ICON.turn} />
            </span>
            <p className="mt-4 text-2xl font-bold sm:text-3xl">Walk through before you choose</p>
            <p className="mt-2 max-w-md text-white/75">BMU&apos;s own virtual tour: entrances, rooms and common areas of every hostel, in 360°.</p>
            <span className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-bmu-amber">
              Open the tour
              <Icon d={ICON.arrow} className="size-4 transition group-hover:translate-x-1" />
            </span>
          </div>
        </Link>

        <div className="rounded-3xl border border-line bg-surface p-6 sm:p-8 lg:col-span-3">
          <span className="inline-flex size-10 items-center justify-center rounded-full bg-bmu-orange/10 text-bmu-orange">
            <Icon d={ICON.shield} />
          </span>
          <p className="mt-4 text-xl font-bold">Only you can sign in</p>
          <p className="mt-2 text-ink-soft">
            A 6-digit code is emailed at sign-up and every login. Five wrong passwords lock the account until the hostel office reopens it.
          </p>
          <div aria-hidden className="mt-5 flex max-w-xs gap-2">
            {'4821··'.split('').map((c, i) => (
              <span
                key={i}
                className={`flex h-11 flex-1 items-center justify-center rounded-lg border text-lg font-bold ${i < 4 ? 'border-primary/40 bg-primary/5 text-ink' : 'border-line text-ink-soft/40'}`}
              >
                {c}
              </span>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-3">
          {small.slice(0, 2).map((f) => (
            <FeatureTile key={f.title} {...f} />
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-6">
          {small.slice(2).map((f) => (
            <FeatureTile key={f.title} {...f} />
          ))}
        </div>
      </div>
    </section>
  );
}

function FeatureTile({ icon, colour, title, text }: { icon: string; colour: string; title: string; text: string }) {
  return (
    <div className="rounded-3xl border border-line bg-surface p-6">
      <span className={`inline-flex size-10 items-center justify-center rounded-full ${colour}`}>
        <Icon d={icon} />
      </span>
      <p className="mt-4 font-bold">{title}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{text}</p>
    </div>
  );
}

function Steps() {
  return (
    <section className="border-y border-line bg-surface">
      <div className={`${CONTAINER} py-16 lg:py-24`}>
        <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">From sign-up to your room in four steps</h2>
        <ol className="relative mt-12 grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-8">
          <div aria-hidden className="spectrum absolute left-0 right-0 top-6 hidden h-0.5 opacity-40 lg:block" />
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative">
              <span className="relative flex size-12 items-center justify-center rounded-full border-2 border-bmu-blue/25 bg-surface text-lg font-bold text-bmu-blue">
                {i + 1}
              </span>
              <p className="mt-5 text-lg font-bold">{s.title}</p>
              <p className="mt-1.5 text-ink-soft">{s.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Roles() {
  const roles = [
    {
      name: 'For students',
      tint: 'bg-bmu-orange/[0.06] border-bmu-orange/20',
      mark: 'text-bmu-orange',
      points: ['Live availability, bed by bed', 'Only hostels you can live in', 'Rank hostels if you miss live selection', 'Room changes and complaints from your phone'],
      cta: { href: '/register', label: 'Create student account' },
    },
    {
      name: 'For wardens',
      tint: 'bg-bmu-teal/[0.06] border-bmu-teal/20',
      mark: 'text-bmu-teal',
      points: ['Open and close selection for your hostels', 'Set who is eligible for each hostel', 'Approve room changes', 'Track occupancy and answer complaints'],
      cta: { href: '/login', label: 'Warden sign in' },
    },
  ];
  return (
    <section className={`${CONTAINER} grid gap-4 py-16 md:grid-cols-2 lg:py-24`}>
      {roles.map((r) => (
        <div key={r.name} className={`flex flex-col rounded-3xl border p-6 sm:p-8 ${r.tint}`}>
          <h2 className="text-2xl font-bold">{r.name}</h2>
          <ul className="mt-5 flex-1 space-y-3">
            {r.points.map((p) => (
              <li key={p} className="flex items-start gap-3">
                <Icon d={ICON.check} className={`mt-0.5 size-5 shrink-0 ${r.mark}`} />
                {p}
              </li>
            ))}
          </ul>
          <Link href={r.cta.href} className="mt-8 inline-flex items-center gap-2 self-start text-sm font-bold text-ink hover:underline">
            {r.cta.label}
            <Icon d={ICON.arrow} className="size-4" />
          </Link>
        </div>
      ))}
    </section>
  );
}

function FinalCall() {
  return (
    <section className={`${CONTAINER} pb-16 lg:pb-24`}>
      <div className="relative overflow-hidden rounded-3xl bg-band px-6 py-12 text-white sm:px-12 sm:py-16">
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-bmu-sky/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 left-10 size-80 rounded-full bg-bmu-orange/20 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-8">
          <div className="max-w-xl">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Get your account ready before selection opens</h2>
            <p className="mt-3 text-white/70">It takes two minutes. When the window opens, you&apos;ll be one tap from your bed.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/register" className={CTA_PRIMARY}>
              Create student account
              <Icon d={ICON.arrow} className="size-4" />
            </Link>
            <Link href="/login" className={CTA_GHOST}>
              Sign in
            </Link>
          </div>
        </div>
        <div className="spectrum absolute inset-x-0 bottom-0 h-1" aria-hidden />
      </div>
    </section>
  );
}

export default function Home() {
  return (
    <AppShell>
      <main className="flex-1">
        <Hero />
        <Hostels />
        <LiveSelection />
        <Features />
        <Steps />
        <Roles />
        <FinalCall />
      </main>
    </AppShell>
  );
}
