import { Prisma } from '@prisma/client';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors/AppError';

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found',
    },
  });
}

interface ErrorBody {
  code: string;
  message: string;
  details?: Array<{ path: string; message: string }>;
}

interface MappedError {
  status: number;
  code: string;
  message: string;
}

function sendError(res: Response, status: number, body: ErrorBody): void {
  res.status(status).json({ error: body });
}

/** body-parser attaches `type`, `status` and `expose` to client errors (400 / 413 / 415). */
const BODY_PARSER_ERRORS: Record<string, Omit<MappedError, 'status'>> = {
  'entity.parse.failed': { code: 'VALIDATION_ERROR', message: 'Malformed JSON request body' },
  'entity.too.large': { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' },
  'charset.unsupported': { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Unsupported request charset' },
  'encoding.unsupported': { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Unsupported content encoding' },
};

function mapBodyParserError(err: unknown): MappedError | null {
  if (typeof err !== 'object' || err === null) return null;
  const { type, status, expose } = err as { type?: unknown; status?: unknown; expose?: unknown };
  if (typeof status !== 'number' || status < 400 || status > 499 || expose !== true) return null;
  const known = typeof type === 'string' ? BODY_PARSER_ERRORS[type] : undefined;
  return { status, code: known?.code ?? 'BAD_REQUEST', message: known?.message ?? 'Invalid request' };
}

/**
 * Services do check-then-act (findByCode → create, hasBookings → delete). The DB constraints keep the
 * data correct when two requests race; these mappings make the loser get 409/404 instead of a 500.
 */
function mapPrismaError(err: Prisma.PrismaClientKnownRequestError): MappedError | null {
  switch (err.code) {
    case 'P2002': {
      const target = err.meta?.target;
      const fields = Array.isArray(target) ? target.join(', ') : undefined;
      return {
        status: 409,
        code: 'CONFLICT',
        message: fields
          ? `A record with this ${fields} already exists`
          : 'A record with the same unique value already exists',
      };
    }
    case 'P2003':
      return { status: 409, code: 'CONFLICT', message: 'The operation conflicts with related records' };
    case 'P2025':
      return { status: 404, code: 'NOT_FOUND', message: 'Resource not found' };
    default:
      return null;
  }
}

export type ErrorLogger = (err: unknown, req: Request) => void;

const consoleErrorLogger: ErrorLogger = (err, req) => {
  console.error(`[unhandled] ${req.method} ${req.originalUrl}`, err);
};

export function createErrorHandler(logError: ErrorLogger = consoleErrorLogger) {
  return function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
    if (res.headersSent) {
      next(err);
      return;
    }

    if (err instanceof AppError) {
      sendError(res, err.statusCode, { code: err.code, message: err.message });
      return;
    }

    if (err instanceof ZodError) {
      // `issues` exists in Zod 3 and 4 (`errors` was removed in Zod 4).
      const details = err.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
      const message = details.map((d) => d.message).join('; ') || 'Invalid request input';
      sendError(res, 400, { code: 'VALIDATION_ERROR', message, details });
      return;
    }

    const bodyParserError = mapBodyParserError(err);
    if (bodyParserError) {
      sendError(res, bodyParserError.status, { code: bodyParserError.code, message: bodyParserError.message });
      return;
    }

    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      const mapped = mapPrismaError(err);
      if (mapped) {
        sendError(res, mapped.status, { code: mapped.code, message: mapped.message });
        return;
      }
    }

    logError(err, req);
    sendError(res, 500, { code: 'INTERNAL_ERROR', message: 'Internal server error' });
  };
}

export const errorHandler = createErrorHandler();
