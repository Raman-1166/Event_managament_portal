import { z } from 'zod';
import {
  CREATABLE_EVENT_STATUSES,
  DEFAULT_EVENT_SORT,
  EVENT_SORTS,
  EVENT_STATUSES,
  EVENT_TIMEFRAMES, // [P4]
  MAX_DESCRIPTION_LENGTH,
  MAX_IMAGE_URL_LENGTH,
  type EventSort,
  type EventStatus,
  type EventTimeframe, // [P4]
} from '../config/eventRules';

/** Parsed-protocol check (also accepts HTTPS://). try/catch instead of URL.canParse: works on any Node. */
function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Free text; an empty or blank value means "no description" (stored as NULL). null clears it on update. */
export const eventDescriptionSchema = z
  .string()
  .trim()
  .max(MAX_DESCRIPTION_LENGTH, `description must be at most ${MAX_DESCRIPTION_LENGTH} characters`)
  .transform((value) => (value === '' ? null : value))
  .nullable();

/**
 * Absolute https URL only. Blocks javascript:/data: (dangerous in an href) and http: (mixed content on an
 * https site). The URL is only stored, never fetched by the server, so there is no SSRF surface.
 */
export const eventImageUrlSchema = z
  .string()
  .trim()
  .max(MAX_IMAGE_URL_LENGTH, `imageUrl must be at most ${MAX_IMAGE_URL_LENGTH} characters`)
  .url('imageUrl must be an absolute URL')
  .refine(isHttpsUrl, 'imageUrl must be an https:// URL')
  .nullable();

export const eventStatusSchema = z.enum(EVENT_STATUSES);
export const creatableEventStatusSchema = z.enum(CREATABLE_EVENT_STATUSES);

/** Body of PUT /api/events/{id}/status. */
export const updateEventStatusSchema = z.object({ status: eventStatusSchema });

/** [P4] A user id, as sent in ?owner= or in the owner-change body. */
export const userIdSchema = z.string().trim().min(1, 'must not be empty').max(100, 'must be at most 100 characters');

const eventListQuerySchema = z.object({
  sort: z
    .enum(EVENT_SORTS, { errorMap: () => ({ message: `sort must be one of: ${EVENT_SORTS.join(', ')}` }) })
    .default(DEFAULT_EVENT_SORT),
  status: eventStatusSchema.optional(),
  // [P4] me | none (unassigned, admins) | a user id. Who may use which value: eventListScope().
  owner: userIdSchema.optional(),
  // [P4] upcoming | past | all — only GET /events/search uses it (GET /events is upcoming by definition).
  when: z
    .enum(EVENT_TIMEFRAMES, { errorMap: () => ({ message: `when must be one of: ${EVENT_TIMEFRAMES.join(', ')}` }) })
    .optional(),
});

export interface EventListQuery {
  sort: EventSort;
  status?: EventStatus;
  owner?: string;
  when?: EventTimeframe;
}

/** Reads `?sort=&status=&owner=&when=` (other keys are ignored). Throws ZodError -> 400. */
export function parseEventListQuery(query: Record<string, unknown>): EventListQuery {
  const { sort, status, owner, when } = eventListQuerySchema.parse({
    sort: query.sort,
    status: query.status,
    owner: query.owner,
    when: query.when,
  });
  // No undefined keys: callers spread this into service options.
  return { sort, ...(status ? { status } : {}), ...(owner ? { owner } : {}), ...(when ? { when } : {}) };
}

/** Like splitPageQuery: keeps the list keys away from a (possibly .strict()) search-filter schema. */
export function splitEventListQuery(query: Record<string, unknown>): {
  list: EventListQuery;
  filters: Record<string, unknown>;
} {
  const filters = { ...query };
  delete filters.sort;
  delete filters.status;
  delete filters.owner; // [P4]
  delete filters.when; // [P4]
  return { list: parseEventListQuery(query), filters };
}

/** [P4] Body of PUT /api/events/{id}/owner: a user id, or null to unassign. */
export const changeEventOwnerSchema = z.object({ ownerId: userIdSchema.nullable() });
