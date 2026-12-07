import { GoogleGenAI, Type, type Schema } from '@google/genai';
import { GEMINI_KEY_STORAGE_KEY } from '../data/demoData';
import {
  AVAILABILITY_STATUSES,
  type AvailabilityStatus,
  DAYS_OF_WEEK,
  type DayOfWeek,
  type EmployeeAIItem,
  type EmployeeAIParseResult,
  type ManagerAIParseResult,
  type ManagerAISeparationRule,
  type ManagerAIStaffingUpdate,
  SHIFT_TYPES,
  type ShiftType,
} from '../types';

const GEMINI_MODEL = 'gemini-2.5-flash';

function getEnvGeminiApiKey(): string {
  const viteKey = (
    import.meta.env.VITE_GEMINI_API_KEY as string | undefined
  )?.trim();
  if (viteKey) return viteKey;

  const procKey =
    typeof process !== 'undefined'
      ? (process.env?.API_KEY || process.env?.GEMINI_API_KEY)?.trim()
      : undefined;
  return procKey || '';
}

export function getEffectiveGeminiApiKey(): string {
  try {
    const stored = localStorage.getItem(GEMINI_KEY_STORAGE_KEY)?.trim();
    if (stored) return stored;
  } catch {
    // ignore localStorage read errors
  }
  return getEnvGeminiApiKey();
}

export function saveGeminiApiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed) {
      localStorage.setItem(GEMINI_KEY_STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(GEMINI_KEY_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function hasEnvGeminiApiKey(): boolean {
  return Boolean(getEnvGeminiApiKey());
}

/**
 * Dynamically builds the Manager AI JSON responseSchema using the live business roles.
 */
function buildManagerResponseSchema(validRoles: readonly string[]): Schema {
  const roleSchema: Schema =
    validRoles.length > 0
      ? {
          type: Type.STRING,
          enum: [...validRoles],
        }
      : {
          type: Type.STRING,
        };

  return {
    type: Type.OBJECT,
    properties: {
      staffingUpdates: {
        type: Type.ARRAY,
        description:
          'Staffing count updates for specific days, shift types, and valid business roles.',
        items: {
          type: Type.OBJECT,
          properties: {
            day: {
              type: Type.STRING,
              enum: [...DAYS_OF_WEEK],
            },
            shiftType: {
              type: Type.STRING,
              enum: [...SHIFT_TYPES],
            },
            role: roleSchema,
            requiredCount: {
              type: Type.INTEGER,
              description:
                'Non-negative integer count of required staff for this role on this shift.',
            },
          },
          required: ['day', 'shiftType', 'role', 'requiredCount'],
        },
      },
      separationRules: {
        type: Type.ARRAY,
        description:
          'Pairs of valid employees who cannot work the same shift.',
        items: {
          type: Type.OBJECT,
          properties: {
            employee1: {
              type: Type.STRING,
              description: 'Exact valid employee name from the allowed list.',
            },
            employee2: {
              type: Type.STRING,
              description: 'Exact valid employee name from the allowed list.',
            },
            constraintType: {
              type: Type.STRING,
              enum: ['Hard'],
            },
          },
          required: ['employee1', 'employee2', 'constraintType'],
        },
      },
      maxShiftsRule: {
        type: Type.OBJECT,
        nullable: true,
        description:
          'Optional update to maximum shifts per employee per week.',
        properties: {
          maxShiftsPerWeek: {
            type: Type.INTEGER,
          },
        },
        required: ['maxShiftsPerWeek'],
      },
      unrecognizedNames: {
        type: Type.ARRAY,
        description:
          'Any employee names or job roles mentioned in the user prompt that are NOT in the valid lists.',
        items: {
          type: Type.STRING,
        },
      },
      ambiguous: {
        type: Type.BOOLEAN,
        description:
          'True if the instruction is too vague, contradictory, or missing essential details (such as which day or shift type) to safely extract concrete scheduling rules.',
      },
      explanation: {
        type: Type.STRING,
        description:
          'Short, clear 1-2 sentence explanation of what was parsed or why it was ambiguous.',
      },
    },
    required: [
      'staffingUpdates',
      'separationRules',
      'unrecognizedNames',
      'ambiguous',
      'explanation',
    ],
  };
}

const employeeResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      description: 'Structured availability entries extracted from the employee note.',
      items: {
        type: Type.OBJECT,
        properties: {
          day: {
            type: Type.STRING,
            enum: [...DAYS_OF_WEEK],
          },
          shiftType: {
            type: Type.STRING,
            enum: [...SHIFT_TYPES],
          },
          status: {
            type: Type.STRING,
            enum: [...AVAILABILITY_STATUSES],
          },
          reason: {
            type: Type.STRING,
            description:
              'Short reason extracted from the message (or empty string if none given).',
          },
        },
        required: ['day', 'shiftType', 'status', 'reason'],
      },
    },
    ambiguous: {
      type: Type.BOOLEAN,
      description:
        'True if the message is unclear, lacks a specific day/shift, or cannot be mapped reliably.',
    },
    explanation: {
      type: Type.STRING,
      description:
        'Short, clear summary of the extracted availability changes or what needs clarification.',
    },
  },
  required: ['items', 'ambiguous', 'explanation'],
};

