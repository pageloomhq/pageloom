// The menus under the template's name: every item is something the editor does elsewhere too, in one
// place to look for it. Its own chunk; a menu's items read the editor only while it is open.
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarTrigger,
} from '@pageloom/ui/menubar';
import { useNavigate } from '@tanstack/react-router';
import { type ReactNode, useRef } from 'react';
import { isRtl, t } from '../i18n';
import { focusText } from './a11y';
import { BLOCK_KINDS, FLOW_ONLY } from './catalog';
import { useEmbedding } from './embedding';
import { openFind, openWordCount } from './find-bar';
import {
  applyList,
  clearMarks,
  currentList,
  currentMarks,
  currentParagraph,
  indent,
  setParagraph,
  toggle,
  toggleScript,
} from './format';
import { addBlock } from './left-panel';
import { openLinkEditor, openRubyEditor } from './popups';
import { removeSelected } from './right-panel';
import { enterRunningHere } from './running';
import { useSpell } from './spell';
import { type LeftTab, type RightTab, useEditor } from './store';
import { fitWidth } from './use-zoom';

const MAC = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');
/** Shown keys: "Ctrl+Shift+X", or "⌘⇧X" on a Mac. */
const keys = (key: string, shift = false) =>
  MAC ? `⌘${shift ? '⇧' : ''}${key}` : `Ctrl+${shift ? 'Shift+' : ''}${key}`;

interface ItemProps {
  onSelect(): void;
  shortcut?: string;
  disabled?: boolean;
  /** Shown with a tick when on. */
  checked?: boolean;
  children: ReactNode;
}

function Item({ onSelect, shortcut, disabled, checked, children }: ItemProps) {
  const shared = { onSelect, ...(disabled !== undefined && { disabled }) };
  const inside = (
    <>
      {children}
      {shortcut && <MenubarShortcut>{shortcut}</MenubarShortcut>}
    </>
  );
  return checked === undefined ? (
    <MenubarItem {...shared}>{inside}</MenubarItem>
  ) : (
    <MenubarCheckboxItem checked={checked} {...shared}>
      {inside}
    </MenubarCheckboxItem>
  );
}

function EditItems() {
  const { past, future, selection, text, undo, redo } = useEditor.getState();
  return (
    <>
      <Item onSelect={undo} disabled={past.length === 0} shortcut={keys('Z')}>
        {t('ed.editor.undo', 'Undo')}
      </Item>
      <Item onSelect={redo} disabled={future.length === 0} shortcut={keys('Y')}>
        {t('ed.editor.redo', 'Redo')}
      </Item>
      <MenubarSeparator />
      <Item onSelect={() => openFind(false)} shortcut={keys('F')}>
        {t('ed.menu.find', 'Find')}
      </Item>
      <Item onSelect={() => openFind(true)} shortcut={keys('H')}>
        {t('ed.findBar.findAndReplace', 'Find and replace')}
      </Item>
      <MenubarSeparator />
      <Item onSelect={removeSelected} disabled={!selection || text !== null}>
        {t('ed.rightPanel.deleteBlock', 'Delete block')}
      </Item>
    </>
  );
}

function ViewItems() {
  const { mode, zoom, leftOpen, setMode, zoomIn, zoomOut, setZoom, setLeftOpen, setRulers } =
    useEditor.getState();
  const rulers = useEditor.getState().rulers ?? mode === 'design';
  return (
    <>
      <Item checked={mode === 'document'} onSelect={() => setMode('document')}>
        {t('ed.editor.document', 'Document')}
      </Item>
      <Item checked={mode === 'design'} onSelect={() => setMode('design')}>
        {t('ed.editor.design', 'Design')}
      </Item>
      <MenubarSeparator />
      <Item onSelect={zoomIn} shortcut={keys('+')}>
        {t('ed.editor.zoomIn', 'Zoom in')}
      </Item>
      <Item onSelect={zoomOut} shortcut={keys('-')}>
        {t('ed.editor.zoomOut', 'Zoom out')}
      </Item>
      <Item onSelect={() => setZoom(1)} disabled={zoom === 1}>
        {t('ed.menu.actualSize', 'Actual size')}
      </Item>
      <Item onSelect={() => fitWidth()}>{t('ed.menu.fitWidth', 'Fit width')}</Item>
      <MenubarSeparator />
      <Item checked={leftOpen} onSelect={() => setLeftOpen(!leftOpen)}>
        {t('ed.leftPanel.leftPanel', 'Left panel')}
      </Item>
      <Item checked={rulers} onSelect={() => setRulers(!rulers)}>
        {t('ed.menu.rulers', 'Rulers')}
      </Item>
    </>
  );
}

