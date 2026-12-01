'use client';

import { ROLES, STATUS_TRANSITIONS, USER_STATUSES, type SessionUser, type UserStatus } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { AppShell, Page, PageHeader } from '@/components/layout';
import { Alert, Button, STATUS_LABEL, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { askConfirm, askPrompt } from '@/components/dialog';

type Row = SessionUser & { createdAt: string; lockedAt: string | null; emailVerifiedAt: string | null; totpEnabledAt: string | null };
interface Page {
  items: Row[];
  total: number;
  page: number;
  pageSize: number;
}

const ACTION_LABEL: Record<UserStatus, string> = {
  active: 'Activate',
  suspended: 'Suspend',
  deactivated: 'Deactivate',
  pending_verification: 'Reset to pending',
};

const SELECT =
  'rounded-full border border-line bg-surface px-4 py-2 text-sm outline-none transition hover:border-ink/20 focus:border-primary focus:ring-4 focus:ring-primary/15';

function LockedBadge() {
  return (
    <span className="inline-flex rounded-full bg-danger/10 px-2.5 py-0.5 text-xs font-semibold text-danger" title="Locked after 5 wrong passwords">
      Locked
    </span>
  );
}

function UnverifiedBadge() {
  return (
    <span className="inline-flex rounded-full bg-ink/10 px-2.5 py-0.5 text-xs font-semibold text-ink-soft" title="Has not entered the sign-up code from their email yet">
      Email not verified
    </span>
  );
}

function UsersTable() {
  const { user: me } = useAuth();
  const [filters, setFilters] = useState({ role: '', status: '', q: '', locked: false, page: 1 });
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(filters.page), pageSize: '20' });
    if (filters.role) params.set('role', filters.role);
    if (filters.status) params.set('status', filters.status);
    if (filters.q) params.set('q', filters.q);
    if (filters.locked) params.set('locked', 'true');
    try {
      setData(await api<Page>(`/users?${params}`));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load users');
    }
  }, [filters]);

  useEffect(() => {
    const t = setTimeout(load, filters.q ? 250 : 0); // debounce typing in the search box
    return () => clearTimeout(t);
  }, [load, filters.q]);

  async function changeStatus(row: Row, status: UserStatus) {
    const reason = await askPrompt({
      title: `${ACTION_LABEL[status]} ${row.name}?`,
      message: status === 'suspended' || status === 'deactivated' ? 'They will be signed out on every device.' : undefined,
      label: 'Reason (optional, saved in the audit log)',
      confirmLabel: ACTION_LABEL[status],
      tone: status === 'suspended' || status === 'deactivated' ? 'danger' : 'default',
    });
    if (reason === null) return;
    setBusyId(row.id);
    try {
      await api(`/users/${row.id}/status`, { method: 'PATCH', body: { status, ...(reason && { reason }) } });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Status change failed');
    } finally {
      setBusyId(null);
    }
  }

  async function unlock(row: Row) {
    const ok = await askConfirm({
      title: `Unlock ${row.name}?`,
      message: "The account was locked after 5 wrong passwords. Check it's really them before unlocking.",
      confirmLabel: 'Unlock',
    });
    if (!ok) return;
    setBusyId(row.id);
    try {
      await api(`/users/${row.id}/unlock`, { method: 'POST' });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unlock failed');
    } finally {
      setBusyId(null);
    }
  }

  /** One-click admin fixes that need a confirmation first. */
  async function fix(row: Row, path: string, title: string, message: string, confirmLabel: string) {
    if (!(await askConfirm({ title, message, confirmLabel }))) return;
    setBusyId(row.id);
    try {
      await api(`/users/${row.id}/${path}`, { method: 'POST' });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work');
    } finally {
      setBusyId(null);
    }
  }
  const verifyEmail = (row: Row) =>
    fix(row, 'verify-email', `Mark ${row.email} as verified?`, "Use this when the sign-up code never reached them and you know the address is theirs. They can then sign in with their password.", 'Verify email');
  const resetAuthenticator = (row: Row) =>
    fix(row, 'reset-authenticator', `Remove ${row.name}'s authenticator app?`, 'Use this when they lost their phone. Sign-in codes go to their email again, and their remembered devices are forgotten.', 'Remove app');
  const extraActions = (u: Row) => (
    <>
      {!u.emailVerifiedAt && (
        <Button size="sm" variant="secondary" disabled={busyId === u.id} onClick={() => verifyEmail(u)}>
          Verify email
        </Button>
      )}
      {u.totpEnabledAt && (
        <Button size="sm" variant="secondary" disabled={busyId === u.id} onClick={() => resetAuthenticator(u)}>
          Reset authenticator
        </Button>
      )}
    </>
  );

  const set = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <Page>
      <PageHeader title="User accounts" subtitle={`Every status change is recorded in the audit log.${data ? ` ${data.total} accounts match.` : ''}`} />

      <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
        <input
          type="search"
          placeholder="Search name or email"
          aria-label="Search name or email"
          value={filters.q}
          onChange={(e) => set({ q: e.target.value })}
          className={`${SELECT} col-span-2 min-w-0 sm:max-w-xs sm:flex-1`}
        />
        <select aria-label="Role" value={filters.role} onChange={(e) => set({ role: e.target.value })} className={SELECT}>
          <option value="">All roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r[0].toUpperCase() + r.slice(1)}
            </option>
          ))}
        </select>
        <select aria-label="Status" value={filters.status} onChange={(e) => set({ status: e.target.value })} className={SELECT}>
          <option value="">All statuses</option>
          {USER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <label className="col-span-2 flex items-center gap-2 text-sm sm:col-span-1">
          <input type="checkbox" checked={filters.locked} onChange={(e) => set({ locked: e.target.checked })} className="size-4 accent-primary" />
          Locked only
        </label>
      </div>

      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}

      {/* Phones: cards */}
      <ul className="mt-6 space-y-3 md:hidden">
        {data?.items.map((u) => (
          <li key={u.id} className="surface-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold">{u.name}</p>
                <p className="truncate text-xs text-ink-soft">{u.email}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <StatusBadge status={u.status} />
                {u.lockedAt && <LockedBadge />}
                {!u.emailVerifiedAt && <UnverifiedBadge />}
              </div>
            </div>
            <p className="mt-2 text-xs text-ink-soft">
              <span className="capitalize">{u.role}</span> · joined {new Date(u.createdAt).toLocaleDateString('en-IN')}
            </p>
            {u.id !== me?.id && (u.lockedAt || !u.emailVerifiedAt || u.totpEnabledAt || STATUS_TRANSITIONS[u.status].length > 0) && (
              <div className="mt-3 flex flex-wrap gap-2">
                {extraActions(u)}
                {u.lockedAt && (
                  <Button size="sm" disabled={busyId === u.id} onClick={() => unlock(u)}>
                    Unlock
                  </Button>
                )}
                {STATUS_TRANSITIONS[u.status].map((s) => (
                  <Button key={s} variant={s === 'active' ? 'secondary' : 'danger'} size="sm" disabled={busyId === u.id} onClick={() => changeStatus(u, s)}>
                    {ACTION_LABEL[s]}
                  </Button>
                ))}
              </div>
            )}
          </li>
        ))}
        {data?.items.length === 0 && <li className="rounded-2xl border border-dashed border-ink/15 p-6 text-center text-sm text-ink-soft">No users match these filters.</li>}
      </ul>

      {/* Tablets and up: table */}
      <div className="mt-6 hidden overflow-x-auto surface-card md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-canvas text-xs text-ink-soft">
            <tr>
              <th className="px-4 py-3 font-semibold">Name</th>
              <th className="px-4 py-3 font-semibold">Role</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Joined</th>
              <th className="px-4 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data?.items.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-3">
                  <p className="font-semibold">{u.name}</p>
                  <p className="text-xs text-ink-soft">{u.email}</p>
                </td>
                <td className="px-4 py-3 capitalize">{u.role}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={u.status} />
                    {u.lockedAt && <LockedBadge />}
                    {!u.emailVerifiedAt && <UnverifiedBadge />}
                  </div>
                </td>
                <td className="px-4 py-3 text-ink-soft">{new Date(u.createdAt).toLocaleDateString('en-IN')}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap justify-end gap-2">
                    {u.id === me?.id ? (
                      <span className="text-xs text-ink-soft">You</span>
                    ) : (
                      <>
                        {extraActions(u)}
                        {u.lockedAt && (
                          <Button size="sm" disabled={busyId === u.id} onClick={() => unlock(u)}>
                            Unlock
                          </Button>
                        )}
                        {STATUS_TRANSITIONS[u.status].map((s) => (
                          <Button
                            key={s}
                            variant={s === 'active' ? 'secondary' : 'danger'}
                            size="sm"
                            disabled={busyId === u.id}
                            onClick={() => changeStatus(u, s)}
                          >
                            {ACTION_LABEL[s]}
                          </Button>
                        ))}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {data?.items.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-ink-soft">
                  No users match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {data && data.total > data.pageSize && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-soft">
          <span>
            Page {data.page} of {pages} · {data.total} users
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={data.page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}>
              Previous
            </Button>
            <Button variant="secondary" disabled={data.page >= pages} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}>
              Next
            </Button>
          </div>
        </div>
      )}
    </Page>
  );
}

export default function AdminUsersPage() {
  return (
    <AppShell>
      <RequireAuth roles={['admin']}>
        <UsersTable />
      </RequireAuth>
    </AppShell>
  );
}
