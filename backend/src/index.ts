import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { createApp } from './app';

let cachedApp: Express | undefined;

const app = express();
app.disable('x-powered-by');
app.use((req: Request, res: Response, next: NextFunction) => {
  cachedApp ??= createApp();
  cachedApp(req, res, next);
});

export default app;
