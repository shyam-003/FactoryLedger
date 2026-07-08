const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const ROOT = path.resolve(__dirname, '../..');

/**
 * Loads whichever env file actually exists: .env, then .env.development
 * as a fallback. Shared between the app entrypoint and prisma.config.js
 * so the Prisma CLI (studio, migrate, etc.) resolves DATABASE_URL the
 * same way the server does. In production (e.g. Render), env vars are
 * injected directly by the platform and no file is needed.
 */
function loadEnv() {
  const candidates = ['.env', '.env.development'];
  const envFile = candidates.find((name) => fs.existsSync(path.join(ROOT, name)));

  dotenv.config(envFile ? { path: path.join(ROOT, envFile) } : undefined);
}

module.exports = loadEnv;
