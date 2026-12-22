import { PageHeading } from '../components/PageHeading';
import { ButtonLink } from '../components/ui/Button';
import { usePageTitle } from '../lib/usePageTitle';

export function NotFoundPage() {
  usePageTitle('Page not found');
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-20 text-center">
      <p aria-hidden="true" className="font-display text-8xl font-semibold text-accent-ink">
        404
      </p>
      <PageHeading className="mt-4">Page not found</PageHeading>
      <p className="mt-3 text-muted">The page you’re looking for doesn’t exist or has moved.</p>
      <ButtonLink to="/" className="mt-8">
        Back to events
      </ButtonLink>
    </div>
  );
}
