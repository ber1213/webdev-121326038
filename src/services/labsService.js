import { suggestClassForLab } from './classSuggestionService.js';
import { AppError } from './errors.js';

export const VALID_SLOTS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

export function formatSlotLabel(hour) {
  const start = String(hour).padStart(2, '0') + ':00';
  const end = String(hour + 1).padStart(2, '0') + ':00';
  return `${start}–${end}`;
}

export function isValidDateString(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/**
 * Labs service: listing labs and computing available 1-hour timeslots.
 */
export function createLabsService({ labsData, bookingsData }) {
  return {
    async listLabs() {
      return labsData.listLabs();
    },

    async getLabDetails(labId, bookingDate) {
      const id = Number(labId);
      if (!Number.isInteger(id) || id <= 0) {
        throw new AppError(400, 'INVALID_LAB_ID', 'Lab id must be a positive integer.');
      }
      if (!isValidDateString(bookingDate)) {
        throw new AppError(400, 'INVALID_DATE', 'Date must be in YYYY-MM-DD format.');
      }
      const lab = await labsData.getLabById(id);
      if (!lab) {
        throw new AppError(404, 'LAB_NOT_FOUND', 'Lab not found.');
      }
      const bookings = await bookingsData.listBookingsForLabDate(id, bookingDate);
      const byHour = new Map(bookings.map((b) => [b.slotHour, b]));

      const slots = VALID_SLOTS.map((slotHour) => {
        const booking = byHour.get(slotHour);
        return {
          slotHour,
          label: formatSlotLabel(slotHour),
          available: !booking,
          bookingId: booking ? booking.id : null,
          bookedByTeacherId: booking ? booking.teacherId : null,
          bookedByName: booking ? booking.teacherName : null,
        };
      });

      return { lab, bookingDate, slots };
    },

    async suggestClass(labId, bookingDate, options = {}) {
      const { lab } = await this.getLabDetails(labId, bookingDate);
      return suggestClassForLab(lab, {
        apiKey: options.geminiApiKey ?? options.apiKey ?? process.env.GEMINI_API_KEY,
        modelName: options.modelName ?? process.env.MODEL_NAME ?? 'gemini-2.5-flash',
        client: options.modelClient ?? options.client,
      });
    },
  };
}
