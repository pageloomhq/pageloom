// A named list of editor commands applied in order (build item 5.4, adr/0171): how the AI
// assistant and the MCP server change a template. Only the commands below can run; each is the
// studio's own pure command, so a list either applies whole or not at all.
import type { TemplateDocument } from '../model/types';
import { insertBlock, moveBlock, removeBlock, updateBlock, wrapInStack } from './blocks';
import { setTemplateData } from './data';
import { CommandError } from './error';
import { setParagraphFormat, setTextStyle, toggleList } from './format';
import { insertField } from './inline';
import { updatePageSetup } from './sections';
import {
  deleteTableColumn,
  deleteTableRow,
  insertTableColumn,
  insertTableRow,
  mergeTableCells,
  setTableCellFormat,
} from './tables';

// biome-ignore lint/suspicious/noExplicitAny: each command checks its own arguments.
type Command = (template: TemplateDocument, args: any) => TemplateDocument;

export const RUNNABLE: Readonly<Record<string, Command>> = {
  insertBlock,
  updateBlock,
  moveBlock,
  removeBlock,
  wrapInStack,
  setTextStyle,
  setParagraphFormat,
  toggleList,
  insertField,
  insertTableRow,
  insertTableColumn,
  deleteTableRow,
  deleteTableColumn,
  mergeTableCells,
  setTableCellFormat,
  updatePageSetup,
  setTemplateData,
};

export type NamedCommand = { command: string; args: unknown };

/** Commands one list may hold. */
export const MOST_COMMANDS = 50;

export class RunError extends Error {
  constructor(
    /** The command's place in the list. */
    readonly index: number,
    readonly command: string,
    readonly reason: string,
  ) {
    super(`Command ${index + 1} (${command}): ${reason}`);
  }
}

/** Applies the commands in order; throws `RunError` naming the first that fails. */
export function runCommands(
  template: TemplateDocument,
  commands: readonly NamedCommand[],
): TemplateDocument {
  if (commands.length > MOST_COMMANDS) {
    throw new RunError(MOST_COMMANDS, 'list', `at most ${MOST_COMMANDS} commands at once`);
  }
  let next = template;
  commands.forEach(({ command, args }, index) => {
    const run = Object.hasOwn(RUNNABLE, command) ? RUNNABLE[command] : undefined;
    if (!run) throw new RunError(index, command, 'unknown command');
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
      throw new RunError(index, command, 'arguments must be an object');
    }
    try {
      next = run(next, args);
    } catch (error) {
      if (error instanceof CommandError) {
        throw new RunError(index, command, `${error.code} ${JSON.stringify(error.details ?? {})}`);
      }
      throw new RunError(index, command, error instanceof Error ? error.message : 'failed');
    }
  });
  return next;
}
