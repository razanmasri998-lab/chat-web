const { Server } = require('socket.io');
const { parseCookie } = require('cookie');

// Attaches the real-time (WebSocket) server to an existing HTTP server.
// authenticateToken: the same login check the HTTP API uses.
function createRealtime({ httpServer, config, authenticateToken }) {
  const io = new Server(httpServer, {
    cors: { origin: config.clientOrigin, credentials: true },
  });

  // Runs once for every new connection, before it is accepted.
  // The browser sends the login cookie automatically with the handshake.
  io.use(async (socket, next) => {
    try {
      const cookies = parseCookie(socket.handshake.headers.cookie || '');
      const user = await authenticateToken(cookies[config.cookieName]);
      if (!user) return next(new Error('not_authenticated'));
      socket.data.user = user;
      next();
    } catch (err) {
      console.error(err);
      next(new Error('internal_error'));
    }
  });

  io.on('connection', (socket) => {
    const { user } = socket.data;
    // Private room for this user: later, messages for them are sent to this room,
    // so every open tab/device of the same user receives them.
    socket.join(`user:${user.id}`);
    socket.emit('ready', { user: { id: user.id, username: user.username } });

    // Simple round trip to check that the live connection works.
    socket.on('ping', (ack) => {
      if (typeof ack === 'function') ack({ pong: true });
    });
  });

  return io;
}

module.exports = { createRealtime };
