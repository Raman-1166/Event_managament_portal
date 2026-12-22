import { describe, expect, it } from 'vitest';
import {
  ADMIN_PAGE_SIZE,
  adminEventsHref,
  emptyAdminQuery,
  parseAdminEventQuery,
  toAdminListParams,
} from './adminEventQuery';

const parse = (search: string) => parseAdminEventQuery(new URLSearchParams(search));

describe('admin events list query (lives in the URL, like the guest list)', () => {
  it('reads the search text, status, sort and page', () => {
    expect(parse('q=%20jazz%20&status=DRAFT&sort=-createdAt&page=2')).toEqual({
      q: 'jazz',
      status: 'DRAFT',
      sort: '-createdAt',
      page: 2,
    });
  });

  it('falls back to defaults for values the API would reject', () => {
    expect(parse('status=ARCHIVED&sort=price&page=-1')).toEqual(emptyAdminQuery());
    expect(parse('status=draft&page=2.5')).toEqual(emptyAdminQuery());
    expect(emptyAdminQuery()).toEqual({ q: '', status: '', sort: 'dateTime', page: 1 });
  });

  it('builds short, shareable /admin links (defaults left out)', () => {
    expect(adminEventsHref(emptyAdminQuery())).toBe('/admin');
    expect(adminEventsHref({ q: 'jazz night', status: 'PUBLISHED', sort: 'name', page: 3 })).toBe(
      '/admin?q=jazz+night&status=PUBLISHED&sort=name&page=3',
    );
  });

  it('round-trips through the URL', () => {
    const query = { q: 'gala', status: 'COMPLETED', sort: '-dateTime', page: 4 } as const;
    expect(parse(adminEventsHref(query).split('?')[1] ?? '')).toEqual(query);
  });

  it('asks /events/search for every status and date unless a status is chosen', () => {
    expect(toAdminListParams(emptyAdminQuery())).toEqual({ page: 1, pageSize: ADMIN_PAGE_SIZE });
    expect(toAdminListParams({ q: 'jazz', status: 'DRAFT', sort: '-name', page: 2 })).toEqual({
      page: 2,
      pageSize: ADMIN_PAGE_SIZE,
      sort: '-name',
      name: 'jazz',
      status: 'DRAFT',
    });
    expect(ADMIN_PAGE_SIZE).toBe(20);
  });
});
