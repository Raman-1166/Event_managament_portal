import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toApiError } from '../api/errors';
import { useAuth } from '../auth/useAuth';
import { AuthLayout } from '../components/AuthLayout';
import { PageHeading } from '../components/PageHeading';
import { PasswordField } from '../components/PasswordField';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { Spinner } from '../components/ui/Spinner';
import { TextField } from '../components/ui/TextField';
import { usePageTitle } from '../lib/usePageTitle';
import { validateEmail } from '../lib/validation';

interface Errors {
  email?: string;
  password?: string;
}

interface LoginFormProps {
  login: (input: { email: string; password: string }) => Promise<void>;
}

function LoginForm({ login }: LoginFormProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const fieldKey = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    formRef.current?.reset();
  }, []);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const found: Errors = {
      email: validateEmail(email),
      password: password ? undefined : 'Enter your password.',
    };
    setErrors(found);
    setFormError(null);
    if (found.email) return emailRef.current?.focus();
    if (found.password) return passwordRef.current?.focus();

    setPending(true);
    try {
      await login({ email: email.trim(), password });
      setEmail('');
      setPassword('');
      formRef.current?.reset();
      // PublicOnlyRoute now sends the user on to ?next= (or home).
    } catch (err) {
      const apiError = toApiError(err);
      const fields = apiError.fieldErrors();
      if (fields.email || fields.password)
        setErrors({ email: fields.email, password: fields.password });
      else setFormError(apiError.message);
      setPassword('');
      setPending(false);
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      autoComplete="off"
      className="mt-6 space-y-5"
    >
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <TextField
        ref={emailRef}
        label="Email"
        type="email"
        name={`email-${fieldKey}`}
        autoComplete="off"
        inputMode="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={errors.email}
      />
      <PasswordField
        ref={passwordRef}
        label="Password"
        name={`password-${fieldKey}`}
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={errors.password}
      />
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? (
          <>
            <Spinner />
            Logging in…
          </>
        ) : (
          'Log in'
        )}
      </Button>
    </form>
  );
}

export function LoginPage() {
  usePageTitle('Log in');
  const { login, endReason } = useAuth();
  const [params] = useSearchParams();
  const next = params.get('next');

  return (
    <AuthLayout>
      <PageHeading>Welcome back</PageHeading>
      <p className="mt-2 text-muted">Log in to browse events and manage your bookings.</p>

      {endReason === 'expired' ? (
        <Alert tone="info" className="mt-6">
          Your session has expired. Please log in again.
        </Alert>
      ) : null}

      <LoginForm key={endReason ?? 'idle'} login={login} />

      <p className="mt-6 text-center text-sm text-muted">
        New here?{' '}
        <Link
          to={next ? `/register?next=${encodeURIComponent(next)}` : '/register'}
          className="font-semibold text-accent-ink underline decoration-accent/40 underline-offset-4 hover:decoration-accent"
        >
          Create an account
        </Link>
      </p>
    </AuthLayout>
  );
}
