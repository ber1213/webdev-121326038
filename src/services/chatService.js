import { defaultGeminiChatClient } from './classSuggestionService.js';
import { AppError } from './errors.js';
import { formatLocalDate, isValidDateString, VALID_SLOTS } from './labsService.js';

/**
 * Add days to a YYYY-MM-DD date string in UTC.
 */
function addDays(dateStr, days) {
  const date = new Date(`${dateStr}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Resolve target YYYY-MM-DD date from user message, page context, or today.
 */
export function resolveTargetDate(text, contextDate, todayStr) {
  const explicit = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (explicit) {
    return explicit[1];
  }
  if (/\btomorrow\b/i.test(text)) {
    return addDays(todayStr, 1);
  }
  if (isValidDateString(contextDate)) {
    return contextDate;
  }
  return todayStr;
}

/**
 * Match a lab mentioned by number or id in text, falling back to active page labId.
 */
export function findLabInMessage(text, labs, contextLabId) {
  const lower = text.toLowerCase();
  const byNumber = labs.find((lab) => lower.includes(String(lab.labNumber).toLowerCase()));
  if (byNumber) {
    return byNumber;
  }
  const idMatch = text.match(/\blab\s*#?\s*(\d+)\b/i);
  if (idMatch) {
    const byId = labs.find((lab) => lab.id === Number(idMatch[1]));
    if (byId) return byId;
  }
  return labs.find((lab) => lab.id === Number(contextLabId)) || null;
}

/**
 * Extract a valid booking hour (8..17) from a user message.
 */
export function extractSlotHour(text) {
  const match = text.match(/\b(\d{1,2})\s*:\s*00\b|\bat\s+(\d{1,2})\b/i);
  if (!match) return null;
  const hour = Number(match[1] ?? match[2]);
  return VALID_SLOTS.includes(hour) ? hour : null;
}

function formatLabSummary(lab) {
  const features = [
    lab.hasPcs ? 'PCs' : null,
    lab.hasProjector ? 'Projector' : null,
    lab.hasLargeScreen ? 'Large screen' : null,
    lab.hasWifi ? 'WiFi' : null,
  ].filter(Boolean);
  return `Lab ${lab.labNumber} (id=${lab.id}, ${lab.seatCapacity} seats${features.length ? `, ${features.join(', ')}` : ''})`;
}

/**
 * Sanitize chat history so only valid user/model turns are sent to the model.
 */
function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .slice(-6)
    .filter((item) => item && typeof item.text === 'string' && item.text.trim())
    .map((item) => ({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: item.text.trim().slice(0, 500) }],
    }));
}

function unavailableSlotMessage(labNumber, bookingDate, slot) {
  if (slot.past) {
    return `Cannot book ${slot.label} on ${bookingDate} because that timeslot has already passed.`;
  }
  return `Lab ${labNumber} is already booked at ${slot.label} on ${bookingDate}.`;
}

/**
 * Re-check a model-proposed booking action against live lab/slot data.
 */
export async function verifyProposedBooking(action, labsService) {
  if (!action || action.type !== 'book') {
    return { valid: false, proposedAction: null, note: null };
  }
  const labId = Number(action.labId);
  const slotHour = Number(action.slotHour);
  const bookingDate = String(action.bookingDate || '');
  if (!Number.isInteger(labId) || labId <= 0 || !isValidDateString(bookingDate) || !VALID_SLOTS.includes(slotHour)) {
    return {
      valid: false,
      proposedAction: null,
      note: 'Please choose a valid lab, date (YYYY-MM-DD), and 1-hour slot between 08:00 and 17:00.',
    };
  }
  try {
    const details = await labsService.getLabDetails(labId, bookingDate);
    const slot = details.slots.find((s) => s.slotHour === slotHour);
    if (!slot.available) {
      return {
        valid: false,
        proposedAction: null,
        note: unavailableSlotMessage(details.lab.labNumber, bookingDate, slot),
      };
    }
    return {
      valid: true,
      proposedAction: {
        type: 'book',
        labId: details.lab.id,
        labNumber: details.lab.labNumber,
        bookingDate,
        slotHour,
        slotLabel: slot.label,
      },
      note: null,
    };
  } catch {
    return {
      valid: false,
      proposedAction: null,
      note: 'That lab could not be found in the current catalog.',
    };
  }
}

/**
 * Deterministic rule-based assistant reply when the model is unconfigured, slow, or invalid.
 */
function buildFallbackReply({ text, labs, targetLab, targetDate, schedulesByLabId, reason }) {
  const wantsBooking = /\b(book|reserve|schedule)\b/i.test(text);
  const slotHour = extractSlotHour(text);

  if (wantsBooking) {
    if (!targetLab || slotHour === null) {
      return {
        reply: 'To prepare a booking, please include the lab (for example, C305) and starting hour (08:00 to 17:00).',
        proposedAction: null,
        source: 'fallback',
        reason,
      };
    }
    const schedule = schedulesByLabId.get(targetLab.id);
    const slot = schedule.slots.find((s) => s.slotHour === slotHour);
    if (!slot.available) {
      return {
        reply: unavailableSlotMessage(targetLab.labNumber, targetDate, slot),
        proposedAction: null,
        source: 'fallback',
        reason,
      };
    }
    return {
      reply: `Lab ${targetLab.labNumber} is free at ${slot.label} on ${targetDate}. Click Confirm booking below to reserve it.`,
      proposedAction: {
        type: 'book',
        labId: targetLab.id,
        labNumber: targetLab.labNumber,
        bookingDate: targetDate,
        slotHour: slot.slotHour,
        slotLabel: slot.label,
      },
      source: 'fallback',
      reason,
    };
  }

  if (targetLab) {
    const schedule = schedulesByLabId.get(targetLab.id);
    const freeLabels = schedule.slots.filter((s) => s.available).map((s) => s.label);
    const freeText = freeLabels.length
      ? `Free timeslots on ${targetDate}: ${freeLabels.join(', ')}.`
      : `No free timeslots remain on ${targetDate}.`;
    return {
      reply: `${formatLabSummary(targetLab)}. ${freeText}`,
      proposedAction: null,
      source: 'fallback',
      reason,
    };
  }

  const catalogText = labs.length
    ? labs.map(formatLabSummary).join('; ')
    : 'No labs are configured yet.';
  return {
    reply: `Available labs: ${catalogText}. Ask about a lab's timeslots or say e.g. "Book C305 at 14:00 on ${targetDate}".`,
    proposedAction: null,
    source: 'fallback',
    reason,
  };
}

