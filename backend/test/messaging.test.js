const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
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

let httpServer, io, base, db;
const sockets = [];
const users = {};

async function post(url, body, cookie) {
  const res = await fetch(`${base}${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), cookie: (res.headers.getSetCookie()[0] || '').split(';')[0] };
}

async function signup(name) {
  const r = await post('/api/auth/signup', { username: name, email: `${name}@example.com`, password: 'secret-pass-1' });
  assert.equal(r.status, 201);
  users[name] = { id: r.body.user.id, cookie: r.cookie };
}

function open(name) {
  return new Promise((resolve, reject) => {
    const s = connect(base, { transports: ['websocket'], reconnection: false, extraHeaders: { Cookie: users[name].cookie } });
    sockets.push(s);
    s.on('ready', () => resolve(s));
    s.on('connect_error', reject);
  });
}

const emitAck = (socket, event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve));
const nextEvent = (socket, event, ms = 2000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`no ${event}`)), ms);
  socket.once(event, (data) => { clearTimeout(t); resolve(data); });
});
const expectNoEvent = (socket, event, ms = 300) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  socket.once(event, () => { clearTimeout(t); reject(new Error(`unexpected ${event}`)); });
});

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
  db = new Pool();
  const app = createApp({ db, config });
  httpServer = http.createServer(app);
  io = createRealtime({
    httpServer, config,
    authenticateToken: app.locals.authenticateToken,
    messaging: app.locals.messaging,
  });
  await new Promise((r) => httpServer.listen(0, r));
  base = `http://localhost:${httpServer.address().port}`;
  for (const n of ['alice', 'bob', 'carol']) await signup(n);
});

after(async () => {
  sockets.forEach((s) => s.close());
  io.close();
  await new Promise((r) => httpServer.close(r));
});

test('direct conversation: create once, same chat from both sides', async () => {
  const first = await post('/api/conversations/direct', { userId: users.bob.id }, users.alice.cookie);
  assert.equal(first.status, 201);
  const again = await post('/api/conversations/direct', { userId: users.bob.id }, users.alice.cookie);
  assert.equal(again.status, 200);
  assert.equal(again.body.conversation.id, first.body.conversation.id);
  const reverse = await post('/api/conversations/direct', { userId: users.alice.id }, users.bob.cookie);
  assert.equal(reverse.body.conversation.id, first.body.conversation.id);
  users.aliceBob = first.body.conversation.id;
});

test('direct conversation: rejects bad input and anonymous callers', async () => {
  assert.equal((await post('/api/conversations/direct', { userId: users.alice.id }, users.alice.cookie)).status, 400);
  assert.equal((await post('/api/conversations/direct', { userId: 'nope' }, users.alice.cookie)).status, 400);
  const ghost = '11111111-1111-4111-8111-111111111111';
  assert.equal((await post('/api/conversations/direct', { userId: ghost }, users.alice.cookie)).status, 404);
  assert.equal((await post('/api/conversations/direct', { userId: users.bob.id })).status, 401);
});

test('message is saved, acked to the sender and delivered live to the other user', async () => {
  const alice = await open('alice');
  const bob = await open('bob');
  const incoming = nextEvent(bob, 'message:new');
  const ack = await emitAck(alice, 'message:send', { conversationId: users.aliceBob, body: '  مرحبا  ' });
  assert.equal(ack.ok, true);
  assert.equal(ack.message.body, 'مرحبا');
  assert.equal(ack.message.senderId, users.alice.id);

  const received = await incoming;
  assert.equal(received.id, ack.message.id);
  assert.equal(received.body, 'مرحبا');

  const { rows } = await db.query('SELECT body, sender_id FROM messages WHERE id = $1', [ack.message.id]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sender_id, users.alice.id);
});

test("sender's other tab receives the message, the sending tab does not", async () => {
  const tab1 = await open('alice');
  const tab2 = await open('alice');
  const other = nextEvent(tab2, 'message:new');
  const none = expectNoEvent(tab1, 'message:new');
  const ack = await emitAck(tab1, 'message:send', { conversationId: users.aliceBob, body: 'two tabs' });
  assert.equal(ack.ok, true);
  assert.equal((await other).id, ack.message.id);
  await none;
});

test('a user who is not a member cannot send or receive', async () => {
  const carol = await open('carol');
  const bob = await open('bob');
  const before = (await db.query('SELECT count(*) AS n FROM messages')).rows[0].n;
  const noBob = expectNoEvent(bob, 'message:new');
  const ack = await emitAck(carol, 'message:send', { conversationId: users.aliceBob, body: 'let me in' });
  assert.deepEqual(ack, { ok: false, error: 'not_a_member' });
  await noBob;
  const after = (await db.query('SELECT count(*) AS n FROM messages')).rows[0].n;
  assert.equal(String(after), String(before));
});

test('invalid messages are rejected', async () => {
  const alice = await open('alice');
  for (const bad of [
    { conversationId: users.aliceBob, body: '   ' },
    { conversationId: users.aliceBob, body: 'x'.repeat(2001) },
    { conversationId: users.aliceBob, body: 42 },
    { conversationId: 'not-a-uuid', body: 'hi' },
    null,
  ]) {
    assert.deepEqual(await emitAck(alice, 'message:send', bad), { ok: false, error: 'invalid_message' });
  }
});
