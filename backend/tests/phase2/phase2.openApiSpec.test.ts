import { describe, expect, it } from 'vitest';
import { EVENT_SORTS, EVENT_STATUSES } from '../../src/config/eventRules';
import { openApiSpec } from '../../src/docs/openApiSpec';

type Json = Record<string, unknown>;
const spec = JSON.parse(JSON.stringify(openApiSpec)) as Json;
const paths = spec.paths as Record<string, Record<string, Json>>;
const schemas = (spec.components as Json).schemas as Record<string, Json>;

function collectRefs(node: unknown, found: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((child) => collectRefs(child, found));
  else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') found.push(value);
      else collectRefs(value, found);
    }
  }
  return found;
}

const paramNamed = (operation: Json | undefined, name: string) =>
  ((operation?.parameters ?? []) as Json[]).find((parameter) => parameter.name === name);

describe('OpenAPI spec — Phase 2', () => {
  it('every $ref resolves', () => {
    for (const ref of collectRefs(spec)) {
      expect(schemas[ref.replace('#/components/schemas/', '')], ref).toBeDefined();
    }
  });

  it('Event has description, imageUrl and status', () => {
    const properties = schemas.Event?.properties as Json;
    expect(Object.keys(properties)).toEqual(expect.arrayContaining(['description', 'imageUrl', 'status']));
    expect((properties.status as Json).enum).toEqual([...EVENT_STATUSES]);
  });

  it('list and search document sort and status with the exact allowed values', () => {
    for (const path of ['/api/events', '/api/events/search']) {
      expect((paramNamed(paths[path]?.get, 'sort')?.schema as Json).enum).toEqual([...EVENT_SORTS]);
      expect((paramNamed(paths[path]?.get, 'status')?.schema as Json).enum).toEqual([...EVENT_STATUSES]);
    }
  });

  it('PUT /api/events/{id}/status is documented', () => {
    const operation = paths['/api/events/{id}/status']?.put;
    expect(operation).toBeDefined();
    expect(JSON.stringify(operation?.requestBody)).toContain('UpdateEventStatusRequest');
    expect(Object.keys(operation?.responses as Json)).toEqual(expect.arrayContaining(['200', '400', '404', '409']));
  });

  it('booking documents Idempotency-Key, the replay header, 404/422 and the 10-ticket cap', () => {
    const operation = paths['/api/events/{id}/book']?.post;
    expect(paramNamed(operation, 'Idempotency-Key')).toMatchObject({ in: 'header', required: false });
    const responses = operation?.responses as Record<string, Json>;
    expect(Object.keys(responses)).toEqual(expect.arrayContaining(['201', '400', '404', '422']));
    expect(JSON.stringify(responses['201'])).toContain('Idempotent-Replayed');
    const tickets = (schemas.BookTicketsRequest?.properties as Json).tickets as Json;
    expect(tickets.maximum).toBe(10);
  });
});
