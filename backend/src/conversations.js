const express = require('express');
const { isUuid } = require('./messaging');

// HTTP routes for conversations. Every route needs a logged-in user.
function createConversationsRouter({ messaging, requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);

  // Open (or create) the 1-to-1 chat with another user.
  router.post('/direct', async (req, res, next) => {
    try {
      const { userId } = req.body || {};
      if (!isUuid(userId)) return res.status(400).json({ error: 'validation_failed' });
      if (userId === req.user.id) return res.status(400).json({ error: 'cannot_chat_with_self' });
      if (!(await messaging.userExists(userId))) return res.status(404).json({ error: 'user_not_found' });

      const { id, created } = await messaging.getOrCreateDirectConversation(req.user.id, userId);
      res.status(created ? 201 : 200).json({ conversation: { id, type: 'direct' } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createConversationsRouter };
