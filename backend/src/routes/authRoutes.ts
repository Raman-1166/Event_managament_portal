import { Router } from 'express';
import type { AuthController } from '../controllers/authController';
import { asyncHandler } from '../middleware/errorHandler';

export function createAuthRouter(authController: AuthController): Router {
  const router = Router();
  router.post('/register', asyncHandler(authController.register));
  router.post('/login', asyncHandler(authController.login));
  return router;
}
