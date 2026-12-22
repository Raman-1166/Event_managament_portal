// Phase 4: GET /api/audit-logs (ADMIN: everything; ORGANIZER: their events' entries).
import type { Request, Response } from 'express';
import type { AuditLogService } from '../services/auditLogService';
import type { AuthenticatedUser } from '../types/domain';
import { setPaginationHeaders, splitPageQuery } from '../utils/pagination';
import { requireAuthenticatedUser } from '../utils/requestParams';
import { auditLogQuerySchema } from '../validation/auditLogSchemas';

export class AuditLogController {
  constructor(private readonly auditLogService: AuditLogService) {}

  /** Newest first; plain array body, totals/links in the pagination headers. */
  list = async (req: Request, res: Response): Promise<void> => {
    const { page, filters: rawFilters } = splitPageQuery(req.query);
    const filters = auditLogQuerySchema.parse(rawFilters);
    const { id, email, role } = requireAuthenticatedUser(req);
    const viewer: AuthenticatedUser = { id, email, role };
    const { items, total } = await this.auditLogService.list(filters, page, viewer);
    setPaginationHeaders(req, res, page, total);
    res.status(200).json(items);
  };
}
