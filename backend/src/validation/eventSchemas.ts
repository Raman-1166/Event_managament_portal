import { z } from 'zod';
import { EVENT_CATEGORIES } from '../types/domain';

function emptyToUndefined(value: unknown): unknown {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}

const isoDateSchema = z
  .string()
  .trim()
  .refine(
    (value) => /^\d{4}-\d{2}-\d{2}/.test(value) && !Number.isNaN(Date.parse(value)),
    'dateTime must be a valid ISO date string',
  )
  .transform((value) => new Date(value));

const categorySchema = z.enum(EVENT_CATEGORIES, {
  errorMap: () => ({
    message: `Category must be one of: ${EVENT_CATEGORIES.join(', ')}`,
  }),
});

export const createEventSchema = z.object({
  code: z.string().trim().min(1, 'Event code is required').max(50, 'Event code is too long'),
  name: z.string().trim().min(1, 'Event name is required').max(150, 'Event name is too long'),
  venue: z.string().trim().min(1, 'Venue is required').max(150, 'Venue is too long'),
  category: categorySchema,
  dateTime: isoDateSchema,
  ticketPrice: z
    .number()
    .int('Ticket price must be an integer')
    .min(0, 'Ticket price must be >= 0'),
  seatsAvailable: z
    .number()
    .int('Seats available must be an integer')
    .min(0, 'Seats available must be >= 0'),
});

export const updateEventSchema = createEventSchema.partial();

export const addSeatsSchema = z.object({
  seats: z
    .number({
      required_error: 'seats is required',
      invalid_type_error: 'seats must be an integer',
    })
    .int('seats must be an integer')
    .min(1, 'seats must be at least 1'),
});

const optionalQueryString = z.preprocess(emptyToUndefined, z.string().trim().optional());
const optionalQueryDate = z.preprocess(emptyToUndefined, isoDateSchema.optional());

const optionalQueryInt = z.preprocess((value) => {
  const cleaned = emptyToUndefined(value);
  if (cleaned === undefined) {
    return undefined;
  }
  if (typeof cleaned === 'number') {
    return cleaned;
  }
  if (typeof cleaned === 'string' && /^-?\d+$/.test(cleaned.trim())) {
    return Number(cleaned.trim());
  }
  return Number.NaN;
}, z.number().int('Price filter must be a valid integer').min(0, 'Price filter must be >= 0').optional());

export const searchEventsQuerySchema = z
  .object({
    name: optionalQueryString,
    venue: optionalQueryString,
    category: z.preprocess(emptyToUndefined, categorySchema.optional()),
    dateFrom: optionalQueryDate,
    dateTo: optionalQueryDate,
    minPrice: optionalQueryInt,
    maxPrice: optionalQueryInt,
  })
  .refine((q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice, {
    message: 'minPrice cannot be greater than maxPrice',
  })
  .refine((q) => q.dateFrom === undefined || q.dateTo === undefined || q.dateFrom <= q.dateTo, {
    message: 'dateFrom cannot be after dateTo',
  });
