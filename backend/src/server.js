const http = require('node:http');
const { config, assertConfig } = require('./config');
const { createPool } = require('./db');
const { createApp } = require('./app');
const { createRealtime } = require('./realtime');

assertConfig();
const app = createApp({ db: createPool(), config });
// One HTTP server carries both the normal API and the WebSocket connections.
const httpServer = http.createServer(app);
createRealtime({ httpServer, config, authenticateToken: app.locals.authenticateToken });

httpServer.listen(config.port, () => {
  console.log(`API + WebSocket listening on http://localhost:${config.port}`);
});
