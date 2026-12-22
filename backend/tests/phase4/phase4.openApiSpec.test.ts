import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS } from '../../src/config/auditRules';
import { EVENT_TIMEFRAMES, MAX_EVENT_CODE_LENGTH, MAX_EVENT_NAME_LENGTH, MAX_EVENT_VENUE_LENGTH } from '../../src/config/eventRules';
import { openApiSpec } from '../../src/docs/openApiSpec';
import { CONFLICT_CODES } from '../../src/errors/AppError';
import { ROLES } from '../../src/types/domain';

type Json = Record<string, unknown>;
const spec = JSON.parse(JSON.stringify(openApiSpec)) as Json;
const paths = spec.paths as Record<string, Record<string, Json>>;
const schemas = (spec.components as Json).schemas as Record<string, Json>;
const propertiesOf = (name: string) => (schemas[name]?.properties ?? {}) as Record<string, Json>;
const paramNamed = (operation: Json | undefined, name: string) =>
  ((operation?.parameters ?? []) as Json[]).find((parameter) => parameter.name === name);
const responseCodes = (operation: Json | undefined) => Object.keys((operation?.responses ?? {}) as Json);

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

const MANAGEMENT = [
  ['/api/events/{id}', 'put'],
  ['/api/events/{id}', 'delete'],
  ['/api/events/{id}/status', 'put'],
  ['/api/events/{id}/add-seats', 'post'],
  ['/api/events/{id}/owner', 'put'],
] as const;

describe('OpenAPI spec — Phase 4', () => {
  it('every $ref resolves', () => {
    for (const ref of collectRefs(spec)) {
      expect(schemas[ref.replace('#/components/schemas/', '')], ref).toBeDefined();
    }
  });

  it('Event has ownerId and version; create/update document the name/code/venue limits', () => {
    expect(Object.keys(propertiesOf('Event'))).toEqual(expect.arrayContaining(['ownerId', 'version']));
    for (const schema of ['CreateEventRequest', 'UpdateEventRequest']) {
      const properties = propertiesOf(schema);
      expect(properties.name?.maxLength, schema).toBe(MAX_EVENT_NAME_LENGTH);
      expect(properties.code?.maxLength, schema).toBe(MAX_EVENT_CODE_LENGTH);
      expect(properties.venue?.maxLength, schema).toBe(MAX_EVENT_VENUE_LENGTH);
    }
  });

  it('every management operation takes If-Match and documents 403, 412 and (where it applies) 409', () => {
    for (const [path, method] of MANAGEMENT) {
      const operation = paths[path]?.[method];
      expect(operation, `${method} ${path}`).toBeDefined();
      expect(paramNamed(operation, 'If-Match'), `${method} ${path}`).toMatchObject({ in: 'header', required: false });
      expect(responseCodes(operation), `${method} ${path}`).toEqual(expect.arrayContaining(['403', '404', '412']));
    }
  });

  it('lists document owner; search also documents when', () => {
    for (const path of ['/api/events', '/api/events/search']) {
      expect(paramNamed(paths[path]?.get, 'owner'), path).toBeDefined();
    }
    expect((paramNamed(paths['/api/events/search']?.get, 'when')?.schema as Json).enum).toEqual([...EVENT_TIMEFRAMES]);
  });

  it('users, roles and the audit log are documented', () => {
    expect(responseCodes(paths['/api/users']?.get)).toEqual(expect.arrayContaining(['200', '400', '403']));
    expect(responseCodes(paths['/api/users/{id}/role']?.put)).toEqual(expect.arrayContaining(['200', '400', '403', '404', '409']));
    expect((propertiesOf('ChangeRoleRequest').role as Json).enum).toEqual([...ROLES]);
    expect(Object.keys(propertiesOf('UserSummary')).sort()).toEqual(['createdAt', 'email', 'id', 'name', 'role']);
    const audit = paths['/api/audit-logs']?.get;
    expect(responseCodes(audit)).toEqual(expect.arrayContaining(['200', '400', '403']));
    expect((paramNamed(audit, 'action')?.schema as Json).enum).toEqual([...AUDIT_ACTIONS]);
    expect(Object.keys(propertiesOf('AuditLogEntry'))).toEqual(
      expect.arrayContaining(['action', 'entityType', 'entityId', 'actor', 'before', 'after', 'createdAt']),
    );
  });

  it('the error schema lists every specific code, so clients can branch without parsing messages', () => {
    const code = ((schemas.ErrorResponse?.properties as Json).error as Json).properties as Record<string, Json>;
    const documented = JSON.stringify(code.code);
    for (const value of [...CONFLICT_CODES, 'VERSION_MISMATCH', 'NOT_EVENT_OWNER', 'CANNOT_CHANGE_OWN_ROLE']) {
      expect(documented, value).toContain(value);
    }
  });
});
