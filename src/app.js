import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createBookingsRoutes } from './routes/bookingsRoutes.js';
import { createChatRoutes } from './routes/chatRoutes.js';
import { createLabsRoutes } from './routes/labsRoutes.js';
import { createChatService } from './services/chatService.js';
import { AppError } from './services/errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');

/**
 * Create the Express application with injected services.
 */
export function createApp({ authService, labsService, bookingsService, chatService, config = {} }) {
  const resolvedChatService = chatService || createChatService({ labsService });
  const app = express();
  app.use(express.json());
  app.use(cookieParser());

  app.use(async (req, res, next) => {
    try {
      const bearer = req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : null;
      const token = bearer || req.cookies?.session_token || null;
      req.teacher = await authService.getTeacherForToken(token);
      next();
    } catch (err) {
      next(err);
    }
  });

  function requireApiAuth(req, res, next) {
    if (!req.teacher) {
      return res.status(401).json({ error: 'Please sign in to continue.' });
    }
    next();
  }

  function requirePageAuth(req, res, next) {
    if (!req.teacher) {
      return res.redirect('/login');
    }
    next();
  }

  app.get('/health', (req, res) => {
    res.json({ ok: true });
  });

  app.use('/api/auth', createAuthRoutes({ authService, config }));
  app.use('/api/labs', requireApiAuth, createLabsRoutes({ labsService, config }));
  app.use('/api/bookings', requireApiAuth, createBookingsRoutes({ bookingsService }));
  app.use('/api/chat', requireApiAuth, createChatRoutes({ chatService: resolvedChatService, config }));

  // Page routes
  app.get('/', (req, res) => {
    res.redirect(req.teacher ? '/labs' : '/login');
  });
  app.get('/login', (req, res) => {
    if (req.teacher) return res.redirect('/labs');
    res.sendFile(path.join(PUBLIC_DIR, 'login.html'));
  });
  app.get('/labs', requirePageAuth, (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'labs.html'));
  });
  app.get('/labs/:id', requirePageAuth, (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'lab.html'));
  });

  app.use(express.static(PUBLIC_DIR));

  app.use((err, req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error(err);
    return res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  });

  return app;
}
