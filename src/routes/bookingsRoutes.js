import express from 'express';

export function createBookingsRoutes({ bookingsService }) {
  const router = express.Router();

  router.post('/', async (req, res, next) => {
    try {
      const { labId, bookingDate, slotHour } = req.body || {};
      const booking = await bookingsService.bookLab({
        labId,
        teacherId: req.teacher?.id,
        bookingDate,
        slotHour,
      });
      res.status(201).json({ booking });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const result = await bookingsService.cancelBooking({
        bookingId: req.params.id,
        teacherId: req.teacher?.id,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
