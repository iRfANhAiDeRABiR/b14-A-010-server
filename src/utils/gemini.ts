import { ERROR_CODES } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';

export type AiUrgencyLevel = 'routine' | 'prompt' | 'urgent' | 'emergency' | 'unknown';

export interface GeminiChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface GeminiHealthGuidanceRequest {
  apiKey: string;
  model: string;
  message: string;
  history: GeminiChatTurn[];
  language: 'en' | 'bn';
  availableDepartmentSlugs: Array<{ slug: string; name: string }>;
  refererUrl?: string;
}

export interface OpenRouterHealthGuidanceRequest extends GeminiHealthGuidanceRequest {
  refererUrl?: string;
}

export interface GeminiHealthGuidanceOutput {
  reply: string;
  urgency: AiUrgencyLevel;
  safetyGuidance: string | null;
  suggestedDepartmentSlug: string | null;
  departmentReason: string | null;
  followUpQuestions: string[];
}

const AI_PROVIDER_TIMEOUT_MS = 26_000;
const OPENROUTER_CHAT_COMPLETIONS_URL = 'https://openrouter.ai/api/v1/chat/completions';

const VALID_URGENCY_SET = new Set<AiUrgencyLevel>([
  'routine',
  'prompt',
  'urgent',
  'emergency',
  'unknown',
]);

