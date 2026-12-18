const express = require('express');
const cookieParser = require('cookie-parser');
const { createAuth } = require('./auth');
const { createMessaging } = require('./messaging');
const { createConversationsRouter } = require('./conversations');

function createApp({ db, config }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());

  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  const auth = createAuth({ db, config });
  app.use('/api/auth', auth.router);

  const messaging = createMessaging(db);
  app.use('/api/conversations', createConversationsRouter({ messaging, requireAuth: auth.requireAuth }));

  app.use((req, res) => res.status(404).json({ error: 'not_found' }));

  // Last-resort error handler: never leak internals to the client.
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'invalid_json' });
    }
    console.error(err);
    res.status(500).json({ error: 'internal_error' });
  });

  // The server needs the token check too (for WebSocket connections).
  app.locals.authenticateToken = auth.authenticateToken;
  app.locals.messaging = messaging;

  return app;
}

module.exports = { createApp };
