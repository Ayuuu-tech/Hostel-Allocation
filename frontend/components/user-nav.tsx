'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useUserLive } from '@/lib/live';
import { CONTAINER } from '@/lib/container';

const ROLE_LABEL = { student: 'Student', warden: 'Warden', admin: 'Admin' } as const;
const NAV = {
  student: [
    { href: '/dashboard', label: 'Dashboard' },
    { href: '/my-room', label: 'My room' },
    { href: '/roommates', label: 'Roommates' },
    { href: '/preferences', label: 'Preferences' },
    { href: '/leave', label: 'Leave' },
    { href: '/notices', label: 'Notices' },
    { href: '/complaints', label: 'Complaints' },
    { href: 'https://laundrybuddy.ayushmaanyadav.me/index.html', label: 'Laundry' },
    { href: '/tour', label: 'Virtual tour' },
  ],
  warden: [
    { href: '/dashboard', label: 'My hostels' },
    { href: '/manage/swaps', label: 'Swaps' },
    { href: '/manage/bulk', label: 'Bulk allocate' },
    { href: '/manage/leave', label: 'Leave' },
    { href: '/notices', label: 'Notices' },
    { href: '/manage/complaints', label: 'Complaints' },
    { href: '/tour', label: 'Virtual tour' },
    { href: 'https://laundrybuddy.ayushmaanyadav.me/index.html', label: 'Laundry' },
  ],
  admin: [
    { href: '/dashboard', label: 'Dashboard' },
    { href: '/manage/swaps', label: 'Swaps' },
    { href: '/manage/bulk', label: 'Bulk' },
    { href: '/admin/allocation-runs', label: 'Runs' },
    { href: '/manage/leave', label: 'Leave' },
    { href: '/notices', label: 'Notices' },
    { href: '/manage/complaints', label: 'Complaints' },
    { href: '/admin/users', label: 'Users' },
    { href: '/admin/audit', label: 'Audit log' },
    { href: '/admin/settings', label: 'Settings' },
    { href: 'https://laundrybuddy.ayushmaanyadav.me/index.html', label: 'Laundry' },
  ],
} as const;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/**
 * Signed-in navigation. Wide screens (lg+) show links inline; narrower screens get a menu
 * button that opens a panel, so nothing is squeezed or hidden on phones and tablets.
 */
