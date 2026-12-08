import { randomBytes } from 'node:crypto';
import express from 'express';
import { SignJWT, jwtVerify } from 'jose';

const issuer = 'zuma-learning';
const audience = 'zuma-jwt-workshop';
const subject = 'sample-client';
const expiresIn = 120;

export function createLearningJwtRouter(clock = Date.now) {
  const key = randomBytes(32);
  const router = express.Router();
  router.post('/token', async (_req, res) => {
    const now = Math.floor(clock() / 1000);
    const token = await new SignJWT({ scope: 'syllabus:read' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(issuer).setAudience(audience).setSubject(subject)
      .setIssuedAt(now).setExpirationTime(now + expiresIn).sign(key);
    res.status(201).json({ token, expiresIn });
  });
  router.get('/profile', async (req, res) => {
    const received = /^Bearer ([A-Za-z0-9._-]{1,1024})$/.exec(req.get('authorization') ?? '');
    try {
      if (!received) throw new Error('Bearer token absent');
      const { payload } = await jwtVerify(received[1], key, {
        algorithms: ['HS256'], issuer, audience, subject, typ: 'JWT',
        requiredClaims: ['exp', 'iat', 'scope'], currentDate: new Date(clock()),
      });
      if (payload.scope !== 'syllabus:read') throw new Error('Scope does not match');
      res.json({ subject: payload.sub, scope: payload.scope, expiresAt: new Date(payload.exp * 1000).toISOString() });
    } catch {
      res.set('WWW-Authenticate', 'Bearer').status(401).json({ error: 'JWT_DEMO_UNAUTHORIZED' });
    }
  });
  return router;
}
