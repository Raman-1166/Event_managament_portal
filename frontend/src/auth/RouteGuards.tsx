import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { PageHeading } from '../components/PageHeading';
import { ButtonLink } from '../components/ui/Button';
import { usePageTitle } from '../lib/usePageTitle';
import { safeRedirectPath } from '../lib/safeRedirect';
import { useAuth } from './useAuth';

/** Every event and booking endpoint needs a token, so the app itself is behind login. */
export function RequireAuth() {
  const { user, endReason } = useAuth();
  const location = useLocation();

  if (!user) {
    // After an explicit logout, don't send the next user back to the previous user's page.
    if (endReason === 'logout') return <Navigate to="/login" replace />;
    const here = `${location.pathname}${location.search}${location.hash}`;
    return (
      <Navigate to={here === '/' ? '/login' : `/login?next=${encodeURIComponent(here)}`} replace />
    );
  }
  return <Outlet />;
}

/** Login/register: a signed-in user goes on to ?next= (same-app paths only) or home. */
export function PublicOnlyRoute() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  if (user) return <Navigate to={safeRedirectPath(params.get('next'))} replace />;
  return <Outlet />;
}

function AdminsOnly() {
  usePageTitle('Admins only');
  return (
    <div className="mx-auto max-w-xl px-4 py-16 sm:px-6">
      <PageHeading>Admins only</PageHeading>
      <p className="mt-4 text-muted">
        Your account can book tickets but can’t manage events. If you should have access, ask an
        administrator.
      </p>
      <ButtonLink to="/" className="mt-8">
        Back to events
      </ButtonLink>
    </div>
  );
}

/**
 * Inside RequireAuth. Only hides the admin screens: the role comes from the stored session, so the
 * backend's role check on every admin endpoint is what actually protects them.
 */
export function RequireAdmin() {
  const { user } = useAuth();
  if (user?.role !== 'ADMIN') return <AdminsOnly />;
  return <Outlet />;
}