export function UserNav() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const [pendingSwaps, setPendingSwaps] = useState(0);
  const isStaff = (user?.role === 'admin' || user?.role === 'warden') && user.status === 'active';
  // Count only requests this person can actually decide.
  const countSwaps = () =>
    api<{ total: number }>('/manage/swaps?status=pending&actionable=true&pageSize=1')
      .then((r) => setPendingSwaps(r.total))
      .catch(() => undefined);
  // Unread notices (everyone) and leave requests waiting for a decision (staff).
  const [badges, setBadges] = useState<Record<string, number>>({});
  const isActiveUser = user?.status === 'active';
  const countOthers = () => {
    if (!isActiveUser) return;
    api<{ count: number }>('/notices/unread-count')
      .then((r) => setBadges((b) => ({ ...b, '/notices': r.count })))
      .catch(() => undefined);
    if (isStaff)
      api<{ pending: number }>('/manage/leave/summary')
        .then((r) => setBadges((b) => ({ ...b, '/manage/leave': r.pending })))
        .catch(() => undefined);
  };
  const refreshCounts = () => {
    if (isStaff) countSwaps();
    countOthers();
  };
  useEffect(() => {
    refreshCounts();
    // Reading the notices page clears its badge.
  }, [isStaff, isActiveUser, pathname]);
  useUserLive(!!isActiveUser, refreshCounts);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onClick = (e: MouseEvent) => panel.current && !panel.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  if (loading) return <span className="h-9 w-24" aria-hidden />;

  if (!user) {
    return (
      <Link href="/login" className="shrink-0 rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-band transition hover:bg-white/90 active:scale-[0.98]">
        Sign in
      </Link>
    );
  }

  const links = NAV[user.role];
  const badgeFor = (href: string) => (href === '/manage/swaps' ? pendingSwaps : (badges[href] ?? 0));
  const anyBadge = links.some((n) => badgeFor(n.href) > 0);
  // Many links: inline only on very wide screens, the menu button below that.
  const wide = links.length > 5;
  const isActive = (href: string) => pathname === href || (href !== '/dashboard' && pathname.startsWith(href));
  const signOut = async () => {
    await logout();
    router.replace('/login');
  };

  return (
    <div ref={panel} className="flex items-center gap-3">
      {/* Wide screens: inline */}
      <nav className={`hidden items-center gap-1 ${wide ? '2xl:flex' : 'xl:flex'}`} aria-label="Main">
        {links.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            {...(n.href.startsWith('http') && { target: '_blank', rel: 'noopener noreferrer' })}
            aria-current={isActive(n.href) ? 'page' : undefined}
            className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
              isActive(n.href) ? 'bg-white/15 text-white' : 'text-white/75 hover:bg-white/10 hover:text-white'
            }`}
          >
            {n.label}
            {badgeFor(n.href) > 0 && (
              <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-bmu-orange px-1.5 text-xs font-bold text-white" aria-label={`${badgeFor(n.href)} new`}>
                {badgeFor(n.href)}
              </span>
            )}
          </Link>
        ))}
      </nav>
      <div className={`hidden items-center gap-3 ${wide ? '2xl:flex' : 'xl:flex'}`}>
        <Link href="/account" title="Your account" className="group flex items-center gap-2.5 rounded-full py-1 pl-1 pr-3 transition-colors hover:bg-white/10">
          <span className="flex size-8 items-center justify-center rounded-full bg-white/15 text-xs font-bold text-white">{initials(user.name)}</span>
          <span className="text-left leading-tight">
            <span className="block max-w-36 truncate text-sm font-semibold text-white">{user.name}</span>
            <span className="block text-xs text-white/60">{ROLE_LABEL[user.role]} · Account</span>
          </span>
        </Link>
        <button onClick={signOut} className="rounded-full bg-white/10 px-4 py-1.5 text-sm font-medium text-white/90 transition-colors hover:bg-white/20">
          Sign out
        </button>
      </div>

      {/* Narrow screens: menu button + panel */}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="mobile-menu"
        aria-label={open ? 'Close menu' : 'Open menu'}
        className={`flex items-center gap-2 rounded-full bg-white/10 py-1 pl-1 pr-3 text-white transition-colors hover:bg-white/10 ${wide ? '2xl:hidden' : 'xl:hidden'}`}
      >
        <span className="relative flex size-8 items-center justify-center rounded-full bg-white/15 text-xs font-bold">
          {initials(user.name)}
          {anyBadge && <span className="absolute -right-1 -top-1 size-2.5 rounded-full bg-bmu-orange ring-2 ring-band" aria-hidden />}
        </span>
        <svg viewBox="0 0 20 20" className="size-5" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          {open ? <path d="M5 5l10 10M15 5L5 15" /> : <path d="M3 6h14M3 10h14M3 14h14" />}
        </svg>
      </button>
      {open && (
        <div id="mobile-menu" className={`absolute inset-x-0 top-full z-40 border-b border-black/[0.06] bg-surface/95 shadow-[0_20px_40px_-20px_rgb(0_0_0/0.25)] backdrop-blur-xl ${wide ? '2xl:hidden' : 'xl:hidden'}`}>
          <div className={`${CONTAINER} py-4`}>
            <div className="mb-3 border-b border-line pb-3">
              <p className="font-semibold">{user.name}</p>
              <p className="text-sm text-ink-soft">
                {ROLE_LABEL[user.role]} · {user.email}
              </p>
            </div>
            <nav className="grid gap-1" aria-label="Main">
              {links.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  {...(n.href.startsWith('http') && { target: '_blank', rel: 'noopener noreferrer' })}
                  aria-current={isActive(n.href) ? 'page' : undefined}
                  className={`rounded-xl px-3 py-2.5 text-[15px] font-medium ${isActive(n.href) ? 'bg-ink/[0.06] text-ink' : 'text-ink-soft hover:bg-ink/[0.04]'}`}
                >
                  {n.label}
                  {badgeFor(n.href) > 0 && (
              <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-bmu-orange px-1.5 text-xs font-bold text-white" aria-label={`${badgeFor(n.href)} new`}>
                {badgeFor(n.href)}
              </span>
            )}
                </Link>
              ))}
            </nav>
            <Link href="/account" aria-current={isActive('/account') ? 'page' : undefined} className={`mt-1 block rounded-xl px-3 py-2.5 text-[15px] font-medium ${isActive('/account') ? 'bg-ink/[0.06] text-ink' : 'text-ink-soft hover:bg-ink/[0.04]'}`}>
              Your account
            </Link>
            <button onClick={signOut} className="mt-3 w-full rounded-full bg-danger/[0.08] px-3 py-2.5 text-sm font-semibold text-danger hover:bg-danger/[0.14]">
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
