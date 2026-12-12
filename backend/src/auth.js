const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const USERNAME_RE = /^[A-Za-z0-9_]{3,30}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Used so a login for an unknown email takes the same time as a wrong password.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
  };
}

function validateSignup({ username, email, password, displayName }) {
  const errors = {};
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
    errors.username = '3-30 characters: letters, digits, underscore';
  }
  if (typeof email !== 'string' || !EMAIL_RE.test(email) || email.length > 254) {
    errors.email = 'invalid email';
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    errors.password = '8-72 characters';
  }
  if (displayName !== undefined && (typeof displayName !== 'string' || displayName.length > 60)) {
    errors.displayName = 'max 60 characters';
  }
  return errors;
}

function createAuth({ db, config }) {
  const cookieOptions = {
    httpOnly: true, // JavaScript in the browser cannot read it
    sameSite: 'lax',
    secure: config.isProduction,
    path: '/',
  };

  function issueToken(res, userId) {
    const token = jwt.sign({ sub: userId }, config.jwtSecret, {
      expiresIn: config.tokenTtlSeconds,
    });
    res.cookie(config.cookieName, token, {
      ...cookieOptions,
      maxAge: config.tokenTtlSeconds * 1000,
    });
  }

  // Middleware: lets the request through only if it carries a valid token.
  async function requireAuth(req, res, next) {
    try {
      const token = req.cookies && req.cookies[config.cookieName];
      if (!token) return res.status(401).json({ error: 'not_authenticated' });
      const payload = jwt.verify(token, config.jwtSecret);
      const { rows } = await db.query(
        'SELECT id, username, email, display_name FROM users WHERE id = $1',
        [payload.sub]
      );
      if (!rows[0]) return res.status(401).json({ error: 'not_authenticated' });
      req.user = rows[0];
      next();
    } catch (err) {
      if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'not_authenticated' });
      }
      next(err);
    }
  }

  const router = express.Router();

  router.post('/signup', async (req, res, next) => {
    try {
      const body = req.body || {};
      const errors = validateSignup(body);
      if (Object.keys(errors).length) {
        return res.status(400).json({ error: 'validation_failed', fields: errors });
      }
      const passwordHash = await bcrypt.hash(body.password, 10);
      const { rows } = await db.query(
        `INSERT INTO users (username, email, password_hash, display_name)
         VALUES ($1, $2, $3, $4)
         RETURNING id, username, email, display_name`,
        [body.username, body.email.toLowerCase(), passwordHash, body.displayName || null]
      );
      issueToken(res, rows[0].id);
      res.status(201).json({ user: publicUser(rows[0]) });
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ error: 'username_or_email_taken' });
      }
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const { email, password } = req.body || {};
      if (typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ error: 'validation_failed' });
      }
      const { rows } = await db.query(
        `SELECT id, username, email, display_name, password_hash
         FROM users WHERE email = $1`,
        [email.toLowerCase()]
      );
      const user = rows[0];
      const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
      if (!user || !ok) {
        // Same message for both cases: do not reveal which emails exist.
        return res.status(401).json({ error: 'invalid_credentials' });
      }
      issueToken(res, user.id);
      res.json({ user: publicUser(user) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', (req, res) => {
    res.clearCookie(config.cookieName, cookieOptions);
    res.status(204).end();
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  return { router, requireAuth };
}

module.exports = { createAuth };
