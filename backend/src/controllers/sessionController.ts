import type { Request, Response } from 'express';
import { getVerifiedToken } from '../middleware/authMiddleware';
import type { SessionService } from '../services/sessionService';
import { requireAuthenticatedUser } from '../utils/requestParams';

export class SessionController {
  constructor(private readonly sessionService: SessionService) {}

  logout = async (req: Request, res: Response): Promise<void> => {
    const user = requireAuthenticatedUser(req);
    const { token, expiresAt } = getVerifiedToken(res);
    await this.sessionService.logout({ token, userId: user.id, expiresAt });
    res.status(204).send();
  };
}
