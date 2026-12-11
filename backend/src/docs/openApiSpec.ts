export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Event Ticket Booking System API',
    version: '1.0.0',
    description:
      'REST API for managing events, booking tickets atomically, and cancelling reservations.',
  },
  servers: [{ url: 'http://localhost:4000', description: 'Local development server' }],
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
              code: { type: 'string' },
              message: { type: 'string' },
            },
            required: ['code', 'message'],
          },
        },
      },
      User: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          email: { type: 'string' },
          role: { type: 'string', enum: ['USER', 'ADMIN'] },
          createdAt: { type: 'string', format: 'date-time' },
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
          ticketPrice: { type: 'integer', description: 'Price in minor units (e.g. cents)' },
          seatsAvailable: { type: 'integer' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Booking: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          userId: { type: 'string' },
          eventId: { type: 'string' },
          tickets: { type: 'integer' },
          totalPrice: { type: 'integer' },
          bookedAt: { type: 'string', format: 'date-time' },
          status: { type: 'string', enum: ['CONFIRMED', 'CANCELLED'] },
          cancelledAt: { type: 'string', format: 'date-time', nullable: true },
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
        responses: { 201: { description: 'Registered' }, 409: { description: 'Duplicate email' } },
      },
    },
    '/api/auth/login': {
      post: {
        summary: 'Login and receive JWT',
        responses: {
          200: { description: 'Authenticated' },
          401: { description: 'Invalid credentials' },
        },
      },
    },
    '/api/events': {
      get: {
        summary: 'List upcoming events sorted by dateTime asc',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Array of upcoming events' } },
      },
      post: {
        summary: 'Create an event (Admin only)',
        security: [{ bearerAuth: [] }],
        responses: {
          201: { description: 'Created' },
          403: { description: 'Forbidden' },
          409: { description: 'Duplicate code' },
        },
      },
    },
    '/api/events/search': {
      get: {
        summary: 'Search and filter events',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Matching events' } },
      },
    },
    '/api/events/{id}': {
      put: {
        summary: 'Update an event (Admin only)',
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Updated' },
          404: { description: 'Not found' },
          409: { description: 'Duplicate code' },
        },
      },
      delete: {
        summary: 'Delete an event with no bookings (Admin only)',
        security: [{ bearerAuth: [] }],
        responses: {
          204: { description: 'Deleted' },
          409: { description: 'Has existing bookings' },
        },
      },
    },
    '/api/events/{id}/add-seats': {
      post: {
        summary: 'Add available seats to an event (Admin only)',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Seats added' } },
      },
    },
    '/api/events/{id}/book': {
      post: {
        summary: 'Atomically book tickets for an upcoming event',
        security: [{ bearerAuth: [] }],
        responses: {
          201: { description: 'Booking confirmed' },
          400: { description: 'Invalid request or insufficient seats' },
        },
      },
    },
    '/api/bookings/me': {
      get: {
        summary: 'List authenticated user bookings with event summaries',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'User bookings' } },
      },
    },
    '/api/bookings/{id}/cancel': {
      post: {
        summary: 'Atomically cancel a confirmed booking before event start',
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Cancelled' },
          403: { description: 'Not booking owner' },
          409: { description: 'Already cancelled' },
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
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      window.ui = SwaggerUIBundle({ url: '/api/openapi.json', dom_id: '#swagger-ui' });
    </script>
  </body>
</html>`;
}
