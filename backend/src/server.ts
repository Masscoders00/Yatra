import { env as getEnv } from './config/env.js';
import { createPool } from './db/client.js';
import { createApp } from './app.js';

const env = getEnv();
const pool = createPool(env.DATABASE_URL);
const app = createApp({ env, pool });

const server = app.listen(env.PORT, () => {
  console.log(`YATRA API listening on http://localhost:${env.PORT}`);
});

function shutdown() {
  server.close(() => void pool.end().then(() => process.exit(0)));
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
