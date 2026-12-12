-- Chat Web database schema (PostgreSQL)
-- Ticket: RAZ-26

-- gen_random_uuid() is built in since PostgreSQL 13.

-- Users ------------------------------------------------------------------
CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username      TEXT        NOT NULL UNIQUE,
    email         TEXT        NOT NULL UNIQUE,
    password_hash TEXT        NOT NULL,  -- never store the plain password
    display_name  TEXT        NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Conversations: both 1-to-1 chats and groups --------------------------------
CREATE TABLE conversations (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type       TEXT        NOT NULL CHECK (type IN ('direct', 'group')),
    name       TEXT,                     -- used by groups only
    created_by UUID        NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- a group must have a name, a direct chat must not
    CHECK ((type = 'group' AND name IS NOT NULL) OR (type = 'direct' AND name IS NULL))
);

-- Who belongs to which conversation -----------------------------------------
CREATE TABLE conversation_members (
    conversation_id UUID        NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id         UUID        NOT NULL REFERENCES users(id)         ON DELETE CASCADE,
    role            TEXT        NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
    joined_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (conversation_id, user_id)
);

-- "Which conversations does this user belong to?" (chats list)
CREATE INDEX idx_conversation_members_user ON conversation_members (user_id);

-- Messages ---------------------------------------------------------------
CREATE TABLE messages (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID        NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    sender_id       UUID        NOT NULL REFERENCES users(id),
    body            TEXT        NOT NULL CHECK (length(body) > 0),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Loading chat history, newest first, with pagination
CREATE INDEX idx_messages_conversation_created
    ON messages (conversation_id, created_at DESC);