function InsertItems() {
  const { mode, text } = useEditor.getState();
  return (
    <>
      {BLOCK_KINDS.filter(
        (kind) => (kind.create || kind.picker) && !(mode === 'design' && FLOW_ONLY.has(kind.id)),
      ).map((kind) => (
        <Item
          key={kind.id}
          onSelect={() =>
            kind.picker ? useEditor.getState().setLeftTab(kind.picker) : addBlock(kind)
          }
        >
          {kind.label}
        </Item>
      ))}
      <MenubarSeparator />
      <Item onSelect={openLinkEditor} disabled={!text} shortcut={keys('K')}>
        {t('ed.menu.link', 'Link')}
      </Item>
      {mode === 'document' && (
        <>
          <Item onSelect={() => enterRunningHere('header')}>
            {t('ed.leftPanel.header', 'Header')}
          </Item>
          <Item onSelect={() => enterRunningHere('footer')}>
            {t('ed.leftPanel.footer', 'Footer')}
          </Item>
        </>
      )}
    </>
  );
}

function FormatItems() {
  const { template, text, selection } = useEditor.getState();
  if (!template) return null;
  const disabled = !text && !selection;
  const marks = currentMarks(template);
  const list = currentList(template);
  const paragraph = currentParagraph(template);
  const align = (paragraph.align as string | undefined) ?? 'start';
  return (
    <>
      <Item
        checked={marks.bold === true}
        onSelect={() => toggle('bold')}
        disabled={disabled}
        shortcut={keys('B')}
      >
        {t('ed.formatBar.bold', 'Bold')}
      </Item>
      <Item
        checked={marks.italic === true}
        onSelect={() => toggle('italic')}
        disabled={disabled}
        shortcut={keys('I')}
      >
        {t('ed.formatBar.italic', 'Italic')}
      </Item>
      <Item
        checked={marks.underline === true}
        onSelect={() => toggle('underline')}
        disabled={disabled}
        shortcut={keys('U')}
      >
        {t('ed.formatBar.underline', 'Underline')}
      </Item>
      <Item
        checked={marks.strike === true}
        onSelect={() => toggle('strike')}
        disabled={disabled}
        shortcut={keys('X', true)}
      >
        {t('ed.formatBar.strikethrough', 'Strikethrough')}
      </Item>
      <Item
        checked={marks.script === 'super'}
        onSelect={() => toggleScript('super')}
        disabled={disabled}
        shortcut={keys('.')}
      >
        {t('ed.formatBar.superscript', 'Superscript')}
      </Item>
      <Item
        checked={marks.script === 'sub'}
        onSelect={() => toggleScript('sub')}
        disabled={disabled}
        shortcut={keys(',')}
      >
        {t('ed.formatBar.subscript', 'Subscript')}
      </Item>
      <Item onSelect={openRubyEditor} disabled={!text}>
        {t('ed.formatBar.ruby', 'Ruby (reading above the text)')}
      </Item>
      <MenubarSeparator />
      <Item
        checked={align === 'start'}
        onSelect={() => setParagraph({ align: null })}
        disabled={disabled}
        shortcut={keys('L', true)}
      >
        {t('ed.formatBar.alignLeft', 'Align left')}
      </Item>
      <Item
        checked={align === 'center'}
        onSelect={() => setParagraph({ align: 'center' })}
        disabled={disabled}
        shortcut={keys('E', true)}
      >
        {t('ed.formatBar.centre', 'Centre')}
      </Item>
      <Item
        checked={align === 'end'}
        onSelect={() => setParagraph({ align: 'end' })}
        disabled={disabled}
        shortcut={keys('R', true)}
      >
        {t('ed.formatBar.alignRight', 'Align right')}
      </Item>
      <Item
        checked={align === 'justify'}
        onSelect={() => setParagraph({ align: 'justify' })}
        disabled={disabled}
        shortcut={keys('J', true)}
      >
        {t('ed.formatBar.justify', 'Justify')}
      </Item>
      <Item
        checked={paragraph.dropCap !== undefined}
        onSelect={() =>
          setParagraph({ dropCap: paragraph.dropCap === undefined ? { lines: 3 } : null })
        }
        disabled={disabled || list !== undefined}
      >
        {t('ed.formatBar.dropCap', 'Drop cap')}
      </Item>
      <MenubarSeparator />
      <Item
        checked={list?.kind === 'bullet'}
        onSelect={() => applyList('bullet')}
        disabled={disabled}
      >
        {t('ed.formatBar.bulletedList', 'Bulleted list')}
      </Item>
      <Item
        checked={list?.kind === 'number'}
        onSelect={() => applyList('number')}
        disabled={disabled}
      >
        {t('ed.formatBar.numberedList', 'Numbered list')}
      </Item>
      <Item
        checked={list?.kind === 'check'}
        onSelect={() => applyList('check')}
        disabled={disabled}
      >
        {t('ed.formatBar.checklist', 'Checklist')}
      </Item>
      <Item onSelect={() => indent(1)} disabled={disabled || !list}>
        {t('ed.formatBar.increaseIndent', 'Increase indent')}
      </Item>
      <Item onSelect={() => indent(-1)} disabled={disabled || !list}>
        {t('ed.formatBar.decreaseIndent', 'Decrease indent')}
      </Item>
      <MenubarSeparator />
      <Item onSelect={clearMarks} disabled={disabled} shortcut={keys('\\')}>
        {t('ed.formatBar.clearFormatting', 'Clear formatting')}
      </Item>
    </>
  );
}

