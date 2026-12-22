import { useRef, useState, type FormEvent } from 'react';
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
import { validateEmail, validateName, validateNewPassword } from '../lib/validation';

type Field = 'name' | 'email' | 'password';
type Errors = Partial<Record<Field, string>>;

export function RegisterPage() {
  usePageTitle('Create account');
  const { register } = useAuth();
  const [params] = useSearchParams();
  const next = params.get('next');
  const loginHref = next ? `/login?next=${encodeURIComponent(next)}` : '/login';

  const [values, setValues] = useState<Record<Field, string>>({
    name: '',
    email: '',
    password: '',
  });
  const [errors, setErrors] = useState<Errors>({});
  const [emailTaken, setEmailTaken] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const update = (field: Field) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [field]: e.target.value }));

  const focusFirst = (found: Errors) => {
    const fields = { name: nameRef, email: emailRef, password: passwordRef };
    const first = (['name', 'email', 'password'] as const).find((field) => found[field]);
    if (first) fields[first].current?.focus();
  };

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const found: Errors = {
      name: validateName(values.name),
      email: validateEmail(values.email),
      password: validateNewPassword(values.password),
    };
    setErrors(found);
    setFormError(null);
    setEmailTaken(false);
    if (found.name || found.email || found.password) return focusFirst(found);

    setPending(true);
    try {
      await register({
        name: values.name.trim(),
        email: values.email.trim(),
        password: values.password,
      });
    } catch (err) {
      const apiError = toApiError(err);
      const fields = apiError.fieldErrors();
      if (apiError.status === 409) {
        setErrors({ email: apiError.message });
        setEmailTaken(true);
        emailRef.current?.focus();
      } else if (fields.name || fields.email || fields.password) {
        const serverErrors = { name: fields.name, email: fields.email, password: fields.password };
        setErrors(serverErrors);
        focusFirst(serverErrors);
      } else {
        setFormError(apiError.message);
      }
      setPending(false);
    }
  }

  return (
    <AuthLayout>
      <PageHeading>Create your account</PageHeading>
      <p className="mt-2 text-muted">It takes less than a minute. No card needed.</p>

      <form onSubmit={handleSubmit} noValidate autoComplete="off" className="mt-6 space-y-5">
        {formError ? <Alert tone="error">{formError}</Alert> : null}
        <TextField
          ref={nameRef}
          label="Full name"
          name="name"
          autoComplete="name"
          maxLength={100}
          value={values.name}
          onChange={update('name')}
          error={errors.name}
        />
        <div>
          <TextField
            ref={emailRef}
            label="Email"
            type="email"
            name="email"
            autoComplete="off"
            inputMode="email"
            value={values.email}
            onChange={update('email')}
            error={errors.email}
          />
          {emailTaken ? (
            <p className="mt-1.5 text-sm">
              <Link
                to={loginHref}
                className="font-semibold text-accent-ink underline underline-offset-4"
              >
                Log in instead
              </Link>
            </p>
          ) : null}
        </div>
        <PasswordField
          ref={passwordRef}
          label="Password"
          name="password"
          autoComplete="new-password"
          hint="At least 8 characters."
          value={values.password}
          onChange={update('password')}
          error={errors.password}
        />
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? (
            <>
              <Spinner />
              Creating account…
            </>
          ) : (
            'Create account'
          )}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{' '}
        <Link
          to={loginHref}
          className="font-semibold text-accent-ink underline decoration-accent/40 underline-offset-4 hover:decoration-accent"
        >
          Log in
        </Link>
      </p>
    </AuthLayout>
  );
}
