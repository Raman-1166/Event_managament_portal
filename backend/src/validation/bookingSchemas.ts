import { z } from 'zod';
import { MAX_TICKETS_PER_BOOKING } from '../config/bookingRules';
import { positiveIntField } from './commonSchemas';

export const bookTicketsSchema = z.object({
  tickets: positiveIntField('tickets').max(
    MAX_TICKETS_PER_BOOKING,
    `You can book at most ${MAX_TICKETS_PER_BOOKING} tickets per booking`,
  ),
});
