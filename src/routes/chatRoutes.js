import express from 'express';

/**
 * Chat assistant HTTP routes (all protected by requireApiAuth).
 */
export function createChatRoutes({ chatService, config = {} }) {
  const router = express.Router();

  router.post('/', async (req, res, next) => {
    try {
      const { message, history, context } = req.body || {};
      const result = await chatService.reply(
        {
          teacherId: req.teacher?.id,
          message,
          history,
          context,
        },
        config
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