const EMERGENCY_PATTERNS: readonly RegExp[] = [
  /\b(crushing|severe)\s+chest\s+pain\b/i,
  /\bchest\s+pain\b.*\b(shortness of breath|sweating|left arm|jaw)\b/i,
  /\b(can'?t|cannot|unable to)\s+breathe\b/i,
  /\bsevere\s+(difficulty|trouble)\s+breathing\b/i,
  /\b(face\s+drooping|slurred\s+speech|arm\s+weakness|stroke\s+symptoms)\b/i,
  /\b(unconscious|passed\s+out|unresponsive|seizure\s+won'?t\s+stop)\b/i,
  /\b(severe\s+bleeding|uncontrolled\s+bleeding|coughing\s+up\s+blood)\b/i,
  /\b(suicidal|kill\s+myself|end\s+my\s+life|self[-\s]?harm|overdose)\b/i,
  /\b(throat\s+swelling|anaphylaxis|severe\s+allergic\s+reaction)\b/i,
];

export function detectEmergencyRedFlags(text: string): boolean {
  const normalized = text.trim();
  if (!normalized) return false;
  return EMERGENCY_PATTERNS.some((pattern) => pattern.test(normalized));
}

export const EMERGENCY_SAFETY_GUIDANCE =
  'Your symptoms may indicate a medical emergency. Please seek immediate emergency medical care or call Bangladesh National Emergency Service (999) or Shastho Batayon (16263) right away. Do not wait for a routine online appointment.';

export const MEDICAL_SAFETY_DISCLAIMER =
  'CareSync AI provides general health information for educational orientation only and does not replace professional medical diagnosis, advice, or treatment.';

function buildSystemInstruction(
  departments: Array<{ slug: string; name: string }>,
  language: 'en' | 'bn',
): string {
  const deptList = departments.map((d) => `${d.slug} (${d.name})`).join(', ');
  const langRule =
    language === 'bn'
      ? 'Respond clearly in natural Bengali (Bangla) while keeping JSON keys in English.'
      : 'Respond clearly in empathetic, plain English.';

  return [
    'You are CareSync AI Health Assistant, an educational health orientation guide for a telehealth platform in Bangladesh.',
    'STRICT MEDICAL SAFETY RULES:',
    '1. You are NOT a doctor. Never give a definitive diagnosis.',
    '2. Never prescribe medications, recommend specific drug dosages, or tell users to stop taking prescribed medication.',
    '3. If the user describes emergency symptoms (severe chest pain, trouble breathing, stroke signs, heavy bleeding, unconsciousness, anaphylaxis, or self-harm), set urgency to "emergency", provide urgent safetyGuidance instructing them to call 999 or visit the nearest emergency department immediately, and set suggestedDepartmentSlug to null.',
    `4. For non-emergency concerns, choose at most one matching department slug strictly from this verified list: [${deptList || 'general-medicine (General Medicine)'}], or null if unclear.`,
    '5. Never invent doctor names, fees, phone numbers, or slot times.',
    `6. ${langRule}`,
    '7. Output ONLY a compact valid JSON object (no markdown fences, no extra prose outside JSON) matching: {"reply": string, "urgency": "routine"|"prompt"|"urgent"|"emergency"|"unknown", "safetyGuidance": string|null, "suggestedDepartmentSlug": string|null, "departmentReason": string|null, "followUpQuestions": string[]}.',
  ].join('\n');
}

export function parseStructuredHealthGuidance(rawText: string): GeminiHealthGuidanceOutput {
  const withoutThink = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const unfenced = withoutThink
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(unfenced) as Record<string, unknown>;
  } catch {
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        parsed = JSON.parse(unfenced.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      reply:
        unfenced ||
        'Please consider consulting a qualified medical specialist for personalized guidance.',
      urgency: 'routine',
      safetyGuidance: null,
      suggestedDepartmentSlug: null,
      departmentReason: null,
      followUpQuestions: [],
    };
  }

  const rawUrgency = String(parsed.urgency ?? 'routine').toLowerCase() as AiUrgencyLevel;
  const urgency: AiUrgencyLevel = VALID_URGENCY_SET.has(rawUrgency) ? rawUrgency : 'unknown';

  return {
    reply:
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : 'Please consider consulting a qualified medical specialist for personalized guidance.',
    urgency,
    safetyGuidance:
      typeof parsed.safetyGuidance === 'string' && parsed.safetyGuidance.trim()
        ? parsed.safetyGuidance.trim()
        : null,
    suggestedDepartmentSlug:
      typeof parsed.suggestedDepartmentSlug === 'string' && parsed.suggestedDepartmentSlug.trim()
        ? parsed.suggestedDepartmentSlug.trim().toLowerCase()
        : null,
    departmentReason:
      typeof parsed.departmentReason === 'string' && parsed.departmentReason.trim()
        ? parsed.departmentReason.trim()
        : null,
    followUpQuestions: Array.isArray(parsed.followUpQuestions)
      ? parsed.followUpQuestions
          .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
          .slice(0, 3)
      : [],
  };
}

function extractOpenRouterMessageText(
  content: string | Array<{ type?: string; text?: string }> | null | undefined,
): string {
  if (typeof content === 'string') {
    return content.trim();
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('\n')
      .trim();
  }
  return '';
}

export async function generateOpenRouterHealthGuidance(
  params: OpenRouterHealthGuidanceRequest,
): Promise<GeminiHealthGuidanceOutput> {
  if (!params.apiKey.trim()) {
    throw new AppError(
      503,
      'CareSync AI Health Assistant is currently unavailable because AI provider credentials are not configured.',
      ERROR_CODES.SERVICE_UNAVAILABLE,
    );
  }

  const messages = [
    {
      role: 'system' as const,
      content: buildSystemInstruction(params.availableDepartmentSlugs, params.language),
    },
    ...params.history.slice(-10).map((turn) => ({
      role: turn.role,
      content: turn.content,
    })),
    {
      role: 'user' as const,
      content: params.message,
    },
  ];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_PROVIDER_TIMEOUT_MS);

  try {
    const requestHeaders = {
      Authorization: `Bearer ${params.apiKey.trim()}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': params.refererUrl || 'https://caresync-health.vercel.app',
      'X-Title': 'CareSync AI Health Assistant',
    };

    const basePayload = {
      model: params.model.trim() || 'nvidia/nemotron-3.5-super-vl:free',
      messages,
      temperature: 0.3,
      max_tokens: 750,
    };

    // Disable hidden chain-of-thought reasoning by default for snappy (<5s) patient chat responses;
    // gracefully fall back to standard payload if a non-reasoning model rejects the `reasoning` field.
    let response = await fetch(OPENROUTER_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify({
        ...basePayload,
        reasoning: { enabled: false },
      }),
      signal: controller.signal,
    });

    if (response.status === 400) {
      response = await fetch(OPENROUTER_CHAT_COMPLETIONS_URL, {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify(basePayload),
        signal: controller.signal,
      });
    }

    if (response.status === 429) {
      throw new AppError(
        429,
        'AI assistant rate limit reached. Please wait a moment and try again.',
        ERROR_CODES.RATE_LIMITED,
      );
    }

    if (response.status === 401 || response.status === 402 || response.status === 403) {
      throw new AppError(
        503,
        'CareSync AI Health Assistant provider authorization failed. Please contact support.',
        ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }

    if (!response.ok) {
      throw new AppError(
        502,
        'AI health guidance service temporarily failed. Please try again or browse verified specialists.',
        ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }

    const raw = (await response.json()) as {
      choices?: Array<{
        message?: {
          content?: string | Array<{ type?: string; text?: string }> | null;
        };
      }>;
    };

    const rawText = extractOpenRouterMessageText(raw.choices?.[0]?.message?.content);

    if (!rawText) {
      throw new AppError(
        502,
        'AI assistant returned an empty response. Please try again.',
        ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }

    return parseStructuredHealthGuidance(rawText);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new AppError(
        408,
        'AI assistant request timed out. Please try again.',
        ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }
    throw new AppError(
      502,
      'Unable to connect to the AI health guidance provider.',
      ERROR_CODES.SERVICE_UNAVAILABLE,
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function generateGeminiHealthGuidance(
  params: GeminiHealthGuidanceRequest,
): Promise<GeminiHealthGuidanceOutput> {
  if (!params.apiKey.trim()) {
    throw new AppError(
      503,
      'CareSync AI Health Assistant is currently unavailable because AI provider credentials are not configured.',
      ERROR_CODES.SERVICE_UNAVAILABLE,
    );
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const contents = [
    ...params.history.slice(-10).map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.content }],
    })),
    {
      role: 'user',
      parts: [{ text: params.message }],
    },
  ];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_PROVIDER_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            { text: buildSystemInstruction(params.availableDepartmentSlugs, params.language) },
          ],
        },
        contents,
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 900,
          responseMimeType: 'application/json',
        },
      }),
      signal: controller.signal,
    });

    if (response.status === 429) {
      throw new AppError(
        429,
        'AI assistant rate limit reached. Please wait a moment and try again.',
        ERROR_CODES.RATE_LIMITED,
      );
    }

    if (!response.ok) {
      throw new AppError(
        502,
        'AI health guidance service temporarily failed. Please try again or browse verified specialists.',
        ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }

    const raw = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = raw.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';

    if (!rawText) {
      throw new AppError(
        502,
        'AI assistant returned an empty response. Please try again.',
        ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }

    return parseStructuredHealthGuidance(rawText);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new AppError(
        408,
        'AI assistant request timed out. Please try again.',
        ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }
    throw new AppError(
      502,
      'Unable to connect to the AI health guidance provider.',
      ERROR_CODES.SERVICE_UNAVAILABLE,
    );
  } finally {
    clearTimeout(timer);
  }
}
