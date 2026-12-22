// Phase 4: GET /api/audit-logs filters.
import { z } from 'zod';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../config/auditRules';

const id = z.string().trim().min(1).max(100);

export const auditLogQuerySchema = z
  .object({
    action: z
      .enum(AUDIT_ACTIONS, { errorMap: () => ({ message: `action must be one of: ${AUDIT_ACTIONS.join(', ')}` }) })
      .optional(),
    entityType: z
      .enum(AUDIT_ENTITY_TYPES, { errorMap: () => ({ message: `entityType must be one of: ${AUDIT_ENTITY_TYPES.join(', ')}` }) })
      .optional(),
    entityId: id.optional(),
    actorId: id.optional(),
    /** Inclusive; an ISO date (2030-01-01) or date-time. */
    from: z.coerce.date({ errorMap: () => ({ message: 'from must be an ISO date or date-time' }) }).optional(),
    to: z.coerce.date({ errorMap: () => ({ message: 'to must be an ISO date or date-time' }) }).optional(),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: 'from must not be after to',
    path: ['from'],
  });
