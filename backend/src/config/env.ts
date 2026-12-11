import dotenv from 'dotenv';

dotenv.config();

export interface AppEnv {
  port: number;
  jwtSecret: string;
  jwtExpiresIn: string;
  corsOrigin: string;
}

export function getEnv(): AppEnv {
  return {
    port: Number(process.env.PORT ?? 4000),
    jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-change-me',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '1d',
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  };
}
