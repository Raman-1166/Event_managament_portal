// Phase 4: reading the audit trail. ADMIN reads everything; an ORGANIZER reads the entries of their own
// events (see AuditLogScope); USER is refused.
import type { Viewer } from '../config/eventRules';
import { ForbiddenError } from '../errors/AppError';
import type { AuditLogEntry, AuditLogFilters, AuditLogRepository } from '../repositories/auditLogRepository';
import type { Page, PageRequest } from '../utils/pagination';

export class AuditLogService {
  constructor(private readonly auditLogs: AuditLogRepository) {}

  // async: a refusal is a rejected promise like every other error, never a synchronous throw
  async list(filters: AuditLogFilters, page: PageRequest, viewer: Viewer): Promise<Page<AuditLogEntry>> {
    if (viewer.role === 'ADMIN') return this.auditLogs.list(filters, page);
    if (viewer.role === 'ORGANIZER') return this.auditLogs.list(filters, page, { organizerId: viewer.id });
    throw new ForbiddenError('Only organizers and admins can read the audit log');
  }
}
