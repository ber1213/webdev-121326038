import { AppError } from './errors.js';

export const ALLOWED_CLASS_TYPES = [
  'Computer Lab Exercise',
  'Lecture / Seminar',
  'Workshop / Group Project',
  'Multimedia Presentation',
  'Exam / Assessment',
];

/**
 * Deterministic rule-based fallback when the model key is missing, rate-limited, or times out.
 */
export function deterministicFallback(lab) {
  if (lab.hasPcs) {
    return lab.seatCapacity >= 25 ? 'Computer Lab Exercise' : 'Workshop / Group Project';
  }
  if (lab.hasProjector || lab.hasLargeScreen) {
    return 'Multimedia Presentation';
  }
  return 'Lecture / Seminar';
}

/**
 * Send a generateContent request to the configured Gemini model and return text.
 */
async function postToGemini(body, { apiKey, modelName, signal }) {
  const model = modelName || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Gemini API returned ${res.status}`);
  }
  const data = await res.json();
  try {
    return data.candidates[0].content.parts[0].text || '';
  } catch {
    return '';
  }
}

/**
 * Default Gemini 2.5 Flash text client using built-in fetch.
 */
export async function defaultGeminiClient(prompt, options) {
  return postToGemini(
    {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 40 },
    },
    options
  );
}

/**
 * Default Gemini 2.5 Flash chat client returning structured JSON text.
 * Only sanitized lab/schedule context and chat text are sent — no personal data leaves the app.
 */
export async function defaultGeminiChatClient({ systemPrompt, contents }, options) {
  return postToGemini(
    {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 350,
        responseMimeType: 'application/json',
      },
    },
    options
  );
}

/**
 * Suggest a class type suited for a lab using Gemini 2.5 Flash.
 * Only lab capacity and hardware specs are sent — no personal data leaves the app.
 */
export async function suggestClassForLab(
  lab,
  { apiKey, modelName = 'gemini-2.5-flash', timeoutMs = 10000, client = defaultGeminiClient } = {}
) {
  if (!lab) {
    throw new AppError(400, 'INVALID_LAB', 'Lab details are required.');
  }

  const fallback = deterministicFallback(lab);
  if (!apiKey) {
    return {
      suggestion: null,
      fallback,
      source: 'fallback',
      reason: 'AI service is not configured. Showing a rule-based suggestion instead.',
    };
  }

  const prompt = [
    `Lab specs: seats=${lab.seatCapacity}, PCs=${lab.hasPcs}, projector=${lab.hasProjector}, largeScreen=${lab.hasLargeScreen}, wifi=${lab.hasWifi}.`,
    `Pick the single best class type from this exact list: ${ALLOWED_CLASS_TYPES.join(', ')}.`,
    'Reply with only the exact class type name.',
  ].join(' ');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const raw = await client(prompt, { apiKey, modelName, signal: controller.signal });
    clearTimeout(timer);
    const normalized = String(raw).trim();
    const matched = ALLOWED_CLASS_TYPES.find((t) => t.toLowerCase() === normalized.toLowerCase());
    if (!matched) {
      return {
        suggestion: null,
        fallback,
        source: 'fallback',
        reason: 'AI returned an unrecognized class type. Showing a rule-based suggestion instead.',
      };
    }
    return {
      suggestion: matched,
      fallback,
      source: 'model',
      reason: null,
    };
  } catch {
    clearTimeout(timer);
    return {
      suggestion: null,
      fallback,
      source: 'fallback',
      reason: 'AI suggestion timed out or was rate-limited. Showing a rule-based suggestion instead.',
    };
  }
}
