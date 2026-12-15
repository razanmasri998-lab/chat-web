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

Each connected user joins a private room `user:<id>`, used later to deliver messages.
