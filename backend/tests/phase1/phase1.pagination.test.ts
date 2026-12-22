import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import {
  parsePageQuery,
  setPaginationHeaders,
  splitPageQuery,
  toSkipTake,
  type PageRequest,
} from '../../src/utils/pagination';

describe('parsePageQuery', () => {
  it('defaults to page 1 and 20 per page', () => {
    expect(parsePageQuery({})).toEqual({ page: 1, pageSize: 20 });
  });

  it('coerces query-string numbers', () => {
    expect(parsePageQuery({ page: '3', pageSize: '50' })).toEqual({ page: 3, pageSize: 50 });
  });

  it.each([
    [{ page: '0' }],
    [{ page: '-1' }],
    [{ page: '1.5' }],
    [{ page: 'abc' }],
    [{ page: ['1', '2'] }],
    [{ page: '1000001' }],
    [{ pageSize: '0' }],
    [{ pageSize: '101' }],
  ])('rejects %j with a ZodError (-> 400)', (query) => {
    expect(() => parsePageQuery(query)).toThrow(ZodError);
  });
});

describe('splitPageQuery / toSkipTake', () => {
  it('removes page keys so strict filter schemas never see them', () => {
    const { page, filters } = splitPageQuery({ category: 'concert', page: '2', pageSize: '5' });
    expect(page).toEqual({ page: 2, pageSize: 5 });
    expect(filters).toEqual({ category: 'concert' });
  });

  it('maps a 1-based page to skip/take', () => {
    expect(toSkipTake({ page: 1, pageSize: 20 })).toEqual({ skip: 0, take: 20 });
    expect(toSkipTake({ page: 3, pageSize: 10 })).toEqual({ skip: 20, take: 10 });
  });
});

function appWith(total: number) {
  const app = express();
  app.get('/api/events/search', (req, res) => {
    const page: PageRequest = parsePageQuery(req.query);
    setPaginationHeaders(req, res, page, total);
    res.json([]);
  });
  return app;
}

describe('setPaginationHeaders', () => {
  it('sets totals and RFC 8288 links that keep the other filters', async () => {
    const res = await request(appWith(45)).get('/api/events/search?category=concert&page=2&pageSize=20');
    expect(res.headers['x-total-count']).toBe('45');
    expect(res.headers['x-page']).toBe('2');
    expect(res.headers['x-page-size']).toBe('20');
    expect(res.headers['x-total-pages']).toBe('3');
    const link = res.headers.link as string;
    expect(link).toContain('</api/events/search?category=concert&page=1&pageSize=20>; rel="first"');
    expect(link).toContain('</api/events/search?category=concert&page=1&pageSize=20>; rel="prev"');
    expect(link).toContain('</api/events/search?category=concert&page=3&pageSize=20>; rel="next"');
    expect(link).toContain('</api/events/search?category=concert&page=3&pageSize=20>; rel="last"');
  });

  it('first page has no prev, last page has no next', async () => {
    const first = await request(appWith(45)).get('/api/events/search');
    expect(first.headers.link).not.toContain('rel="prev"');
    expect(first.headers.link).toContain('page=2&pageSize=20>; rel="next"');
    const last = await request(appWith(45)).get('/api/events/search?page=3');
    expect(last.headers.link).not.toContain('rel="next"');
  });

  it('a page past the end points prev at the real last page', async () => {
    const res = await request(appWith(45)).get('/api/events/search?page=9');
    expect(res.headers.link).toContain('page=3&pageSize=20>; rel="prev"');
    expect(res.headers.link).not.toContain('rel="next"');
  });

  it('empty result: 0 pages, links still valid', async () => {
    const res = await request(appWith(0)).get('/api/events/search');
    expect(res.headers['x-total-count']).toBe('0');
    expect(res.headers['x-total-pages']).toBe('0');
    expect(res.headers.link).toBe(
      '</api/events/search?page=1&pageSize=20>; rel="first", </api/events/search?page=1&pageSize=20>; rel="last"',
    );
  });
});
