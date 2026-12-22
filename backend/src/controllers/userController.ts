// Phase 4: GET /api/users and PUT /api/users/{id}/role (admin only, see routes/userRoutes.ts).
import type { Request, Response } from 'express';
import type { UserService } from '../services/userService';
import { setPaginationHeaders, splitPageQuery } from '../utils/pagination';
import { getRouteParam, requireAuthenticatedUser } from '../utils/requestParams';
import { changeRoleSchema, userListQuerySchema } from '../validation/userSchemas';

export class UserController {
  constructor(private readonly userService: UserService) {}

  /** Plain array body (never a password hash); totals/links in the pagination headers, like the event lists. */
  list = async (req: Request, res: Response): Promise<void> => {
    const { page, filters: rawFilters } = splitPageQuery(req.query);
    const filters = userListQuerySchema.parse(rawFilters);
    const { items, total } = await this.userService.listUsers(filters, page);
    setPaginationHeaders(req, res, page, total);
    res.status(200).json(items);
  };

  changeRole = async (req: Request, res: Response): Promise<void> => {
    const id = getRouteParam(req.params.id, 'id');
    const { role } = changeRoleSchema.parse(req.body);
    const { id: actorId, email, role: actorRole } = requireAuthenticatedUser(req);
    const updated = await this.userService.changeRole(id, role, { id: actorId, email, role: actorRole });
    res.status(200).json(updated);
  };
}
