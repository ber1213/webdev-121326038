import { AppError } from './errors.js';
import { isSlotInPast, isValidDateString, VALID_SLOTS } from './labsService.js';

/**
 * Bookings service: booking and cancelling 1-hour lab timeslots.
 * Ownership and conflict rules live here, not in HTTP routes or MCP tools.
 */
export function createBookingsService({ labsData, bookingsData, now = () => new Date() }) {
  return {
    async bookLab({ labId, teacherId, bookingDate, slotHour }) {
      if (!teacherId) {
        throw new AppError(401, 'UNAUTHORIZED', 'Sign in is required to book a lab.');
      }
      const parsedLabId = Number(labId);
      const parsedHour = Number(slotHour);
      if (!Number.isInteger(parsedLabId) || parsedLabId <= 0) {
        throw new AppError(400, 'INVALID_LAB_ID', 'Lab id must be a positive integer.');
      }
      if (!isValidDateString(bookingDate)) {
        throw new AppError(400, 'INVALID_DATE', 'Date must be in YYYY-MM-DD format.');
      }
      if (!VALID_SLOTS.includes(parsedHour)) {
        throw new AppError(400, 'INVALID_SLOT', 'Timeslot must be a valid 1-hour block between 08:00 and 18:00.');
      }
      if (isSlotInPast(bookingDate, parsedHour, now())) {
        throw new AppError(400, 'PAST_TIMESLOT', 'Cannot book a timeslot that has already passed.');
      }

      const lab = await labsData.getLabById(parsedLabId);
      if (!lab) {
        throw new AppError(404, 'LAB_NOT_FOUND', 'Lab not found.');
      }

      const existing = await bookingsData.listBookingsForLabDate(parsedLabId, bookingDate);
      if (existing.some((b) => b.slotHour === parsedHour)) {
        throw new AppError(409, 'ALREADY_BOOKED', 'This lab is already booked');
      }

      try {
        return await bookingsData.createBooking({
          labId: parsedLabId,
          teacherId,
          bookingDate,
          slotHour: parsedHour,
        });
      } catch (err) {
        if (err && err.code === '23505') {
          throw new AppError(409, 'ALREADY_BOOKED', 'This lab is already booked');
        }
        throw err;
      }
    },

    async cancelBooking({ bookingId, teacherId }) {
      if (!teacherId) {
        throw new AppError(401, 'UNAUTHORIZED', 'Sign in is required to cancel a booking.');
      }
      const parsedBookingId = Number(bookingId);
      if (!Number.isInteger(parsedBookingId) || parsedBookingId <= 0) {
        throw new AppError(400, 'INVALID_BOOKING_ID', 'Booking id must be a positive integer.');
      }
      const booking = await bookingsData.findBookingById(parsedBookingId);
      if (!booking) {
        throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
      }
      if (booking.teacherId !== teacherId) {
        throw new AppError(403, 'FORBIDDEN', 'You may only cancel your own booking.');
      }
      await bookingsData.deleteBookingById(parsedBookingId);
      return { cancelled: true, bookingId: parsedBookingId };
    },
  };
}
