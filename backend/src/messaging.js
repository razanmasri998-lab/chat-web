// Data access for conversations and messages (RAZ-32).
// db is anything with query(sql, params) -> { rows }.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_LENGTH = 2000;

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

// Returns the cleaned message text, or null if it is not acceptable.
function cleanBody(body) {
  if (typeof body !== 'string') return null;
  const trimmed = body.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_BODY_LENGTH) return null;
  return trimmed;
}

function createMessaging(db) {
  async function userExists(userId) {
    const { rows } = await db.query('SELECT 1 FROM users WHERE id = $1', [userId]);
    return rows.length > 0;
  }

  // The one direct chat between two users, creating it if it does not exist.
  // Known limit: two requests at the very same moment could create two chats
  // (the schema does not enforce one direct chat per pair yet).
  async function getOrCreateDirectConversation(userId, otherUserId) {
    const found = await db.query(
      `SELECT c.id
         FROM conversations c
         JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = $1
         JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = $2
        WHERE c.type = 'direct'
        LIMIT 1`,
      [userId, otherUserId]
    );
    if (found.rows[0]) return { id: found.rows[0].id, created: false };

    const conv = await db.query(
      `INSERT INTO conversations (type, created_by) VALUES ('direct', $1) RETURNING id`,
      [userId]
    );
    const id = conv.rows[0].id;
    try {
      await db.query(
        `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3)`,
        [id, userId, otherUserId]
      );
    } catch (err) {
      // do not leave a chat with no members behind
      await db.query('DELETE FROM conversations WHERE id = $1', [id]);
      throw err;
    }
    return { id, created: true };
  }

  async function getMemberIds(conversationId) {
    const { rows } = await db.query(
      'SELECT user_id FROM conversation_members WHERE conversation_id = $1',
      [conversationId]
    );
    return rows.map((r) => r.user_id);
  }

  async function insertMessage(conversationId, senderId, body) {
    const { rows } = await db.query(
      `INSERT INTO messages (conversation_id, sender_id, body)
       VALUES ($1, $2, $3)
       RETURNING id, conversation_id, sender_id, body, created_at`,
      [conversationId, senderId, body]
    );
    const r = rows[0];
    return {
      id: r.id,
      conversationId: r.conversation_id,
      senderId: r.sender_id,
      body: r.body,
      createdAt: r.created_at,
    };
  }

  return { userExists, getOrCreateDirectConversation, getMemberIds, insertMessage };
}

module.exports = { createMessaging, isUuid, cleanBody, MAX_BODY_LENGTH };
