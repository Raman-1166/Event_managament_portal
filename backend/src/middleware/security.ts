import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';

/** CSP `'sha256-…'` sources for every inline (attribute-less) <script> block in an HTML page. */
export function inlineScriptHashes(html: string): string[] {
  return Array.from(
    html.matchAll(/<script>([\s\S]*?)<\/script>/g),
    (match) => `'sha256-${createHash('sha256').update(match[1] ?? '', 'utf8').digest('base64')}'`,
  );
}

/** Exact URLs of external <script src="…"> tags (CSP allows that one file, not the whole CDN). */
export function externalScriptSources(html: string): string[] {
  return Array.from(html.matchAll(/<script\b[^>]*\bsrc="(https:\/\/[^"]+)"/g), (match) => match[1] ?? '');
}

export interface SecurityHeaderOptions {
  /** HTML of the Swagger UI page. Its external bundle and inline bootstrap script are allow-listed exactly. */
  docsHtml: string;
}

/**
 * Helmet defaults + the two scripts the Swagger UI page needs. Plain `helmet()` blanks the docs page
 * (CDN bundle and inline bootstrap are blocked). One global policy works whatever path the docs
 * router uses; for JSON API responses the CSP has no effect.
 */
export function createSecurityHeaders({ docsHtml }: SecurityHeaderOptions): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'", ...externalScriptSources(docsHtml), ...inlineScriptHashes(docsHtml)],
        upgradeInsecureRequests: null, // keep http://localhost docs working
      },
    },
  });
}

export interface AuthRateLimitOptions {
  windowMs?: number;
  limit?: number;
}

/** Brute-force / credential-stuffing brake for /api/auth/* (per client IP, in-memory store). */
export function createAuthRateLimiter({
  windowMs = 15 * 60 * 1000,
  limit = 20,
}: AuthRateLimitOptions = {}): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please try again later.' },
      });
    },
  });
}
