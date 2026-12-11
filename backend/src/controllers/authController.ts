import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AuthService } from '../services/authService';

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100, 'Name is too long'),
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  register = async (req: Request, res: Response): Promise<void> => {
    const payload = registerSchema.parse(req.body);
    const result = await this.authService.register(payload);
    res.status(201).json(result);
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const payload = loginSchema.parse(req.body);
    const result = await this.authService.login(payload);
    res.status(200).json(result);
  };
}
