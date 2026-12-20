// A stand-in model for the template assistant (adr/0171): models stay mocked until the product is
// complete (Akhil's rule). It provides temenos's `Ai` contract, as `@temenosjs/anthropic` does, so
// going live swaps this plugin for that one. It answers the assistant's JSON steps by a few fixed
// rules, so the studio's journeys and the tests see a whole turn without calling a model.
// Development and tests only.
import { Ai, type AiRequest, type AiResponse, definePlugin } from 'temenos';
import { TOOL_RESULT } from './steps';

type Step = { say: string; tool: string; input: string };

const answer = (step: Step, request: AiRequest): AiResponse => {
  const text = JSON.stringify(step);
  const input = request.messages.reduce(
    (n, m) => n + m.content.length,
    request.system?.length ?? 0,
  );
  return {
    text,
    model: 'mock',
    stop: 'end',
    // Roughly four characters a token, so the counts move like a real model's.
    usage: { inputTokens: Math.ceil(input / 4), outputTokens: Math.ceil(text.length / 4) },
  };
};

type Outline = { sections: { id: string; blocks: { id: string }[] }[] };

const quoted = /"([^"]{1,200})"/;

/** What the person asked, in the mock's few words. */
function wish(
  text: string,
): { kind: 'heading' | 'paragraph'; text: string } | { kind: 'remove'; id: string } | null {
  const lower = text.toLowerCase();
  const words = quoted.exec(text)?.[1];
  if (words && /\badd\b.*\bheading\b/.test(lower)) return { kind: 'heading', text: words };
  if (words && /\badd\b.*\b(paragraph|text|line)\b/.test(lower))
    return { kind: 'paragraph', text: words };
  const remove = /\b(?:remove|delete)\b.*\bblock\s+([A-Za-z0-9_-]{1,64})/.exec(text);
  if (remove?.[1]) return { kind: 'remove', id: remove[1] };
  return null;
}

/** The mock's next step, from the conversation so far. */
export function mockStep(messages: AiRequest['messages']): Step {
  const results = messages.filter((m) => m.role === 'user' && m.content.startsWith(TOOL_RESULT));
  const asked = [...messages]
    .reverse()
    .find((m) => m.role === 'user' && !m.content.startsWith(TOOL_RESULT));
  const want = wish(asked?.content ?? '');
  if (!want) {
    return {
      say: 'What would you like to change?',
      tool: 'ask_user',
      input: JSON.stringify({
        choices: ['Add a heading "Overview"', 'Add a paragraph "Thank you"'],
      }),
    };
  }
  const last = results.at(-1)?.content ?? '';
  if (results.length === 0) return { say: 'Reading the template.', tool: 'outline', input: '{}' };
  if (last.startsWith(`${TOOL_RESULT} apply_commands: ok`)) {
    const done =
      want.kind === 'remove'
        ? `Removed block ${want.id}.`
        : `Added the ${want.kind} "${want.text}".`;
    return { say: done, tool: 'finish', input: JSON.stringify({ summary: done }) };
  }
  if (last.startsWith(`${TOOL_RESULT} apply_commands:`)) {
    const why = last.slice(`${TOOL_RESULT} apply_commands:`.length).trim().slice(0, 200);
    return {
      say: `I could not make that change: ${why}`,
      tool: 'finish',
      input: JSON.stringify({ summary: 'Nothing changed.' }),
    };
  }
  if (want.kind === 'remove') {
    return {
      say: `Removing block ${want.id}.`,
      tool: 'apply_commands',
      input: JSON.stringify({ commands: [{ command: 'removeBlock', args: { id: want.id } }] }),
    };
  }
  const outline = JSON.parse(last.slice(last.indexOf('\n') + 1)) as Outline;
  const section = outline.sections[0];
  const taken = new Set(section?.blocks.map((b) => b.id));
  let n = 1;
  while (taken.has(`ai${n}`)) n += 1;
  const block =
    want.kind === 'heading'
      ? { id: `ai${n}`, t: 'heading', level: 2, runs: [{ r: 'text', text: want.text }] }
      : { id: `ai${n}`, t: 'paragraph', runs: [{ r: 'text', text: want.text }] };
  return {
    say: `Adding a ${want.kind} at the end.`,
    tool: 'apply_commands',
    input: JSON.stringify({
      commands: [
        { command: 'insertBlock', args: { block, at: { parent: { section: section?.id } } } },
      ],
    }),
  };
}

export const mockAi = definePlugin({
  name: 'mock-ai',
  provides: Ai,
  setup: ({ provide }) => {
    // Answers by rule, not by a model: never in production.
    if (process.env.NODE_ENV === 'production') {
      throw new Error('AI=mock is for development; install @temenosjs/anthropic for production.');
    }
    provide(Ai, {
      name: 'mock',
      defaultModel: 'mock',
      async generate(request: AiRequest) {
        return answer(mockStep(request.messages), request);
      },
    });
  },
});
