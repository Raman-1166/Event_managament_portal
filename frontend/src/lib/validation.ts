// Mirrors the backend's register/login rules so most mistakes are caught before a round trip.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const utf8Length = (value: string) => new TextEncoder().encode(value).length;

export function validateEmail(value: string): string | undefined {
  const email = value.trim();
  if (!email) return 'Enter your email address.';
  if (email.length > 254 || !EMAIL.test(email))
    return 'Enter a valid email address, like name@example.com.';
  return undefined;
}

export function validateName(value: string): string | undefined {
  const name = value.trim();
  if (!name) return 'Enter your name.';
  if (name.length > 100) return 'Name must be 100 characters or fewer.';
  return undefined;
}

/** Backend: at least 8 characters and at most 72 bytes (bcrypt ignores anything after byte 72). */
export function validateNewPassword(value: string): string | undefined {
  if (!value) return 'Enter a password.';
  if (value.length < 8) return 'Password must be at least 8 characters.';
  if (utf8Length(value) > 72) {
    return 'Password is too long: use at most 72 bytes (fewer characters if it has accents or emoji).';
  }
  return undefined;
}
