import { z } from 'zod';
import {
  DEFAULT_CURRENCY,
  DEFAULT_EVENT_STATUS,
  MAX_EVENT_CAPACITY,
  MAX_EVENT_CODE_LENGTH,
  MAX_EVENT_NAME_LENGTH,
  MAX_EVENT_VENUE_LENGTH,
  MAX_INT32,
  SUPPORTED_CURRENCIES,
} from '../config/eventRules';
import { EVENT_CATEGORIES } from '../types/domain';
import { positiveIntField } from './commonSchemas';
import {
  creatableEventStatusSchema,
  eventDescriptionSchema,
  eventImageUrlSchema,
} from './eventFieldSchemas';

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
  code: z
    .string()
    .trim()
    .min(1, 'Event code is required')
    .max(MAX_EVENT_CODE_LENGTH, `code must be at most ${MAX_EVENT_CODE_LENGTH} characters`),
  name: z
    .string()
    .trim()
    .min(1, 'Event name is required')
    .max(MAX_EVENT_NAME_LENGTH, `name must be at most ${MAX_EVENT_NAME_LENGTH} characters`),
  venue: z
    .string()
    .trim()
    .min(1, 'Venue is required')
    .max(MAX_EVENT_VENUE_LENGTH, `venue must be at most ${MAX_EVENT_VENUE_LENGTH} characters`),
  category: categorySchema,
  dateTime: isoDateSchema,
  ticketPrice: z
    .number()
    .int('Ticket price must be an integer')
    .min(0, 'Ticket price must be >= 0')
    .max(MAX_INT32, 'Ticket price exceeds maximum supported value'),
  seatsAvailable: z
    .number()
    .int('Seats available must be an integer')
    .min(0, 'Seats available must be >= 0')
    .max(MAX_EVENT_CAPACITY, `Seats available must be at most ${MAX_EVENT_CAPACITY}`),
  currency: z.enum(SUPPORTED_CURRENCIES).default(DEFAULT_CURRENCY),
  description: eventDescriptionSchema.optional(),
  imageUrl: eventImageUrlSchema.optional(),
  status: creatableEventStatusSchema.default(DEFAULT_EVENT_STATUS),
});

export const updateEventSchema = createEventSchema
  .omit({ seatsAvailable: true, currency: true, status: true })
  .extend({
    currency: z.enum(SUPPORTED_CURRENCIES),
    totalSeats: z
      .number()
      .int('Total seats must be an integer')
      .min(0, 'Total seats must be >= 0')
      .max(MAX_EVENT_CAPACITY, `Total seats must be at most ${MAX_EVENT_CAPACITY}`),
  })
  .partial();

export const addSeatsSchema = z.object({
  seats: positiveIntField('seats').max(
    MAX_EVENT_CAPACITY,
    `seats must be at most ${MAX_EVENT_CAPACITY}`,
  ),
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
