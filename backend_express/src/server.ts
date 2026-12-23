import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { closePdfBrowser } from './integrations/pdf/pdf-renderer.js';

const app = createApp();
const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV, supabaseConfigured: env.isConfigured }, 'Amrut Mahotsav 2026 API running');
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Shutting down gracefully');
  await closePdfBrowser().catch(() => undefined);
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => { void shutdown('SIGINT'); });
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
