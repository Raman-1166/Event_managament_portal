import { describe, expect, it } from 'vitest';
import {
  activeFilterCount,
  parseEventQuery,
  toApiRequest,
  toSearchParams,
  validateFilters,
  type EventQuery,
} from './eventQuery';

const NOW = new Date('2027-01-15T04:30:00.000Z');
const IST = 'Asia/Kolkata';
const parse = (qs: string) => parseEventQuery(new URLSearchParams(qs));

describe('parseEventQuery (URL -> query)', () => {
  it('reads every supported parameter', () => {
    expect(
      parse(
        'q=jazz&venue=Raipur&category=concert&from=2027-01-20&to=2027-01-31&min=500&max=2000&sort=-ticketPrice&page=2&past=1',
      ),
    ).toEqual({
      q: 'jazz',
      venue: 'Raipur',
      category: 'concert',
      from: '2027-01-20',
      to: '2027-01-31',
      min: '500',
      max: '2000',
      sort: '-ticketPrice',
      page: 2,
      includePast: true,
    });
  });

  it('uses defaults for a bare URL', () => {
    expect(parse('')).toEqual({
      q: '',
      venue: '',
      category: '',
      from: '',
      to: '',
      min: '',
      max: '',
      sort: 'dateTime',
      page: 1,
      includePast: false,
    });
  });

  it('drops values the API would reject (so a hand-edited URL never causes a 400)', () => {
    const query = parse(
      'category=opera&sort=popularity&page=abc&min=-5&max=1e3&from=2027-02-30&to=tomorrow',
    );
    expect(query.category).toBe('');
    expect(query.sort).toBe('dateTime');
    expect(query.page).toBe(1);
    expect(query.min).toBe('');
    expect(query.max).toBe('');
    expect(query.from).toBe('');
    expect(query.to).toBe('');
  });

  it('only accepts whole positive page numbers', () => {
    expect(parse('page=0').page).toBe(1);
    expect(parse('page=-2').page).toBe(1);
    expect(parse('page=1.5').page).toBe(1);
    expect(parse('page=3').page).toBe(3);
  });

  it('trims text filters', () => {
    expect(parse('q=%20%20rock%20&venue=%20').q).toBe('rock');
    expect(parse('venue=%20').venue).toBe('');
  });
});

describe('toSearchParams (query -> URL)', () => {
  it('omits defaults so URLs stay short and shareable', () => {
    expect(toSearchParams(parse('')).toString()).toBe('');
    expect(toSearchParams(parse('q=jazz&page=1&sort=dateTime')).toString()).toBe('q=jazz');
  });

  it('round-trips', () => {
    const qs =
      'q=jazz&venue=Raipur&category=sports&from=2027-01-20&to=2027-01-31&min=500&max=2000&past=1&sort=name&page=3';
    expect(parse(toSearchParams(parse(qs)).toString())).toEqual(parse(qs));
  });
});

describe('toApiRequest (query -> backend call)', () => {
  it('uses GET /events (upcoming only) when nothing is filtered', () => {
    expect(toApiRequest(parse('page=2'), { now: NOW, timeZone: IST, pageSize: 12 })).toEqual({
      endpoint: '/events',
      params: { page: 2, pageSize: 12, status: 'PUBLISHED' },
    });
  });

  it('always asks for PUBLISHED events: admins would otherwise get drafts in the guest list', () => {
    for (const query of ['', 'q=jazz', 'past=1&category=sports']) {
      expect(
        toApiRequest(parse(query), { now: NOW, timeZone: IST, pageSize: 12 }).params.status,
      ).toBe('PUBLISHED');
    }
  });

  it('sends a non-default sort', () => {
    expect(
      toApiRequest(parse('sort=-ticketPrice'), { now: NOW, timeZone: IST, pageSize: 12 }),
    ).toEqual({
      endpoint: '/events',
      params: { page: 1, pageSize: 12, status: 'PUBLISHED', sort: '-ticketPrice' },
    });
  });

  it('uses /events/search for filters and keeps results upcoming by default (dateFrom = now)', () => {
    expect(
      toApiRequest(parse('q=jazz&category=concert'), { now: NOW, timeZone: IST, pageSize: 12 }),
    ).toEqual({
      endpoint: '/events/search',
      params: {
        page: 1,
        pageSize: 12,
        status: 'PUBLISHED',
        name: 'jazz',
        category: 'concert',
        dateFrom: '2027-01-15T04:30:00.000Z',
      },
    });
  });

  it('includes past events on request', () => {
    const { params } = toApiRequest(parse('q=jazz&past=1'), {
      now: NOW,
      timeZone: IST,
      pageSize: 12,
    });
    expect(params).not.toHaveProperty('dateFrom');
  });

  it('turns calendar days into the venue-time-zone day range', () => {
    const { params } = toApiRequest(parse('from=2027-01-20&to=2027-01-31'), {
      now: NOW,
      timeZone: IST,
      pageSize: 12,
    });
    expect(params).toMatchObject({
      dateFrom: '2027-01-19T18:30:00.000Z',
      dateTo: '2027-01-31T18:29:59.999Z',
    });
  });

  it('converts rupee price filters to paise', () => {
    const { params } = toApiRequest(parse('min=499.5&max=2000'), {
      now: NOW,
      timeZone: IST,
      pageSize: 12,
    });
    expect(params).toMatchObject({ minPrice: 49_950, maxPrice: 200_000 });
  });

  it('sends a venue filter', () => {
    const { endpoint, params } = toApiRequest(parse('venue=Raipur'), {
      now: NOW,
      timeZone: IST,
      pageSize: 12,
    });
    expect(endpoint).toBe('/events/search');
    expect(params).toMatchObject({ venue: 'Raipur' });
  });
});

describe('activeFilterCount', () => {
  it('counts the filters behind "More filters" (not the search box, category or sort)', () => {
    expect(activeFilterCount(parse('q=jazz&category=concert&sort=name'))).toBe(0);
    expect(activeFilterCount(parse('venue=Raipur&from=2027-01-20&min=100&past=1'))).toBe(4);
  });
});

describe('validateFilters', () => {
  const draft = (overrides: Partial<EventQuery>): EventQuery => ({ ...parse(''), ...overrides });

  it('accepts an empty or sensible draft', () => {
    expect(validateFilters(draft({}))).toEqual({});
    expect(
      validateFilters(draft({ min: '100', max: '100', from: '2027-01-20', to: '2027-01-20' })),
    ).toEqual({});
  });

  it('rejects inverted ranges', () => {
    expect(validateFilters(draft({ min: '500', max: '100' }))).toEqual({
      max: 'Max price must be at least the min price.',
    });
    expect(validateFilters(draft({ from: '2027-02-01', to: '2027-01-20' }))).toEqual({
      to: 'The end date must be on or after the start date.',
    });
  });

  it('rejects prices that are not amounts in rupees', () => {
    expect(validateFilters(draft({ min: '-1' }))).toEqual({
      min: 'Enter an amount in rupees, like 500.',
    });
    expect(validateFilters(draft({ max: '12.345' }))).toEqual({
      max: 'Enter an amount in rupees, like 500.',
    });
  });
});
