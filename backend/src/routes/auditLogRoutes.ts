// Phase 4: the audit trail (ADMIN: everything; ORGANIZER: their own events' entries — see AuditLogService).
import { Router, type RequestHandler } from 'express';
import type { AuditLogController } from '../controllers/auditLogController';
import { requireRole } from '../middleware/authMiddleware';
import { asyncHandler } from '../middleware/errorHandler';

export function createAuditLogRouter(auditLogs: AuditLogController, authenticate: RequestHandler): Router {
  const router = Router();
  router.get('/', authenticate, requireRole('ADMIN', 'ORGANIZER'), asyncHandler(auditLogs.list));
  return router;
}
