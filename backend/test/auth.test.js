const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { newDb, DataType } = require('pg-mem');
const { createApp } = require('../src/app');

const config = {
  jwtSecret: 'test-secret',
  tokenTtlSeconds: 3600,
  cookieName: 'token',
  isProduction: false,
};

let app;
before(() => {
  // In-memory PostgreSQL stand-in, loaded with the real schema file.
  const mem = newDb();
  mem.public.registerFunction({
    name: 'gen_random_uuid',
    returns: DataType.uuid,
    implementation: () => require('node:crypto').randomUUID(),
    impure: true,
  });
  mem.public.registerFunction({
    name: 'length',
    args: [DataType.text],
    returns: DataType.integer,
    implementation: (t) => t.length,
  });
  mem.public.none(fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8'));
  const { Pool } = mem.adapters.createPg();
  app = createApp({ db: new Pool(), config });
});

const user = { username: 'razan_1', email: 'Razan@Example.com', password: 'secret-pass-1', displayName: 'Razan' };

test('signup creates user, sets cookie, hides password', async () => {
  const res = await request(app).post('/api/auth/signup').send(user);
  assert.equal(res.status, 201);
  assert.equal(res.body.user.username, 'razan_1');
  assert.equal(res.body.user.email, 'razan@example.com');
  assert.equal(JSON.stringify(res.body).includes('password'), false);
  assert.match(res.headers['set-cookie'][0], /token=.*HttpOnly/);
});

test('signup rejects duplicates with 409', async () => {
  const res = await request(app).post('/api/auth/signup').send(user);
  assert.equal(res.status, 409);
});

test('signup validates input', async () => {
  const res = await request(app).post('/api/auth/signup').send({ username: 'a', email: 'x', password: '1' });
  assert.equal(res.status, 400);
  assert.deepEqual(Object.keys(res.body.fields).sort(), ['email', 'password', 'username']);
});

test('login works, wrong password and unknown email give the same 401', async () => {
  const ok = await request(app).post('/api/auth/login').send({ email: 'razan@example.com', password: user.password });
  assert.equal(ok.status, 200);
  const bad = await request(app).post('/api/auth/login').send({ email: 'razan@example.com', password: 'wrong-pass-1' });
  const none = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'whatever-1' });
  assert.equal(bad.status, 401);
  assert.equal(none.status, 401);
  assert.deepEqual(bad.body, none.body);
});

test('me requires a valid token; logout clears it', async () => {
  assert.equal((await request(app).get('/api/auth/me')).status, 401);
  assert.equal((await request(app).get('/api/auth/me').set('Cookie', 'token=garbage')).status, 401);

  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: 'razan@example.com', password: user.password });
  const me = await agent.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.username, 'razan_1');

  assert.equal((await agent.post('/api/auth/logout')).status, 204);
  assert.equal((await agent.get('/api/auth/me')).status, 401);
});

test('invalid JSON gives 400, unknown route 404', async () => {
  const bad = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{oops');
  assert.equal(bad.status, 400);
  assert.equal((await request(app).get('/nope')).status, 404);
});

test('an expired token is rejected by /me', async () => {
  const signup = await request(app).post('/api/auth/signup').send({ username: 'exp_user', email: 'exp@example.com', password: 'secret-pass-1' });
  const expired = jwt.sign({ sub: signup.body.user.id }, config.jwtSecret, { expiresIn: -10 });
  const res = await request(app).get('/api/auth/me').set('Cookie', `token=${expired}`);
  assert.equal(res.status, 401);
});

test('signup without displayName falls back to the username', async () => {
  const res = await request(app).post('/api/auth/signup').send({ username: 'no_name', email: 'noname@example.com', password: 'secret-pass-1' });
  assert.equal(res.status, 201);
  assert.equal(res.body.user.displayName, 'no_name');
});
