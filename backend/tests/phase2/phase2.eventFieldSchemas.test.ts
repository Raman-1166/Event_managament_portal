import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import {
  creatableEventStatusSchema,
  eventDescriptionSchema,
  eventImageUrlSchema,
  parseEventListQuery,
  splitEventListQuery,
  updateEventStatusSchema,
} from '../../src/validation/eventFieldSchemas';

describe('imageUrl', () => {
  it('accepts an absolute https URL (trimmed) and null', () => {
    expect(eventImageUrlSchema.parse('  https://cdn.example.com/poster.jpg ')).toBe('https://cdn.example.com/poster.jpg');
    expect(eventImageUrlSchema.parse(null)).toBeNull();
  });

  it('accepts exactly 2048 characters', () => {
    const url = `https://cdn.example.com/${'a'.repeat(2048 - 24)}`;
    expect(url).toHaveLength(2048);
    expect(eventImageUrlSchema.parse(url)).toBe(url);
  });

  it.each([
    ['http (mixed content)', 'http://cdn.example.com/poster.jpg'],
    ['javascript:', 'javascript:alert(1)'],
    ['data:', 'data:image/png;base64,AAAA'],
    ['relative', '/images/poster.jpg'],
    ['not a URL', 'poster'],
    ['longer than 2048 characters', `https://cdn.example.com/${'a'.repeat(2048)}`],
  ])('rejects %s', (_label, value) => {
    expect(eventImageUrlSchema.safeParse(value).success).toBe(false);
  });
});

describe('description', () => {
  it('trims, and an empty or blank value means "no description" (null)', () => {
    expect(eventDescriptionSchema.parse('  An evening of jazz.  ')).toBe('An evening of jazz.');
    expect(eventDescriptionSchema.parse('')).toBeNull();
    expect(eventDescriptionSchema.parse('   ')).toBeNull();
    expect(eventDescriptionSchema.parse(null)).toBeNull();
  });

  it('allows 2000 characters and rejects more', () => {
    expect(eventDescriptionSchema.parse('d'.repeat(2000))).toHaveLength(2000);
    expect(eventDescriptionSchema.safeParse('d'.repeat(2001)).success).toBe(false);
  });
});

describe('status bodies', () => {
  it('a new event can start as DRAFT or PUBLISHED, never COMPLETED', () => {
    expect(creatableEventStatusSchema.parse('DRAFT')).toBe('DRAFT');
    expect(creatableEventStatusSchema.parse('PUBLISHED')).toBe('PUBLISHED');
    expect(creatableEventStatusSchema.safeParse('COMPLETED').success).toBe(false);
  });

  it('PUT /status takes one of the three statuses', () => {
    expect(updateEventStatusSchema.parse({ status: 'COMPLETED' })).toEqual({ status: 'COMPLETED' });
    expect(updateEventStatusSchema.safeParse({ status: 'ARCHIVED' }).success).toBe(false);
    expect(updateEventStatusSchema.safeParse({ status: 'published' }).success).toBe(false);
    expect(updateEventStatusSchema.safeParse({}).success).toBe(false);
  });
});

describe('list query: sort + status', () => {
  it('defaults to sort=dateTime and no status filter', () => {
    expect(parseEventListQuery({})).toEqual({ sort: 'dateTime', status: undefined });
  });

  it('reads sort and status', () => {
    expect(parseEventListQuery({ sort: '-ticketPrice', status: 'DRAFT' })).toEqual({ sort: '-ticketPrice', status: 'DRAFT' });
  });

  it.each([
    ['an unknown field', { sort: 'price' }],
    ['a repeated parameter', { sort: ['name', '-name'] }],
    ['an unknown status', { status: 'ARCHIVED' }],
  ])('rejects %s (-> 400 through the error handler)', (_label, query) => {
    expect(() => parseEventListQuery(query)).toThrow(ZodError);
  });

  it('the error lists the allowed sort values', () => {
    const result = (() => {
      try {
        parseEventListQuery({ sort: 'price' });
        return '';
      } catch (error) {
        return (error as ZodError).issues[0]?.message ?? '';
      }
    })();
    expect(result).toContain('dateTime, -dateTime, ticketPrice, -ticketPrice');
  });

  it('splitEventListQuery takes sort/status out of the search filters (page keys stay for splitPageQuery)', () => {
    expect(splitEventListQuery({ name: 'jazz', sort: 'name', status: 'PUBLISHED', page: '2' })).toEqual({
      list: { sort: 'name', status: 'PUBLISHED' },
      filters: { name: 'jazz', page: '2' },
    });
  });
});