function formatGeminiError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return 'Gemini API authentication failed. Please check that your Gemini API key is valid and has access to gemini-2.5-flash.';
  }
  if (
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return 'Gemini API rate limit or quota exceeded. Please wait a moment and try again.';
  }
  if (
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('enotfound')
  ) {
    return 'Unable to reach the Gemini API. Please check your internet connection and try again.';
  }
  if (raw.trim()) {
    return `AI parsing failed: ${raw}`;
  }
  return 'AI parsing failed due to an unexpected error. Please try again or use direct input.';
}

function normalizeAgainstList(
  input: string,
  validValues: readonly string[]
): string | null {
  const cleaned = input.trim().toLowerCase();
  const match = validValues.find((v) => v.toLowerCase() === cleaned);
  return match ?? null;
}

export async function parseManagerPromptWithGemini(
  promptText: string,
  validEmployeeNames: string[],
  validRoles: readonly string[]
): Promise<ManagerAIParseResult> {
  const apiKey = getEffectiveGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'No Gemini API key configured. Click "Set API Key" above to enter your Gemini API key (or set VITE_GEMINI_API_KEY in .env).'
    );
  }

  const trimmed = promptText.trim();
  if (!trimmed) {
    throw new Error('Please enter scheduling instructions before parsing.');
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const managerResponseSchema = buildManagerResponseSchema(validRoles);

    const systemInstruction = `You are ShiftOptimizer's scheduling configuration parser for a small business manager.
Convert the manager's natural-language instructions into strict structured JSON matching the responseSchema.

VALID EMPLOYEE NAMES (ONLY these exist): ${validEmployeeNames.join(', ')}
VALID ROLES (ONLY these exist): ${validRoles.join(', ')}
VALID DAYS: ${DAYS_OF_WEEK.join(', ')}
VALID SHIFT TYPES: ${SHIFT_TYPES.join(', ')}

STRICT RULES:
1. Extract staffing updates ONLY when day, shiftType ("Morning" or "Evening"), a valid role from [${validRoles.join(', ')}], and requiredCount are specified or unambiguous (e.g., "all day Thursday" means both Thursday Morning and Thursday Evening).
2. Extract separation rules ONLY for pairs of valid employees who cannot work the same shift (always constraintType: "Hard").
3. Extract maxShiftsRule ONLY if the manager specifies a maximum shifts per employee per week limit.
4. CRITICAL: If the manager mentions ANY person name NOT in [${validEmployeeNames.join(', ')}] OR ANY job role NOT in [${validRoles.join(', ')}], you MUST add every such unrecognized name/role to unrecognizedNames! Do NOT silently substitute or invent valid names/roles for unrecognized ones.
5. Set ambiguous = true if the prompt is vague (e.g. "I need more staff sometime next week", "schedule nicely", missing day or shift type, or contradictory) or has no actionable scheduling rule.
6. Always provide a short, clear explanation.`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: trimmed,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: managerResponseSchema,
        temperature: 0.1,
      },
    });

    const text = response.text?.trim();
    if (!text) {
      throw new Error('Gemini returned an empty response. Please try again.');
    }

    let rawParsed: Partial<ManagerAIParseResult>;
    try {
      rawParsed = JSON.parse(text) as Partial<ManagerAIParseResult>;
    } catch {
      throw new Error(
        'Gemini returned malformed JSON. Please try rephrasing your prompt.'
      );
    }

    const unrecognizedSet = new Set<string>(
      Array.isArray(rawParsed.unrecognizedNames)
        ? rawParsed.unrecognizedNames
            .map((s) => String(s).trim())
            .filter(Boolean)
        : []
    );

    const staffingUpdates: ManagerAIStaffingUpdate[] = [];
    if (Array.isArray(rawParsed.staffingUpdates)) {
      for (const item of rawParsed.staffingUpdates) {
        if (!item) continue;
        const normalizedRole = normalizeAgainstList(
          String(item.role ?? ''),
          validRoles
        );
        if (!normalizedRole && item.role) {
          unrecognizedSet.add(String(item.role).trim());
          continue;
        }
        if (
          normalizedRole &&
          DAYS_OF_WEEK.includes(item.day as DayOfWeek) &&
          SHIFT_TYPES.includes(item.shiftType as ShiftType) &&
          typeof item.requiredCount === 'number' &&
          Number.isFinite(item.requiredCount) &&
          item.requiredCount >= 0
        ) {
          staffingUpdates.push({
            day: item.day as DayOfWeek,
            shiftType: item.shiftType as ShiftType,
            role: normalizedRole,
            requiredCount: Math.round(item.requiredCount),
          });
        }
      }
    }

    const separationRules: ManagerAISeparationRule[] = [];
    if (Array.isArray(rawParsed.separationRules)) {
      for (const rule of rawParsed.separationRules) {
        if (!rule) continue;
        const n1 = normalizeAgainstList(
          String(rule.employee1 ?? ''),
          validEmployeeNames
        );
        const n2 = normalizeAgainstList(
          String(rule.employee2 ?? ''),
          validEmployeeNames
        );
        if (!n1 && rule.employee1) unrecognizedSet.add(String(rule.employee1).trim());
        if (!n2 && rule.employee2) unrecognizedSet.add(String(rule.employee2).trim());
        if (n1 && n2 && n1 !== n2) {
          separationRules.push({
            employee1: n1,
            employee2: n2,
            constraintType: 'Hard',
          });
        }
      }
    }

    let maxShiftsRule: { maxShiftsPerWeek: number } | null = null;
    if (
      rawParsed.maxShiftsRule &&
      typeof rawParsed.maxShiftsRule.maxShiftsPerWeek === 'number' &&
      Number.isFinite(rawParsed.maxShiftsRule.maxShiftsPerWeek) &&
      rawParsed.maxShiftsRule.maxShiftsPerWeek >= 1
    ) {
      maxShiftsRule = {
        maxShiftsPerWeek: Math.round(rawParsed.maxShiftsRule.maxShiftsPerWeek),
      };
    }

    const explanation =
      typeof rawParsed.explanation === 'string' && rawParsed.explanation.trim()
        ? rawParsed.explanation.trim()
        : 'Parsed scheduling rules from your instructions.';

    return {
      staffingUpdates,
      separationRules,
      maxShiftsRule,
      unrecognizedNames: Array.from(unrecognizedSet),
      ambiguous: Boolean(rawParsed.ambiguous),
      explanation,
    };
  } catch (error) {
    throw new Error(formatGeminiError(error));
  }
}

