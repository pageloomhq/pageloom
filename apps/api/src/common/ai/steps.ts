// The template assistant's steps (adr/0171): what the model answers each time, one tool call at a
// time, and how tool results are handed back to it. Shared by the assistant module and the mock model.
import { Ai, AiError, type AiMessage, provider } from 'temenos';

export const TOOLS = [
  'outline',
  'get_block',
  'search_starters',
  'apply_commands',
  'validate',
  'ask_user',
  'finish',
] as const;
export type Tool = (typeof TOOLS)[number];

/** Starts every message that carries a tool's result back to the model. */
export const TOOL_RESULT = 'Tool result';

export interface Step {
  /** A short line for the person: what the assistant is doing, or its answer. */
  say: string;
  tool: Tool;
  /** The tool's input as a JSON object written as a string (`{}` for none). */
  input: string;
}

const MOST_SAY = 600;
const MOST_INPUT = 20_000;

/** The step as JSON Schema, for the provider's structured output. */
const STEP_SCHEMA = {
  type: 'object',
  properties: {
    say: { type: 'string', maxLength: MOST_SAY },
    tool: { type: 'string', enum: [...TOOLS] },
    input: { type: 'string', maxLength: MOST_INPUT },
  },
  required: ['say', 'tool', 'input'],
  additionalProperties: false,
};

/** A model's answer checked like client input: a step, or null. */
export function readStep(text: string): Step | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const { say, tool, input } = value as Record<string, unknown>;
  if (typeof say !== 'string' || say.length > MOST_SAY) return null;
  if (typeof tool !== 'string' || !(TOOLS as readonly string[]).includes(tool)) return null;
  if (typeof input !== 'string' || input.length > MOST_INPUT) return null;
  return { say, tool: tool as Tool, input };
}

/**
 * Asks the model for the next step. Through `provider(Ai)` rather than temenos's `ai` helper:
 * `tmn doctor` (temenos 1.9) counts only @temenosjs/anthropic or openai as an AI plugin, not the mock
 * that provides the contract until launch, as with payments (adr/0167). Use the helper (with
 * `schema`, which also checks the answer and counts tokens on /metrics) once a real model is installed.
 */
export async function askStep(request: { system: string; messages: AiMessage[] }) {
  const model = provider(Ai);
  const response = await model
    .generate({
      model: model.defaultModel,
      system: request.system,
      messages: request.messages,
      maxTokens: 2048,
      effort: 'low',
      schema: { name: 'step', schema: STEP_SCHEMA },
      signal: AbortSignal.timeout(60_000),
    })
    .catch((cause: unknown) => {
      const timedOut = cause instanceof Error && cause.name === 'TimeoutError';
      throw new AiError(timedOut ? 'timeout' : 'failed', 'The assistant model failed.', { cause });
    });
  if (response.stop === 'refusal') throw new AiError('refused', 'The model declined.');
  if (response.stop === 'length') throw new AiError('truncated', 'The step ran out of tokens.');
  const step = readStep(response.text);
  if (!step) throw new AiError('invalid_output', 'The model did not answer a step.');
  return { step, model: response.model, usage: response.usage };
}
