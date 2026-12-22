import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../config/auditRules';
import { DEFAULT_CANCELLATION_CUTOFF_HOURS, MAX_TICKETS_PER_BOOKING } from '../config/bookingRules';
import {
  CREATABLE_EVENT_STATUSES,
  DEFAULT_EVENT_SORT,
  DEFAULT_EVENT_STATUS,
  EVENT_SORTS,
  EVENT_STATUSES,
  EVENT_TIMEFRAMES,
  MAX_DESCRIPTION_LENGTH,
  MAX_EVENT_CODE_LENGTH,
  MAX_EVENT_NAME_LENGTH,
  MAX_EVENT_VENUE_LENGTH,
  MAX_IMAGE_URL_LENGTH,
} from '../config/eventRules';
import { CONFLICT_CODES, FORBIDDEN_CODES } from '../errors/AppError';
import { ROLES } from '../types/domain';

function jsonBody(schemaRef: string) {
  return {
    required: true,
    content: {
      'application/json': {
        schema: { $ref: `#/components/schemas/${schemaRef}` },
      },
    },
  };
}

const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string' } } as const;

const pageParams = [
  { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
  { name: 'pageSize', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
] as const;

/** Sorting + status filter for the event lists. */
const listParams = [
  {
    name: 'sort',
    in: 'query',
    description: 'Field to sort by; a leading "-" sorts descending. Ties are broken by id. name uses the DB collation.',
    schema: { type: 'string', enum: [...EVENT_SORTS], default: DEFAULT_EVENT_SORT },
  },
  {
    name: 'status',
    in: 'query',
    description:
      'Admins: filter by status (default: all). Organizers: any status together with owner=me, otherwise PUBLISHED. ' +
      'Users always get PUBLISHED; asking for another status is a 403.',
    schema: { type: 'string', enum: [...EVENT_STATUSES] },
  },
] as const;

const descriptionField = {
  type: 'string',
  nullable: true,
  maxLength: MAX_DESCRIPTION_LENGTH,
  description: 'Plain text; "" or null = no description',
} as const;

const imageUrlField = {
  type: 'string',
  format: 'uri',
  nullable: true,
  maxLength: MAX_IMAGE_URL_LENGTH,
  description: 'Absolute https:// URL (http, data: and javascript: are rejected)',
} as const;

/** Phase 4: `?owner=` on both event lists. */
const ownerParam = {
  name: 'owner',
  in: 'query',
  description:
    'me = your own events, every status (organizers and admins); none = unassigned events (admins); ' +
    "a user id = that owner's events (admins). Users: 403.",
  schema: { type: 'string', example: 'me' },
} as const;

/** Phase 4: `?when=` on search (the admin list's Upcoming / Past / All). */
const whenParam = {
  name: 'when',
  in: 'query',
  description:
    'Against the server clock: upcoming = starts after now; past = started at or before now; all (default) = both.',
  schema: { type: 'string', enum: [...EVENT_TIMEFRAMES] },
} as const;

/** Phase 4: optimistic concurrency on every management write. */
const ifMatchParam = {
  name: 'If-Match',
  in: 'header',
  required: false,
  description:
    'Optional. The event `version` you last saw, e.g. "3" (quoted or bare). If the event changed since ' +
    '(another version), nothing is written: 412 VERSION_MISMATCH. Omitted or * = no check (pre-Phase-4 clients). ' +
    'Weak tags (W/...) and lists are a 400. Bookings never change the version.',
  schema: { type: 'string', example: '"3"' },
} as const;

/** Phase 4: what every management write can answer besides its own codes. */
const manageResponses = {
  403: { description: "Not an organizer/admin, or NOT_EVENT_OWNER (an organizer and someone else's event)" },
  404: { description: "Not found (for organizers also: someone else's DRAFT)" },
  412: { description: 'VERSION_MISMATCH: If-Match is not the current version; reload the event and retry' },
} as const;

const paginationHeaders = {
  'X-Total-Count': { description: 'Total matching items', schema: { type: 'integer' } },
  'X-Page': { schema: { type: 'integer' } },
  'X-Page-Size': { schema: { type: 'integer' } },
  'X-Total-Pages': { schema: { type: 'integer' } },
  Link: { description: 'RFC 8288 first/prev/next/last links', schema: { type: 'string' } },
} as const;

/** Paginated lists: the body stays a plain array, totals and links are headers. */
function paged(description: string, schema: string) {
  return {
    description,
    headers: paginationHeaders,
    content: {
      'application/json': { schema: { type: 'array', items: { $ref: `#/components/schemas/${schema}` } } },
    },
  };
}

function pagedEvents(description: string) {
  return paged(description, 'Event');
}

function eventResponse(description: string) {
  return { description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Event' } } } };
}

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Event Ticket Booking System API',
    version: '1.0.0',
    description:
      'REST API for managing events, booking tickets atomically, and cancelling reservations.',
  },
  servers: [{ url: '/', description: 'Same origin as this API' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: {
                type: 'string',
                description:
                  'Machine-readable; branch on it, not on the message. Generic: VALIDATION_ERROR (400), UNAUTHORIZED ' +
                  '(401), FORBIDDEN (403), NOT_FOUND (404), CONFLICT (409), INTERNAL_ERROR (500). Specific 409: ' +
                  `${CONFLICT_CODES.join(', ')}. Specific 403: ${FORBIDDEN_CODES.join(', ')}. 412: VERSION_MISMATCH.`,
                example: 'EVENT_CODE_TAKEN',
              },
              message: { type: 'string' },
              details: {
                type: 'array',
                description: 'VALIDATION_ERROR only: one entry per invalid field',
                items: { type: 'object', properties: { path: { type: 'string' }, message: { type: 'string' } } },
              },
            },
            required: ['code', 'message'],
          },
        },
      },
      RegisterRequest: {
        type: 'object',
        required: ['name', 'email', 'password'],
        properties: {
          name: { type: 'string' },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8, maxLength: 72, description: 'At most 72 bytes (bcrypt limit)' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string' },
        },
      },
      Event: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          code: { type: 'string' },
          name: { type: 'string' },
          venue: { type: 'string' },
          category: { type: 'string', enum: ['concert', 'conference', 'sports', 'theatre'] },
          dateTime: { type: 'string', format: 'date-time' },
          ticketPrice: { type: 'integer', description: 'In minor units of `currency` (paise for INR)' },
          currency: { type: 'string', enum: ['INR'], example: 'INR' },
          seatsAvailable: { type: 'integer' },
          totalSeats: { type: 'integer', description: 'Capacity; totalSeats - seatsAvailable = booked seats' },
          description: { type: 'string', nullable: true },
          imageUrl: { type: 'string', format: 'uri', nullable: true },
          status: {
            type: 'string',
            enum: [...EVENT_STATUSES],
            description: 'DRAFT: hidden from users, not bookable. PUBLISHED: listed and bookable. COMPLETED: took place.',
          },
          ownerId: {
            type: 'string',
            nullable: true,
            description: 'The ORGANIZER/ADMIN who manages the event; null = unassigned (admins only)',
          },
          version: {
            type: 'integer',
            minimum: 1,
            description: '+1 on every management write (never on bookings). Send it back as If-Match.',
          },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      CreateEventRequest: {
        type: 'object',
        required: [
          'code',
          'name',
          'venue',
          'category',
          'dateTime',
          'ticketPrice',
          'seatsAvailable',
        ],
        properties: {
          code: { type: 'string', minLength: 1, maxLength: MAX_EVENT_CODE_LENGTH },
          name: { type: 'string', minLength: 1, maxLength: MAX_EVENT_NAME_LENGTH },
          venue: { type: 'string', minLength: 1, maxLength: MAX_EVENT_VENUE_LENGTH },
          category: { type: 'string', enum: ['concert', 'conference', 'sports', 'theatre'] },
          dateTime: { type: 'string', format: 'date-time' },
          ticketPrice: { type: 'integer', minimum: 0, maximum: 2147483647, description: 'Minor units (paise)' },
          seatsAvailable: { type: 'integer', minimum: 0, maximum: 1000000, description: 'Initial capacity' },
          currency: { type: 'string', enum: ['INR'], default: 'INR' },
          description: descriptionField,
          imageUrl: imageUrlField,
          status: { type: 'string', enum: [...CREATABLE_EVENT_STATUSES], default: DEFAULT_EVENT_STATUS },
        },
      },
      UpdateEventRequest: {
        type: 'object',
        minProperties: 1,
        description:
          'Partial update. seatsAvailable is rejected (400): change capacity with totalSeats, ' +
          'seatsAvailable then moves by the same amount. status is rejected (400): use PUT /api/events/{id}/status. ' +
          'ownerId (PUT /api/events/{id}/owner) and version (If-Match) are rejected too. A NEW dateTime must be in ' +
          'the future, a COMPLETED event cannot be rescheduled (409) and totalSeats is frozen once the event started.',
        properties: {
          code: { type: 'string', minLength: 1, maxLength: MAX_EVENT_CODE_LENGTH },
          name: { type: 'string', minLength: 1, maxLength: MAX_EVENT_NAME_LENGTH },
          venue: { type: 'string', minLength: 1, maxLength: MAX_EVENT_VENUE_LENGTH },
          category: { type: 'string', enum: ['concert', 'conference', 'sports', 'theatre'] },
          dateTime: { type: 'string', format: 'date-time' },
          ticketPrice: { type: 'integer', minimum: 0, maximum: 2147483647 },
          currency: { type: 'string', enum: ['INR'] },
          totalSeats: { type: 'integer', minimum: 0, maximum: 1000000 },
          description: descriptionField,
          imageUrl: imageUrlField,
        },
      },
      UpdateEventStatusRequest: {
        type: 'object',
        required: ['status'],
        description:
          'DRAFT -> PUBLISHED (event must not have started); PUBLISHED -> DRAFT (no seats booked); ' +
          'PUBLISHED -> COMPLETED (after the start). COMPLETED is final. Same status = no-op.',
        properties: {
          status: { type: 'string', enum: [...EVENT_STATUSES] },
        },
      },
      BookTicketsRequest: {
        type: 'object',
        required: ['tickets'],
        properties: {
          tickets: { type: 'integer', minimum: 1, maximum: MAX_TICKETS_PER_BOOKING },
        },
      },
      AddSeatsRequest: {
        type: 'object',
        required: ['seats'],
        properties: {
          seats: { type: 'integer', minimum: 1, maximum: 1000000 },
        },
      },
      ChangeEventOwnerRequest: {
        type: 'object',
        required: ['ownerId'],
        properties: {
          ownerId: { type: 'string', nullable: true, description: 'An ORGANIZER or ADMIN user id; null = unassign' },
        },
      },
      UserSummary: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          email: { type: 'string', format: 'email' },
          role: { type: 'string', enum: [...ROLES] },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      ChangeRoleRequest: {
        type: 'object',
        required: ['role'],
        properties: {
          role: { type: 'string', enum: [...ROLES] },
        },
      },
      AuditLogEntry: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          createdAt: { type: 'string', format: 'date-time' },
          action: { type: 'string', enum: [...AUDIT_ACTIONS] },
          entityType: { type: 'string', enum: [...AUDIT_ENTITY_TYPES] },
          entityId: { type: 'string', description: 'Event or user id (the event may have been deleted since)' },
          entityLabel: { type: 'string', description: 'Event code / user email at the time' },
          eventOwnerId: {
            type: 'string',
            nullable: true,
            description: 'Event owner at the time (the previous owner for EVENT_OWNER_CHANGED); null for USER entries',
          },
          actor: {
            type: 'object',
            description: 'Who did it, as they were at the time',
            properties: {
              id: { type: 'string' },
              email: { type: 'string' },
              role: { type: 'string', enum: [...ROLES] },
            },
          },
          before: {
            type: 'object',
            nullable: true,
            additionalProperties: true,
            description: 'Changed fields before the action (full snapshot for EVENT_DELETED; null for EVENT_CREATED)',
          },
          after: {
            type: 'object',
            nullable: true,
            additionalProperties: true,
            description: 'Changed fields after the action (full snapshot for EVENT_CREATED; null for EVENT_DELETED)',
          },
        },
      },
    },
  },
  paths: {
    '/api/health': {
      get: {
        summary: 'Health check',
        responses: { 200: { description: 'Service is healthy' } },
      },
    },
    '/api/auth/register': {
      post: {
        summary: 'Register a new USER account',
        requestBody: jsonBody('RegisterRequest'),
        responses: {
          201: { description: 'Registered' },
          400: { description: 'Validation error' },
          409: { description: 'EMAIL_TAKEN' },
          429: { description: 'Too many attempts' },
        },
      },
    },
    '/api/auth/login': {
      post: {
        summary: 'Login and receive JWT',
        requestBody: jsonBody('LoginRequest'),
        responses: {
          200: { description: 'Authenticated' },
          401: { description: 'Invalid credentials' },
          429: { description: 'Too many attempts' },
        },
      },
    },
    '/api/auth/logout': {
      post: {
        summary: 'Log out: revoke the presented token on the server',
        security: [{ bearerAuth: [] }],
        responses: {
          204: { description: 'Token revoked; it is refused from now on' },
          401: { description: 'Missing, invalid, expired or already revoked token' },
        },
      },
    },
    '/api/events': {
      get: {
        summary: 'List upcoming events (paginated; sorted by dateTime asc unless ?sort=)',
        security: [{ bearerAuth: [] }],
        parameters: [...pageParams, ...listParams, ownerParam],
        responses: {
          200: pagedEvents('One page of upcoming events'),
          400: { description: 'Invalid page, pageSize, sort, status or owner' },
          403: { description: 'DRAFT/COMPLETED without the right to see them, or an owner filter you may not use' },
        },
      },
      post: {
        summary: 'Create an event (organizers and admins; the creator owns it)',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody('CreateEventRequest'),
        responses: {
          201: eventResponse('Created (ownerId = the caller, version 1)'),
          400: { description: 'Validation error (past dateTime, too long name/code/venue, ownerId in the body, ...)' },
          403: { description: 'Not an organizer or admin' },
          409: { description: 'EVENT_CODE_TAKEN' },
        },
      },
    },
    '/api/events/search': {
      get: {
        summary: 'Search and filter events',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'name', in: 'query', schema: { type: 'string' } },
          { name: 'venue', in: 'query', schema: { type: 'string' } },
          {
            name: 'category',
            in: 'query',
            schema: { type: 'string', enum: ['concert', 'conference', 'sports', 'theatre'] },
          },
          { name: 'dateFrom', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'dateTo', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'minPrice', in: 'query', schema: { type: 'integer', minimum: 0 } },
          { name: 'maxPrice', in: 'query', schema: { type: 'integer', minimum: 0 } },
          ...pageParams,
          ...listParams,
          ownerParam,
          whenParam,
        ],
        responses: {
          200: pagedEvents('One page of matching events'),
          400: { description: 'Invalid filter, page, sort, status, owner or when parameters' },
          403: { description: 'DRAFT/COMPLETED without the right to see them, or an owner filter you may not use' },
        },
      },
    },
    '/api/events/{id}': {
      get: {
        summary: 'Get one event (past events included; drafts only for admins and the owner)',
        security: [{ bearerAuth: [] }],
        parameters: [idParam],
        responses: {
          200: eventResponse('The event'),
          404: { description: 'Not found (also: a DRAFT requested by someone other than an admin or its owner)' },
        },
      },
      put: {
        summary: 'Update an event (its owner or an admin)',
        security: [{ bearerAuth: [] }],
        parameters: [idParam, ifMatchParam],
        requestBody: jsonBody('UpdateEventRequest'),
        responses: {
          200: eventResponse('Updated (version + 1; unchanged when nothing changed)'),
          400: {
            description:
              'Validation error (seatsAvailable/status/ownerId/version in the body, a new dateTime not in the future, ' +
              'capacity change after the start, malformed If-Match)',
          },
          ...manageResponses,
          409: { description: 'EVENT_CODE_TAKEN, CAPACITY_BELOW_BOOKED, EVENT_COMPLETED (reschedule), CONCURRENT_UPDATE' },
        },
      },
      delete: {
        summary: 'Delete an event with no bookings (its owner or an admin)',
        security: [{ bearerAuth: [] }],
        parameters: [idParam, ifMatchParam],
        responses: {
          204: { description: 'Deleted (the audit trail keeps a snapshot)' },
          ...manageResponses,
          409: { description: 'EVENT_HAS_BOOKINGS (cancelled bookings count too)' },
        },
      },
    },
    '/api/events/{id}/add-seats': {
      post: {
        summary: 'Add available seats to an upcoming event (its owner or an admin)',
        security: [{ bearerAuth: [] }],
        parameters: [idParam, ifMatchParam],
        requestBody: jsonBody('AddSeatsRequest'),
        responses: {
          200: eventResponse('Seats added to both seatsAvailable and totalSeats'),
          400: { description: 'Invalid seats, capacity would exceed 1,000,000, or the event has already started' },
          ...manageResponses,
          409: { description: 'CONCURRENT_UPDATE' },
        },
      },
    },
    '/api/events/{id}/status': {
      put: {
        summary: 'Publish, unpublish or complete an event (its owner or an admin)',
        security: [{ bearerAuth: [] }],
        parameters: [idParam, ifMatchParam],
        requestBody: jsonBody('UpdateEventStatusRequest'),
        responses: {
          200: eventResponse('Event with its new status'),
          400: { description: 'Unknown status, or the start time does not allow it (publish after start, complete before)' },
          ...manageResponses,
          409: {
            description:
              'EVENT_COMPLETED (final), EVENT_HAS_BOOKED_SEATS (unpublish), INVALID_STATUS_TRANSITION, CONCURRENT_UPDATE',
          },
        },
      },
    },
    '/api/events/{id}/owner': {
      put: {
        summary: 'Hand an event to another organizer, or unassign it (Admin only)',
        security: [{ bearerAuth: [] }],
        parameters: [idParam, ifMatchParam],
        requestBody: jsonBody('ChangeEventOwnerRequest'),
        responses: {
          200: eventResponse('Event with its new owner (version + 1; unchanged for the same owner)'),
          400: { description: 'Invalid body, or ownerId does not match any user' },
          ...manageResponses,
          409: { description: 'OWNER_ROLE_INVALID (the new owner is a USER), CONCURRENT_UPDATE' },
        },
      },
    },
    '/api/events/{id}/book': {
      post: {
        summary: `Atomically book 1-${MAX_TICKETS_PER_BOOKING} tickets for an upcoming PUBLISHED event`,
        security: [{ bearerAuth: [] }],
        parameters: [
          idParam,
          {
            name: 'Idempotency-Key',
            in: 'header',
            required: false,
            description:
              'Optional, recommended. A new random key (UUID) per booking attempt, re-sent unchanged on retries: ' +
              'within 24 h the same key + same request returns the original booking instead of booking again. ' +
              '1-255 chars of A-Z a-z 0-9 _ . : - (the quoted "..." form is accepted). Scoped to the user.',
            schema: { type: 'string', maxLength: 255, example: '8e03978e-40d5-43e8-bc93-6894a57f9324' },
          },
        ],
        requestBody: jsonBody('BookTicketsRequest'),
        responses: {
          201: {
            description: 'Booking confirmed (or replayed: same booking as the first request with this key)',
            headers: {
              'Idempotent-Replayed': {
                description: '"true" when this response replays an earlier request with the same Idempotency-Key',
                schema: { type: 'string', enum: ['true'] },
              },
            },
          },
          400: { description: 'Invalid request or key, insufficient seats, event started or not open for booking' },
          404: { description: 'Event not found (drafts included)' },
          422: { description: 'Idempotency-Key already used for a different request (other event or ticket count)' },
        },
      },
    },
    '/api/bookings/me': {
      get: {
        summary: 'List authenticated user bookings with event summaries',
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description:
              'User bookings. Each has cancellableUntil (date-time; null when not CONFIRMED) and an event summary ' +
              'with imageUrl and status.',
          },
        },
      },
    },
    '/api/bookings/{id}/cancel': {
      post: {
        summary: `Atomically cancel a confirmed booking (until ${DEFAULT_CANCELLATION_CUTOFF_HOURS} h before the start by default)`,
        description: 'The cutoff is configurable with CANCELLATION_CUTOFF_HOURS (0 = until the start).',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Cancelled' },
          400: { description: 'Cancellation window closed, or the event has started' },
          403: { description: 'Not booking owner' },
          409: { description: 'BOOKING_ALREADY_CANCELLED' },
        },
      },
    },
    '/api/users': {
      get: {
        summary: 'List users, e.g. to promote organizers (Admin only)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'role', in: 'query', schema: { type: 'string', enum: [...ROLES] } },
          { name: 'q', in: 'query', description: 'Part of the name or email', schema: { type: 'string', maxLength: 100 } },
          ...pageParams,
        ],
        responses: {
          200: paged('One page of users, sorted by email (never a password hash)', 'UserSummary'),
          400: { description: 'Invalid role, q, page or pageSize' },
          403: { description: 'Not an admin' },
        },
      },
    },
    '/api/users/{id}/role': {
      put: {
        summary: 'Change a user role: USER | ORGANIZER | ADMIN (Admin only; applies to their next request)',
        security: [{ bearerAuth: [] }],
        parameters: [idParam],
        requestBody: jsonBody('ChangeRoleRequest'),
        responses: {
          200: {
            description: 'The user with the new role (same role = no change, nothing logged)',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/UserSummary' } } },
          },
          400: { description: 'Unknown role' },
          403: { description: 'Not an admin, or CANNOT_CHANGE_OWN_ROLE' },
          404: { description: 'User not found' },
          409: { description: 'LAST_ADMIN, or USER_OWNS_EVENTS (reassign their events before making them a USER)' },
        },
      },
    },
    '/api/audit-logs': {
      get: {
        summary: 'Audit trail of management actions, newest first (admins: all; organizers: their events)',
        description:
          "Organizers see the entries of the events they own now (their whole history) and the entries written while an event was theirs (e.g. its deletion or handover). Never role changes.",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'action', in: 'query', schema: { type: 'string', enum: [...AUDIT_ACTIONS] } },
          { name: 'entityType', in: 'query', schema: { type: 'string', enum: [...AUDIT_ENTITY_TYPES] } },
          { name: 'entityId', in: 'query', schema: { type: 'string' } },
          { name: 'actorId', in: 'query', schema: { type: 'string' } },
          { name: 'from', in: 'query', description: 'Inclusive', schema: { type: 'string', format: 'date-time' } },
          { name: 'to', in: 'query', description: 'Inclusive', schema: { type: 'string', format: 'date-time' } },
          ...pageParams,
        ],
        responses: {
          200: paged('One page of entries', 'AuditLogEntry'),
          400: { description: 'Unknown action/entityType, invalid date, or from after to' },
          403: { description: 'Not an organizer or admin' },
        },
      },
    },
  },
} as const;

export function renderSwaggerHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Event Ticket Booking API Docs</title>
    <link
      rel="stylesheet"
      href="https://unpkg.com/swagger-ui-dist@5.36.0/swagger-ui.css"
      integrity="sha384-z/AtSaOHGn5MJ5auAHXUypohywlIWLBZo1jeGmhdpVIbCnFhxAH92cwdV41oyINc"
      crossorigin="anonymous"
    />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script
      src="https://unpkg.com/swagger-ui-dist@5.36.0/swagger-ui-bundle.js"
      integrity="sha384-fUpRgC19yPykTqzdrUbdAg8NTiu16NEKf9U12J+IJWCg8/1mEI8f2+PEIz60Wyd+"
      crossorigin="anonymous"
    ></script>
    <script>
      window.ui = SwaggerUIBundle({ url: '/api/openapi.json', dom_id: '#swagger-ui' });
    </script>
  </body>
</html>`;
}