export async function parseEmployeePromptWithGemini(
  promptText: string,
  employeeName: string
): Promise<EmployeeAIParseResult> {
  const apiKey = getEffectiveGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'No Gemini API key configured. Click "Set API Key" above to enter your Gemini API key (or set VITE_GEMINI_API_KEY in .env).'
    );
  }

  const trimmed = promptText.trim();
  if (!trimmed) {
    throw new Error(
      'Please describe your availability or time-off request first.'
    );
  }

  try {
    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = `You are ShiftOptimizer's employee availability parser helping employee ${employeeName}.
Convert the employee's natural-language availability note into strict structured JSON matching the responseSchema.

VALID DAYS: ${DAYS_OF_WEEK.join(', ')}
VALID SHIFT TYPES: ${SHIFT_TYPES.join(', ')}
VALID STATUSES:
- "Unavailable": cannot work / time off / exam / appointment / busy
- "Preferred": prefers / wants / would love to work that shift
- "Available": explicitly says they can work / are free / open for that shift

STRICT RULES:
1. If the employee says they cannot work "all day Thursday" or "on Friday" without specifying morning/evening, emit TWO items: one for Morning and one for Evening on that day.
2. If the employee specifies "Thursday morning" or "Wednesday evening", emit only that specific shiftType.
3. Capture a concise reason if mentioned (e.g., "Exam", "Appointment", "Preferred shift"); otherwise use "".
4. Set ambiguous = true if no concrete day/shift can be determined (e.g., "I'm busy sometime this week", "maybe later", gibberish).
5. Always provide a short, clear explanation.`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: trimmed,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: employeeResponseSchema,
        temperature: 0.1,
      },
    });

    const text = response.text?.trim();
    if (!text) {
      throw new Error('Gemini returned an empty response. Please try again.');
    }

    let rawParsed: Partial<EmployeeAIParseResult>;
    try {
      rawParsed = JSON.parse(text) as Partial<EmployeeAIParseResult>;
    } catch {
      throw new Error(
        'Gemini returned malformed JSON. Please try rephrasing your note.'
      );
    }

    const dedupMap = new Map<string, EmployeeAIItem>();
    if (Array.isArray(rawParsed.items)) {
      for (const item of rawParsed.items) {
        if (
          item &&
          DAYS_OF_WEEK.includes(item.day as DayOfWeek) &&
          SHIFT_TYPES.includes(item.shiftType as ShiftType) &&
          AVAILABILITY_STATUSES.includes(item.status as AvailabilityStatus)
        ) {
          const key = `${item.day}-${item.shiftType}`;
          dedupMap.set(key, {
            day: item.day as DayOfWeek,
            shiftType: item.shiftType as ShiftType,
            status: item.status as AvailabilityStatus,
            reason: typeof item.reason === 'string' ? item.reason.trim() : '',
          });
        }
      }
    }

    const explanation =
      typeof rawParsed.explanation === 'string' && rawParsed.explanation.trim()
        ? rawParsed.explanation.trim()
        : 'Parsed availability preferences from your note.';

    return {
      items: Array.from(dedupMap.values()),
      ambiguous: Boolean(rawParsed.ambiguous),
      explanation,
    };
  } catch (error) {
    throw new Error(formatGeminiError(error));
  }
}