function ToolItems({ embedded }: { embedded: boolean }) {
  const spelling = useSpell((state) => state.on);
  const left = (tab: LeftTab) => () => useEditor.getState().setLeftTab(tab);
  const right = (tab: RightTab) => () => useEditor.getState().setRightTab(tab);
  return (
    <>
      <Item checked={spelling} onSelect={() => useSpell.getState().toggle()}>
        {t('ed.spell.toggle', 'Spell check')}
      </Item>
      <Item onSelect={openWordCount} shortcut={keys('C', true)}>
        {t('ed.findBar.wordCount', 'Word count')}
      </Item>
      <Item onSelect={right('check')}>{t('ed.rightPanel.check', 'Check')}</Item>
      <MenubarSeparator />
      <Item onSelect={left('data')}>{t('ed.leftPanel.data', 'Data')}</Item>
      <Item onSelect={left('components')}>{t('ed.leftPanel.components', 'Components')}</Item>
      <Item onSelect={left('languages')}>{t('ed.leftPanel.languages', 'Languages')}</Item>
      {!embedded && (
        <>
          <MenubarSeparator />
          <Item onSelect={right('assistant')}>{t('ed.rightPanel.assistant', 'Assistant')}</Item>
          <Item onSelect={right('comments')}>{t('ed.rightPanel.review', 'Review')}</Item>
        </>
      )}
    </>
  );
}

function Menu({ label, children }: { label: string; children: ReactNode }) {
  const picked = useRef(false);
  return (
    <MenubarMenu>
      <MenubarTrigger>{label}</MenubarTrigger>
      <MenubarContent
        onClick={(event) => {
          picked.current = (event.target as Element).closest('[role^="menuitem"]') !== null;
        }}
        onCloseAutoFocus={(event) => {
          // After a choice the caret has the focus again, unless the choice opened something that
          // took it; Escape leaves the focus on the menu bar.
          if (!picked.current) return;
          picked.current = false;
          event.preventDefault();
          requestAnimationFrame(() => {
            const at = document.activeElement;
            if ((at === null || at === document.body) && useEditor.getState().text) focusText();
          });
        }}
      >
        {children}
      </MenubarContent>
    </MenubarMenu>
  );
}

export default function MenuBar({
  workspaceId,
  templateId,
  saved,
  onPublish,
}: {
  workspaceId: string;
  templateId: string;
  /** Publishing and filling in read the saved draft. */
  saved: boolean;
  onPublish(): void;
}) {
  const embedded = useEmbedding() !== null;
  const navigate = useNavigate();
  const params = { workspaceId, templateId };
  return (
    <Menubar
      dir={isRtl() ? 'rtl' : 'ltr'}
      aria-label={t('ed.menu.menus', 'Menus')}
      className="-ms-2"
    >
      {/* Embedded, the partner's page owns navigation and publishing (adr/0194). */}
      {!embedded && (
        <Menu label={t('ed.menu.file', 'File')}>
          <Item onSelect={onPublish} disabled={!saved}>
            {t('ed.editor.publish', 'Publish')}
          </Item>
          <Item
            onSelect={() => navigate({ to: '/w/$workspaceId/templates/$templateId/fill', params })}
            disabled={!saved}
          >
            {t('template.fillIn', 'Fill in')}
          </Item>
          <MenubarSeparator />
          <Item onSelect={() => navigate({ to: '/w/$workspaceId/templates/$templateId', params })}>
            {t('ed.editor.backToTheTemplate', 'Back to the template')}
          </Item>
        </Menu>
      )}
      <Menu label={t('ed.menu.edit', 'Edit')}>
        <EditItems />
      </Menu>
      <Menu label={t('ed.menu.view', 'View')}>
        <ViewItems />
      </Menu>
      <Menu label={t('ed.menu.insert', 'Insert')}>
        <InsertItems />
      </Menu>
      <Menu label={t('ed.menu.format', 'Format')}>
        <FormatItems />
      </Menu>
      <Menu label={t('ed.menu.tools', 'Tools')}>
        <ToolItems embedded={embedded} />
      </Menu>
    </Menubar>
  );
}
