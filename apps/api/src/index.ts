import './env.js';
import Fastify from 'fastify';
import { registerApi } from './app.js';
import { getLokiConfig } from './integrations/loki.js';

const app = Fastify({ logger: true });
await registerApi(app);

getLokiConfig()
  .then((config) => {
    app.log.info(`Service logs backend at startup: ${config.baseUrl ? 'loki' : 'mock'}`);
    const envLabel = process.env.LOKI_SERVICE_LABEL?.trim();
    if (config.source === 'env' && envLabel && envLabel !== config.serviceLabel) {
      app.log.warn(
        `LOKI_SERVICE_LABEL "${envLabel}" is not a valid Loki label name; using "${config.serviceLabel}".`,
      );
    }
  })
  .catch((err) => app.log.warn({ err }, 'Could not read the Loki integration config'));

try {
  await app.listen({ port: 3000, host: '0.0.0.0' });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
