// The assistant tab (build item 5.4, adr/0171): chat about the open template. The assistant answers
// with editor commands, applied here to the draft as one undo step, and sometimes with choices to tap.
import { runCommands } from '@pageloom/core';
import { Button } from '@pageloom/ui';
import { useMutation } from '@tanstack/react-query';
import { Send, Sparkles } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { create } from 'zustand';
import { t } from '../i18n';
import { ApiError, type AssistantMessage, templates } from '../lib/api';
import { useEditor } from './store';

/** Messages sent back with each turn: the API takes 20. */
const KEPT = 20;
const MOST_TEXT = 4000;

interface Line extends AssistantMessage {
  choices?: string[];
  /** A line from the studio itself, such as a failure: never sent to the model. */
  note?: boolean;
}

// Kept outside the tab, so switching tabs keeps the conversation (cleared with the page).
const useChat = create<{ lines: Line[]; add(line: Line): void; clear(): void }>()((set) => ({
  lines: [],
  add: (line) => set((state) => ({ lines: [...state.lines, line] })),
  clear: () => set({ lines: [] }),
}));

export function AssistantPanel({
  workspaceId,
  templateId,
}: {
  workspaceId: string;
  templateId: string;
}) {
  const lines = useChat((state) => state.lines);
  const add = useChat((state) => state.add);
  const clear = useChat((state) => state.clear);
  const [text, setText] = useState('');

  const turn = useMutation({
    mutationFn: (messages: AssistantMessage[]) => {
      const { template, selection } = useEditor.getState();
      return templates.assistant(workspaceId, templateId, {
        draft: template,
        messages,
        ...(selection && { selection: [selection] }),
      });
    },
    onSuccess: (reply) => {
      add({
        role: 'assistant',
        content: reply.reply || t('ed.assistantPanel.done', 'Done.'),
        choices: reply.choices,
      });
      if (reply.commands.length === 0) return;
      const applied = useEditor.getState().run((template) => runCommands(template, reply.commands));
      if (!applied) {
        add({
          role: 'assistant',
          note: true,
          content: t(
            'ed.assistantPanel.theChangeCouldNot',
            'The change could not be applied: {meanwhile}',
            {
              meanwhile:
                useEditor.getState().problem ??
                t(
                  'ed.assistantPanel.theTemplateChangedMeanwhile',
                  'the template changed meanwhile',
                ),
            },
          ),
        });
      }
    },
    onError: (error) => {
      add({
        role: 'assistant',
        note: true,
        content:
          error instanceof ApiError && error.code === 'ASSISTANT_LIMIT'
            ? t(
                'ed.assistantPanel.thisWorkspaceHasUsed',
                'This workspace has used today’s assistant turns. Try again tomorrow.',
              )
            : t(
                'ed.assistantPanel.theAssistantCouldNot',
                'The assistant could not answer: {message}',
                { message: (error as Error).message },
              ),
      });
    },
  });

  function send(content: string) {
    const message = content.trim().slice(0, MOST_TEXT);
    if (!message || turn.isPending) return;
    add({ role: 'user', content: message });
    setText('');
    const history = [...useChat.getState().lines]
      .filter((line) => !line.note)
      .map(({ role, content }) => ({ role, content: content.slice(0, MOST_TEXT) }))
      .slice(-KEPT);
    turn.mutate(history);
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    send(text);
  };
  const last = lines.at(-1);

  return (
    <section aria-label={t('ed.assistantPanel.assistant', 'Assistant')} className="grid gap-2 p-3">
      <p className="flex items-center gap-1.5 text-sm text-fg-muted">
        <Sparkles className="size-4" aria-hidden />
        {t(
          'ed.assistantPanel.askForAChange',
          'Ask for a change to this template. Each answer is one undo step.',
        )}
      </p>
      <ol className="grid gap-2" aria-live="polite" data-testid="assistant-log">
        {lines.map((line, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: the log only grows.
            key={index}
            className={
              line.role === 'user'
                ? 'ms-6 rounded-md bg-surface-muted px-2 py-1.5 text-sm'
                : `me-6 rounded-md border px-2 py-1.5 text-sm ${line.note ? 'text-danger' : ''}`
            }
          >
            <span className="sr-only">
              {line.role === 'user'
                ? t('ed.assistantPanel.you', 'You: ')
                : t('ed.assistantPanel.assistant2', 'Assistant: ')}
            </span>
            {line.content}
          </li>
        ))}
        {turn.isPending && (
          <li className="me-6 px-2 text-sm text-fg-muted">
            {t('ed.assistantPanel.thinking', 'Thinking…')}
          </li>
        )}
      </ol>
      {last?.choices && last.choices.length > 0 && !turn.isPending && (
        <fieldset
          className="flex flex-wrap gap-1.5"
          aria-label={t('ed.assistantPanel.suggestedAnswers', 'Suggested answers')}
        >
          {last.choices.map((choice) => (
            <Button key={choice} variant="outline" size="sm" onClick={() => send(choice)}>
              {choice}
            </Button>
          ))}
        </fieldset>
      )}
      <form onSubmit={submit} className="grid gap-1.5">
        <textarea
          aria-label={t('ed.assistantPanel.messageToTheAssistant', 'Message to the assistant')}
          className="h-20 w-full resize-y rounded-md border bg-surface p-2 text-sm"
          maxLength={MOST_TEXT}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              send(text);
            }
          }}
        />
        <div className="flex justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={lines.length === 0 || turn.isPending}
            onClick={clear}
          >
            {t('ed.assistantPanel.newConversation', 'New conversation')}
          </Button>
          <Button type="submit" size="sm" disabled={!text.trim() || turn.isPending}>
            <Send aria-hidden /> {t('ed.assistantPanel.send', 'Send')}
          </Button>
        </div>
      </form>
    </section>
  );
}

export default AssistantPanel;
