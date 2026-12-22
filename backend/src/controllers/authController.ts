import type { Request, Response } from 'express';
import { z } from 'zod';
import { AppError, UnauthorizedError } from '../errors/AppError';
import type { AuthService } from '../services/authService';
import { INVALID_CREDENTIALS_MESSAGE } from '../services/credentialVerifier';

/** bcrypt only uses the first 72 BYTES of a password; anything after that is silently ignored. */
const BCRYPT_MAX_PASSWORD_BYTES = 72;
/** NIST SP 800-63B minimum. Was 6 — keep the OpenAPI spec and the frontend form in sync. */
const MIN_PASSWORD_LENGTH = 8;

/** Lower-cased so "Alice@X.com" and "alice@x.com" are the same account (the DB index is case-sensitive). */
const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Valid email is required')
  .max(254, 'Email is too long');

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100, 'Name is too long'),
  email: emailSchema,
  password: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
    .refine((value) => Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_PASSWORD_BYTES, {
      message: `Password must be at most ${BCRYPT_MAX_PASSWORD_BYTES} bytes`,
    }),
});

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required'),
});

/**
 * "Unknown email" and "wrong password" must be indistinguishable, or the login form tells anyone
 * which emails have accounts. Whatever 401/404 the service raises becomes the same 401 + message.
 * Other errors (validation, 5xx) pass through unchanged.
 */
function toUniformLoginError(err: unknown): unknown {
  if (err instanceof AppError && (err.statusCode === 401 || err.statusCode === 404)) {
    return new UnauthorizedError(INVALID_CREDENTIALS_MESSAGE);
  }
  return err;
}

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  register = async (req: Request, res: Response): Promise<void> => {
    const payload = registerSchema.parse(req.body);
    const result = await this.authService.register(payload);
    res.status(201).json(result);
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const payload = loginSchema.parse(req.body);
    let result: Awaited<ReturnType<AuthService['login']>>;
    try {
      result = await this.authService.login(payload);
    } catch (err) {
      throw toUniformLoginError(err);
    }
    res.status(200).json(result);
  };
}
