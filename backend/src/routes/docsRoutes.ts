import { Router } from 'express';
import { openApiSpec, renderSwaggerHtml } from '../docs/openApiSpec';

export function createDocsRouter(): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  router.get('/openapi.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });

  router.get('/docs', (_req, res) => {
    res.status(200).type('html').send(renderSwaggerHtml());
  });

  return router;
}
