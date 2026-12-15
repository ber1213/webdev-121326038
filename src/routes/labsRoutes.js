import express from 'express';
import { formatLocalDate } from '../services/labsService.js';

export function createLabsRoutes({ labsService, config = {} }) {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
    try {
      const labs = await labsService.listLabs();
      res.json({ labs });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const date = req.query.date || formatLocalDate();
      const details = await labsService.getLabDetails(req.params.id, String(date));
      res.json(details);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/suggest-class', async (req, res, next) => {
    try {
      const date = req.body?.date || formatLocalDate();
      const result = await labsService.suggestClass(req.params.id, String(date), config);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
