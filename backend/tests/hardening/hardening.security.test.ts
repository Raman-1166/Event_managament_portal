import { createHash } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { openApiSpec, renderSwaggerHtml } from '../../src/docs/openApiSpec';
import {
  createAuthRateLimiter,
  createSecurityHeaders,
  externalScriptSources,
  inlineScriptHashes,
} from '../../src/middleware/security';

const BUNDLE = 'https://unpkg.com/swagger-ui-dist@5.36.0/swagger-ui-bundle.js';

function app() {
  const a = express();
  a.use(createSecurityHeaders({ docsHtml: renderSwaggerHtml() }));
  a.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  a.get('/api/docs', (_req, res) => {
    res.type('html').send(renderSwaggerHtml());
  });
  return a;
}

describe('security headers', () => {
  it('sets helmet headers and removes X-Powered-By', async () => {
    const res = await request(app()).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('CSP script-src = self + the exact pinned Swagger bundle + the exact inline bootstrap hash, nothing else', async () => {
    const html = renderSwaggerHtml();
    const inline = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
    const hash = `'sha256-${createHash('sha256').update(inline).digest('base64')}'`;

    const res = await request(app()).get('/api/docs');
    const csp = res.headers['content-security-policy'] as string;
    const scriptSrc = csp.split(';').find((d) => d.trim().startsWith('script-src'))?.trim();
    expect(scriptSrc).toBe(`script-src 'self' ${BUNDLE} ${hash}`);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(externalScriptSources(html)).toEqual([BUNDLE]);
    expect(inlineScriptHashes(html)).toEqual([hash]);
  });

  it('the same policy is sent on every path (works wherever the docs router serves the page)', async () => {
    const a = (await request(app()).get('/api/health')).headers['content-security-policy'];
    const b = (await request(app()).get('/api/docs')).headers['content-security-policy'];
    expect(a).toBe(b);
  });
});

describe('auth rate limiter', () => {
  it('answers 429 with the standard JSON error shape after the limit', async () => {
    const a = express();
    a.post('/api/auth/login', createAuthRateLimiter({ limit: 3, windowMs: 60_000 }), (_req, res) => {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } });
    });
    for (let i = 0; i < 3; i += 1) {
      expect((await request(a).post('/api/auth/login')).status).toBe(401);
    }
    const blocked = await request(a).post('/api/auth/login');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(blocked.headers.ratelimit).toBeDefined();
  });
});

describe('OpenAPI / Swagger hygiene', () => {
  it('uses a relative server URL so "Try it out" works on any host', () => {
    expect(openApiSpec.servers[0].url).toBe('/');
  });

  it('pins Swagger UI to an exact version with Subresource Integrity', () => {
    const html = renderSwaggerHtml();
    expect(html).toContain('swagger-ui-dist@5.36.0/swagger-ui-bundle.js');
    expect(html.match(/integrity="sha384-/g)).toHaveLength(2);
    expect(html.match(/crossorigin="anonymous"/g)).toHaveLength(2);
  });

  it('documents the new password policy', () => {
    expect(openApiSpec.components.schemas.RegisterRequest.properties.password.minLength).toBe(8);
  });
});
