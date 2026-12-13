import express from 'express';
import { AppError } from '../services/errors.js';

export function createAuthRoutes({ authService, config = {} }) {
  const router = express.Router();

  router.post('/login', async (req, res, next) => {
    try {
      const { email, password } = req.body || {};
      const { token, teacher } = await authService.loginWithPassword({ email, password });
      res.cookie('session_token', token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
      });
      res.json({ teacher });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const token = req.cookies?.session_token;
      await authService.logout(token);
      res.clearCookie('session_token', { path: '/' });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', (req, res) => {
    if (!req.teacher) {
      return res.status(401).json({ error: 'Not signed in.' });
    }
    res.json({ teacher: req.teacher });
  });

  router.get('/google', (req, res) => {
    const clientId = config.googleClientId || process.env.GOOGLE_CLIENT_ID;
    const baseUrl = (config.publicBaseUrl || process.env.PUBLIC_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
    if (!clientId) {
      return res.status(503).json({ error: 'Google sign-in is not configured on this server.' });
    }
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: `${baseUrl}/api/auth/google/callback`,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'online',
      prompt: 'select_account',
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });

  router.get('/google/callback', async (req, res, next) => {
    try {
      const code = req.query.code;
      if (!code) {
        throw new AppError(400, 'MISSING_CODE', 'Google authorization code is missing.');
      }
      const clientId = config.googleClientId || process.env.GOOGLE_CLIENT_ID;
      const clientSecret = config.googleClientSecret || process.env.GOOGLE_CLIENT_SECRET;
      const baseUrl = (config.publicBaseUrl || process.env.PUBLIC_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
      if (!clientId || !clientSecret) {
        throw new AppError(503, 'OAUTH_NOT_CONFIGURED', 'Google sign-in is not configured on this server.');
      }

      const { token } = await authService.exchangeGoogleCode({
        code,
        clientId,
        clientSecret,
        redirectUri: `${baseUrl}/api/auth/google/callback`,
        fetchImpl: config.fetchImpl,
      });
      res.cookie('session_token', token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
      });
      res.redirect('/labs');
    } catch (err) {
      next(err);
    }
  });

  return router;
}
