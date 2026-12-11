import { z } from 'zod';
import { positiveIntField } from './commonSchemas';

export const bookTicketsSchema = z.object({
  tickets: positiveIntField('tickets'),
});
