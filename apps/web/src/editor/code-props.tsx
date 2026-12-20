// Properties of a code block (adr/0182): the code or the data field it comes from, its language and
// line numbers.
import { type Block, updateBlock } from '@pageloom/core';
import { Checkbox, Label, NativeSelect } from '@pageloom/ui';
import { useId } from 'react';
import { t } from '../i18n';
import { useEditor } from './store';

type CodeBlock = Extract<Block, { t: 'code' }>;

const LANGUAGES = ['js', 'ts', 'json', 'python', 'sql', 'shell', 'html', 'xml', 'css'] as const;
const NAMES: Record<(typeof LANGUAGES)[number], string> = {
  js: 'JavaScript',
  ts: 'TypeScript',
  json: 'JSON',
  python: 'Python',
  sql: 'SQL',
  shell: 'Shell',
  html: 'HTML',
  xml: 'XML',
  css: 'CSS',
};

export function CodeProperties({ block }: { block: CodeBlock }) {
  const run = useEditor((state) => state.run);
  const id = useId();
  const set = (change: Record<string, unknown>) => {
    const unset = Object.keys(change).filter((key) => change[key] === undefined);
    const kept = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined));
    run((template) => updateBlock(template, { id: block.id, set: kept, unset }));
  };
  return (
    <div className="grid gap-3" data-testid="code-properties">
      {block.binding === undefined && (
        <div className="grid gap-1">
          <Label htmlFor={`${id}-code`}>{t('ed.code.code', 'Code')}</Label>
          <textarea
            id={`${id}-code`}
            key={`code-${block.id}`}
            dir="ltr"
            spellCheck={false}
            className="min-h-32 rounded-md border bg-surface p-2 font-mono text-sm"
            defaultValue={block.code ?? ''}
            onBlur={(event) => {
              if (event.target.value !== (block.code ?? '')) set({ code: event.target.value });
            }}
          />
        </div>
      )}
      <div className="grid gap-1">
        <Label htmlFor={`${id}-language`}>{t('ed.code.language', 'Language')}</Label>
        <NativeSelect
          id={`${id}-language`}
          value={block.language ?? 'none'}
          onChange={(event) => {
            const value = event.target.value;
            set({ language: value === 'none' ? undefined : value });
          }}
        >
          <option value="none">{t('ed.code.plain', 'Plain text')}</option>
          {LANGUAGES.map((language) => (
            <option key={language} value={language}>
              {NAMES[language]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${id}-numbers`}
          checked={block.lineNumbers === true}
          onCheckedChange={(on) => set({ lineNumbers: on === true ? true : undefined })}
        />
        <Label htmlFor={`${id}-numbers`} className="font-normal">
          {t('ed.code.lineNumbers', 'Line numbers')}
        </Label>
      </div>
    </div>
  );
}