/**
 * Chat service: grounded lab Q&A and confirm-to-book proposals.
 * Never logs prompts and never sends teacher personal data to the model.
 */
export function createChatService({ labsService }) {
  return {
    async reply({ teacherId, message, history = [], context = {} }, options = {}) {
      if (!teacherId) {
        throw new AppError(401, 'UNAUTHORIZED', 'Sign in is required to use the assistant.');
      }
      const text = typeof message === 'string' ? message.trim() : '';
      if (!text || text.length > 500) {
        throw new AppError(400, 'INVALID_MESSAGE', 'Please enter a message between 1 and 500 characters.');
      }

      const todayStr = options.today || formatLocalDate();
      const targetDate = resolveTargetDate(text, context?.date, todayStr);
      const labs = await labsService.listLabs();
      const targetLab = findLabInMessage(text, labs, context?.labId);

      const schedules = await Promise.all(
        labs.map((lab) => labsService.getLabDetails(lab.id, targetDate))
      );
      const schedulesByLabId = new Map(schedules.map((s) => [s.lab.id, s]));

      const apiKey = options.geminiApiKey ?? options.apiKey ?? process.env.GEMINI_API_KEY;
      const modelName = options.modelName ?? process.env.MODEL_NAME ?? 'gemini-2.5-flash';
      const timeoutMs = options.timeoutMs ?? 10000;
      const client = options.chatClient ?? options.client ?? defaultGeminiChatClient;

      if (!apiKey) {
        return buildFallbackReply({
          text,
          labs,
          targetLab,
          targetDate,
          schedulesByLabId,
          reason: 'AI service is not configured. Using rule-based assistant.',
        });
      }

      const sanitizedSchedule = schedules.map((s) => ({
        labId: s.lab.id,
        labNumber: s.lab.labNumber,
        seatCapacity: s.lab.seatCapacity,
        hasPcs: s.lab.hasPcs,
        hasProjector: s.lab.hasProjector,
        hasLargeScreen: s.lab.hasLargeScreen,
        hasWifi: s.lab.hasWifi,
        date: s.bookingDate,
        freeHours: s.slots.filter((slot) => slot.available).map((slot) => slot.slotHour),
      }));

      const systemPrompt = [
        'You are the Le_Booker-v1 lab booking assistant for university teachers.',
        `Today is ${todayStr}. Target date in context is ${targetDate}.`,
        targetLab ? `Focused lab: Lab ${targetLab.labNumber} (id=${targetLab.id}).` : 'No specific lab is focused.',
        `Real-time lab catalog and free hours for ${targetDate}: ${JSON.stringify(sanitizedSchedule)}.`,
        'Rules: Answer using ONLY the real-time data above. Never invent labs, specs, or availability.',
        'Valid 1-hour slot hours are integers 8 to 17 (e.g. 14 means 14:00-15:00).',
        'If the teacher asks to book a free slot, set action to {"type":"book","labId":<int>,"bookingDate":"YYYY-MM-DD","slotHour":<int>} and tell them to click Confirm booking.',
        'Never claim a booking is already saved; bookings only save after confirmation.',
        'Return strict JSON: {"reply":"<concise answer>","action":null | {"type":"book","labId":1,"bookingDate":"YYYY-MM-DD","slotHour":14}}.',
      ].join(' ');

      const contents = [
        ...sanitizeHistory(history),
        { role: 'user', parts: [{ text }] },
      ];

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const raw = await client({ systemPrompt, contents }, { apiKey, modelName, signal: controller.signal });
        clearTimeout(timer);

        let parsed;
        try {
          parsed = JSON.parse(String(raw).trim());
        } catch {
          parsed = null;
        }

        const replyText = typeof parsed?.reply === 'string' ? parsed.reply.trim() : '';
        if (!replyText) {
          return buildFallbackReply({
            text,
            labs,
            targetLab,
            targetDate,
            schedulesByLabId,
            reason: 'AI returned an invalid response. Using rule-based assistant.',
          });
        }

        const verified = await verifyProposedBooking(parsed.action, labsService);
        const finalReply = verified.note ? `${replyText} (${verified.note})` : replyText;

        return {
          reply: finalReply,
          proposedAction: verified.proposedAction,
          source: 'model',
          reason: null,
        };
      } catch {
        clearTimeout(timer);
        return buildFallbackReply({
          text,
          labs,
          targetLab,
          targetDate,
          schedulesByLabId,
          reason: 'AI assistant timed out or was rate-limited. Using rule-based assistant.',
        });
      }
    },
  };
}
