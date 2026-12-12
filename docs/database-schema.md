# Database schema

Ticket: RAZ-26. The SQL lives in [`backend/db/schema.sql`](../backend/db/schema.sql).

Database: PostgreSQL (an assumption, easy to change before the backend is built).

## Tables

### users
| Column | Type | Notes |
|---|---|---|
| id | UUID | primary key |
| username | text | unique |
| email | text | unique |
| password_hash | text | hashed password, never the plain one |
| display_name | text | |
| created_at | timestamptz | |

### conversations
One table for both 1-to-1 chats and groups.

| Column | Type | Notes |
|---|---|---|
| id | UUID | primary key |
| type | text | `direct` or `group` |
| name | text | required for groups, empty for direct chats |
| created_by | UUID | references users |
| created_at | timestamptz | |

### conversation_members
Which users belong to which conversation.

| Column | Type | Notes |
|---|---|---|
| conversation_id | UUID | references conversations |
| user_id | UUID | references users |
| role | text | `member` or `admin` |
| joined_at | timestamptz | |

Primary key: (conversation_id, user_id), so a user cannot join the same conversation twice.

### messages
| Column | Type | Notes |
|---|---|---|
| id | UUID | primary key |
| conversation_id | UUID | references conversations |
| sender_id | UUID | references users |
| body | text | not empty |
| created_at | timestamptz | |

## Relationships

```mermaid
erDiagram
    users ||--o{ conversation_members : "joins"
    conversations ||--o{ conversation_members : "has"
    conversations ||--o{ messages : "contains"
    users ||--o{ messages : "sends"
    users ||--o{ conversations : "creates"
```

- A user can be in many conversations, and a conversation has many users. The `conversation_members` table connects them (a many-to-many relationship).
- A conversation has many messages. A message belongs to one conversation and one sender.

## Design decisions

1. **Direct chats and groups share one table.** A 1-to-1 chat is a conversation with exactly two members. The messaging code is written once and works for both.
2. **Passwords are stored as hashes.** The database never holds the real password.
3. **UUIDs for ids.** They are hard to guess and can be created without asking the database.
4. **Deleting a conversation deletes its members and messages** (`ON DELETE CASCADE`).
5. **Index on messages (conversation_id, created_at).** Opening a chat loads the newest messages first, and this index keeps that fast as the table grows. The history and pagination tickets depend on it.
6. **Index on conversation_members (user_id).** It makes the chats list fast.

## Open points

- **One direct chat per pair of users:** the schema does not enforce it yet. The backend will check it when a chat is created.
- **Message status** (delivered, read), **attachments**, and **editing or deleting messages** are not part of the first version.
- The SQL was written carefully but has not been run against a real PostgreSQL server yet.
