import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createBookingsData } from './data/bookingsData.js';
import { createPool, runMigrations } from './data/db.js';
import { createLabsData } from './data/labsData.js';
import { createSessionsData } from './data/sessionsData.js';
import { createTeachersData } from './data/teachersData.js';
import { createAuthService } from './services/authService.js';
import { createBookingsService } from './services/bookingsService.js';
import { createChatService } from './services/chatService.js';
import { createLabsService } from './services/labsService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../migrations');

async function start() {
  const port = Number(process.env.PORT || 3000);
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required.');
  }

  const pool = createPool(databaseUrl);
  await runMigrations(pool, MIGRATIONS_DIR);

  const labsData = createLabsData(pool);
  const teachersData = createTeachersData(pool);
  const sessionsData = createSessionsData(pool);
  const bookingsData = createBookingsData(pool);

  const authService = createAuthService({ teachersData, sessionsData });
  const labsService = createLabsService({ labsData, bookingsData });
  const bookingsService = createBookingsService({ labsData, bookingsData });
  const chatService = createChatService({ labsService });

  const app = createApp({ authService, labsService, bookingsService, chatService });
  app.listen(port, () => {
    console.log(`Le_Booker-v1 listening on http://localhost:${port}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
