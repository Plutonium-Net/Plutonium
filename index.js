import { createApp } from './src/app.js';
import { config } from './src/config.js';

const { server, catalog } = createApp({ config });

catalog.start();

server.listen(config.port, '0.0.0.0', () => {
  console.log(`[rapi] v${config.version} listening on :${config.port}`);
  console.log(`[rapi] origins: ${config.origins.join(', ')}`);
});

let closing = false;

function closeServer() {
  server.close(() => process.exit(0));
  const timer = setTimeout(() => process.exit(0), 5000);
  if (typeof timer.unref === 'function') timer.unref();
}

function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`[rapi] ${signal} received, closing`);
  catalog.stop();
  closeServer();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
