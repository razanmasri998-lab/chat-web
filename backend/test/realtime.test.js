const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const { io: connect } = require('socket.io-client');
const { newDb, DataType } = require('pg-mem');
const { createApp } = require('../src/app');
const { createRealtime } = require('../src/realtime');

const config = {
  jwtSecret: 'test-secret',
  tokenTtlSeconds: 3600,
  cookieName: 'token',
  clientOrigin: 'http://localhost:5173',
  isProduction: false,
};

let httpServer, io, base, userId;
const clients = [];

// Opens a WebSocket with the given Cookie header and resolves with the outcome.
function open(cookieHeader) {
  return new Promise((resolve) => {
    const socket = connect(base, {
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: cookieHeader ? { Cookie: cookieHeader } : {},
    });
    clients.push(socket);
    socket.on('ready', (data) => resolve({ ok: true, socket, data }));
    socket.on('connect_error', (err) => resolve({ ok: false, message: err.message }));
  });
}

before(async () => {
  const mem = newDb();
  mem.public.registerFunction({
    name: 'gen_random_uuid', returns: DataType.uuid,
    implementation: () => require('node:crypto').randomUUID(), impure: true,
  });
  mem.public.registerFunction({
    name: 'length', args: [DataType.text], returns: DataType.integer, implementation: (t) => t.length,
  });
  mem.public.none(fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8'));
  const { Pool } = mem.adapters.createPg();
  const app = createApp({ db: new Pool(), config });
  httpServer = http.createServer(app);
  io = createRealtime({ httpServer, config, authenticateToken: app.locals.authenticateToken });
  await new Promise((r) => httpServer.listen(0, r));
  base = `http://localhost:${httpServer.address().port}`;

  // Real signup through the HTTP API, to get a real user id.
  const res = await fetch(`${base}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'ws_user', email: 'ws@example.com', password: 'secret-pass-1' }),
  });
  userId = (await res.json()).user.id;
});

after(async () => {
  clients.forEach((c) => c.close());
  io.close();
  await new Promise((r) => httpServer.close(r));
});

test('connection without a cookie is rejected', async () => {
  const r = await open();
  assert.equal(r.ok, false);
  assert.equal(r.message, 'not_authenticated');
});

test('connection with a forged token is rejected', async () => {
  const forged = jwt.sign({ sub: userId }, 'wrong-secret');
  const r = await open(`token=${forged}`);
  assert.equal(r.ok, false);
  assert.equal(r.message, 'not_authenticated');
});

test('connection with an expired token is rejected', async () => {
  const expired = jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: -10 });
  const r = await open(`token=${expired}`);
  assert.equal(r.ok, false);
  assert.equal(r.message, 'not_authenticated');
});

test('connection with a valid token is accepted and answers ping', async () => {
  const good = jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: 60 });
  const r = await open(`token=${good}`);
  assert.equal(r.ok, true);
  assert.equal(r.data.user.username, 'ws_user');
  const ack = await new Promise((resolve) => r.socket.emit('ping', resolve));
  assert.deepEqual(ack, { pong: true });
});
