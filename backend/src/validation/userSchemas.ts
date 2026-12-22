// Phase 4: GET /api/users filters and the PUT /api/users/{id}/role body.
import { z } from 'zod';
import { ROLES } from '../types/domain';

const roleSchema = z.enum(ROLES, { errorMap: () => ({ message: `role must be one of: ${ROLES.join(', ')}` }) });

export const userListQuerySchema = z.object({
  role: roleSchema.optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

export const changeRoleSchema = z.object({ role: roleSchema });
