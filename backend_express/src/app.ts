import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttpImport from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { attachRequestId, errorHandler } from './middleware/index.js';
import { v1Router } from './routes/v1/index.js';
import { Errors } from './utils/errors.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(attachRequestId);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({
    origin(origin, cb) {
      if (!origin) return cb(null, true); // Native Android Flutter client / curl
      if (env.allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Idempotency-Key', 'X-Capability-Token', 'X-Request-Id', 'X-Sheets-Sync-Secret'],
  }));
  app.use(express.json({ limit: '1mb' }));
  const pinoHttp = (pinoHttpImport as unknown as { default?: typeof pinoHttpImport }).default ?? pinoHttpImport;
  app.use((pinoHttp as unknown as (opts: unknown) => express.RequestHandler)({
    logger,
    genReqId: (req: express.Request) => String(req.requestId ?? 'unknown'),
    autoLogging: { ignore: (req: express.Request) => req.url === '/api/v1/health' },
  }));

  // Optional Swagger UI in dev/staging (cwd-independent path resolution)
  if (env.ENABLE_SWAGGER_UI) {
    const moduleDir = path.dirname(fileURLToPath(import.meta.url));
    const openapiCandidates = [
      path.resolve(moduleDir, '../../docs/API/openapi.json'),
      path.resolve(process.cwd(), '../docs/API/openapi.json'),
      path.resolve(process.cwd(), 'docs/API/openapi.json'),
    ];
    const openapiPath = openapiCandidates.find((p) => fs.existsSync(p));
    if (openapiPath) {
      const spec = JSON.parse(fs.readFileSync(openapiPath, 'utf8'));
      app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec));
    }
  }

  app.use('/api/v1', v1Router);

  app.use((_req, _res, next) => {
    next(Errors.notFound('Endpoint not found', 'આ API સરનામું ઉપલબ્ધ નથી.'));
  });
  app.use(errorHandler);
  return app;
}
