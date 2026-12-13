import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { AppError } from './errors.js';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Authentication and session service.
 */
export function createAuthService({ teachersData, sessionsData }) {
  async function issueSession(teacher) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await sessionsData.createSession({ token, teacherId: teacher.id, expiresAt });
    return {
      token,
      teacher: { id: teacher.id, email: teacher.email, name: teacher.name },
    };
  }

  return {
    async loginWithPassword({ email, password }) {
      if (!email || !password) {
        throw new AppError(400, 'MISSING_CREDENTIALS', 'Email and password are required.');
      }
      const teacher = await teachersData.findByEmail(email.trim());
      if (!teacher || !teacher.passwordHash) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      }
      const matches = await bcrypt.compare(password, teacher.passwordHash);
      if (!matches) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      }
      return issueSession(teacher);
    },

    async loginWithGoogleProfile({ googleId, email, emailVerified, name }) {
      if (!googleId || !email) {
        throw new AppError(400, 'INVALID_GOOGLE_PROFILE', 'Google profile is missing required fields.');
      }
      const byGoogle = await teachersData.findByGoogleId(googleId);
      if (byGoogle) {
        return issueSession(byGoogle);
      }
      if (!emailVerified) {
        throw new AppError(403, 'UNVERIFIED_EMAIL', 'Your Google email address must be verified to sign in.');
      }
      const byEmail = await teachersData.findByEmail(email);
      if (byEmail) {
        const linked = await teachersData.linkGoogleId(byEmail.id, googleId);
        return issueSession(linked);
      }
      const created = await teachersData.createTeacher({
        email,
        googleId,
        name: name || email.split('@')[0],
      });
      return issueSession(created);
    },

    async exchangeGoogleCode({ code, clientId, clientSecret, redirectUri, fetchImpl = fetch }) {
      const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: String(code),
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      if (!tokenRes.ok) {
        throw new AppError(401, 'GOOGLE_TOKEN_ERROR', 'Could not verify Google sign-in.');
      }
      const tokenJson = await tokenRes.json();
      const userRes = await fetchImpl('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      if (!userRes.ok) {
        throw new AppError(401, 'GOOGLE_PROFILE_ERROR', 'Could not fetch Google profile.');
      }
      const profile = await userRes.json();
      return this.loginWithGoogleProfile({
        googleId: profile.sub,
        email: profile.email,
        emailVerified: Boolean(profile.email_verified),
        name: profile.name,
      });
    },

    async getTeacherForToken(token) {
      if (!token) return null;
      const session = await sessionsData.findSessionByToken(token);
      return session ? session.teacher : null;
    },

    async logout(token) {
      if (!token) return;
      await sessionsData.deleteSession(token);
    },
  };
}
