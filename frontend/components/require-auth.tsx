'use client';

import type { Role } from '@haas/shared';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { Alert, Spinner } from './ui';

/** UI-only gate for a better experience. The API enforces every rule on its own. */
export function RequireAuth({ roles, children }: { roles?: Role[]; children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);

  if (loading || !user) return <Spinner />;
  if (roles && !roles.includes(user.role)) {
    return (
      <div className="mx-auto max-w-lg py-16">
        <Alert>You do not have access to this page.</Alert>
      </div>
    );
  }
  return <>{children}</>;
}
