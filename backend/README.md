# Backend

Node.js + Express API with PostgreSQL.

## Run

```bash
cd backend
npm install
# set PORT, DATABASE_URL, JWT_SECRET (see ../.env.example); apply db/schema.sql first
npm start
npm test        # runs against an in-memory PostgreSQL stand-in (pg-mem)
```

## Auth API (RAZ-30)

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/signup` | create account, log in |
| POST | `/api/auth/login` | log in with email + password |
| POST | `/api/auth/logout` | clear the login cookie |
| GET | `/api/auth/me` | who am I (needs login) |
| POST | `/api/conversations/direct` | open (or create) the 1-to-1 chat with another user, body `{ userId }` (needs login) |
| GET | `/health` | server is alive |

The login token (JWT) is stored in an HttpOnly cookie. Passwords are hashed with bcrypt.

## Real-time (WebSocket) (RAZ-38)

Socket.IO runs on the same port as the API. A connection is accepted only if the
browser sends a valid login cookie (same JWT as the HTTP API); otherwise the
connection fails with `not_authenticated`.

| Event | Direction | Purpose |
|---|---|---|
| `ready` | server → client | connection accepted, sends `{ user }` |
| `ping` | client → server | check the connection, replies `{ pong: true }` |
| `message:send` | client → server | send `{ conversationId, body }`; ack `{ ok: true, message }` or `{ ok: false, error }` (`invalid_message`, `not_a_member`, `internal_error`) |
| `message:new` | server → client | a new message in one of your conversations (not sent back to the tab that sent it) |

Each connected user joins a private room `user:<id>`, used later to deliver messages.

## 1-to-1 messaging (RAZ-32)

Flow: `POST /api/conversations/direct` gives the chat id, then `message:send` over the
WebSocket saves the message and delivers it live to the other member(s) and the sender's
other tabs. Only members of a conversation can send to it. Text is trimmed, 1-2000 characters.

Known limits: one direct chat per pair is not enforced by the database yet (two requests at the
same instant could create two); no rate limiting yet; history loading is RAZ-34.
