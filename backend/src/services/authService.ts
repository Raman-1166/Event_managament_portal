import bcrypt from 'bcrypt';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { ConflictError } from '../errors/AppError';
import type { UserRecord, UserRepository } from '../repositories/userRepository';
import { CredentialVerifier } from './credentialVerifier';

export interface AuthServiceConfig {
  jwtSecret: string;
  jwtExpiresIn: string;
  saltRounds?: number;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: Date;
}

export interface AuthResult {
  token: string;
  user: SafeUser;
}

const DEFAULT_SALT_ROUNDS = 10;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function toSafeUser(user: UserRecord): SafeUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export class AuthService {
  private readonly saltRounds: number;
  private readonly credentials: CredentialVerifier;

  constructor(
    private readonly userRepo: UserRepository,
    private readonly config: AuthServiceConfig,
  ) {
    this.saltRounds = config.saltRounds ?? DEFAULT_SALT_ROUNDS;
    this.credentials = new CredentialVerifier({
      hash: (plain) => bcrypt.hash(plain, this.saltRounds),
      compare: (plain, hash) => bcrypt.compare(plain, hash),
    });
  }

  async register(input: RegisterInput): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    const existing = await this.userRepo.findByEmail(email);
    if (existing) {
      throw new ConflictError('An account with this email already exists', 'EMAIL_TAKEN');
    }

    const passwordHash = await bcrypt.hash(input.password, this.saltRounds);
    // Registration always creates a standard USER regardless of caller payload.
    const user = await this.userRepo.create({
      name: input.name.trim(),
      email,
      passwordHash,
      role: 'USER',
    });

    return this.buildAuthResult(user);
  }

  async login(input: LoginInput): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    const user = await this.userRepo.findByEmail(email);
    const verified = await this.credentials.verify(user, input.password);
    return this.buildAuthResult(verified);
  }

  private buildAuthResult(user: UserRecord): AuthResult {
    return {
      token: this.signToken(user),
      user: toSafeUser(user),
    };
  }

  private signToken(user: UserRecord): string {
    return jwt.sign({ sub: user.id, email: user.email, role: user.role }, this.config.jwtSecret, {
      expiresIn: this.config.jwtExpiresIn,
      jwtid: randomUUID(),
    } as SignOptions);
  }
}
