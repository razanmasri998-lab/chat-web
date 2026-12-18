const { Server } = require('socket.io');
const { parseCookie } = require('cookie');
const { isUuid, cleanBody } = require('./messaging');

// Attaches the real-time (WebSocket) server to an existing HTTP server.
// authenticateToken: the same login check the HTTP API uses.
// messaging: data access for conversations and messages.
function createRealtime({ httpServer, config, authenticateToken, messaging }) {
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

    // Send a message to a conversation. The client gets an ack with the saved
    // message; everyone else in the conversation (and the sender's other
    // tabs) receive a 'message:new' event.
    socket.on('message:send', async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const { conversationId, body } = payload || {};
        const text = cleanBody(body);
        if (!isUuid(conversationId) || text === null) {
          return reply({ ok: false, error: 'invalid_message' });
        }
        const memberIds = await messaging.getMemberIds(conversationId);
        if (!memberIds.includes(user.id)) {
          return reply({ ok: false, error: 'not_a_member' });
        }
        const message = await messaging.insertMessage(conversationId, user.id, text);
        const rooms = memberIds.map((id) => `user:${id}`);
        io.to(rooms).except(socket.id).emit('message:new', message);
        reply({ ok: true, message });
      } catch (err) {
        console.error(err);
        reply({ ok: false, error: 'internal_error' });
      }
    });
  });

  return io;
}

module.exports = { createRealtime };
