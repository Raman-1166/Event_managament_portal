// Phase 4: user management for admins (list users, change roles). Every role change is audited.
import { ForbiddenError } from '../errors/AppError';
import type { UserListFilters, UserRepository, UserSummary } from '../repositories/userRepository';
import type { AuthenticatedUser, Clock, Role } from '../types/domain';
import type { Page, PageRequest } from '../utils/pagination';

export class UserService {
  constructor(
    private readonly users: UserRepository,
    private readonly clock: Clock,
  ) {}

  listUsers(filters: UserListFilters, page: PageRequest): Promise<Page<UserSummary>> {
    return this.users.list(filters, page);
  }

  /**
   * Admin only (the route checks it too). Guards, in order: nobody changes their own role (an admin cannot
   * lock themselves out by accident), the user exists (404), the last admin stays admin (409 LAST_ADMIN) and
   * an owner of events keeps a role that can own them (409 USER_OWNS_EVENTS) — the last two inside the
   * repository transaction. The new role applies to the user's next request (authenticate re-reads it).
   */
  async changeRole(userId: string, role: Role, actor: AuthenticatedUser): Promise<UserSummary> {
    if (actor.role !== 'ADMIN') throw new ForbiddenError();
    if (userId === actor.id) {
      throw new ForbiddenError('You cannot change your own role; ask another admin', 'CANNOT_CHANGE_OWN_ROLE');
    }
    return this.users.changeRole(userId, role, { audit: { actor, at: this.clock.now() } });
  }
}
