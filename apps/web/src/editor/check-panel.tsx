// The Check panel (docs/specs/design-check.md): what the design check found, worst first, each with its
// fix; picking one selects its block and shows its page. Owners and admins tune the rules for the
// workspace here.
import type { DesignIssue, DesignMedium, DesignRule, DesignSettings } from '@pageloom/engine';
import { Badge, Checkbox, Label, NativeSelect, Switch } from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertOctagon, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useId } from 'react';
import { t } from '../i18n';
import { designCheck } from '../lib/api';
import { workspacesQuery } from '../lib/queries';
import { designSettingsKey, ordered, useDesign, useDesignSettings } from './design-check';
import { useEditor } from './store';

export const RULE_NAMES: Record<DesignRule, string> = {
  contrast: t('ed.checkPanel.textContrast', 'Text contrast'),
  text_size: t('ed.checkPanel.textSize', 'Text size'),
  image_dpi: t('ed.checkPanel.pictureResolution', 'Picture resolution'),
  off_page: t('ed.checkPanel.textOffThePage', 'Text off the page'),
  edge: t('ed.checkPanel.textNearThePage', 'Text near the page edge'),
  overlap: t('ed.checkPanel.overlappingTextBoxes', 'Overlapping text boxes'),
  fonts: t('ed.checkPanel.tooManyFonts', 'Too many fonts'),
  alt_text: t('ed.checkPanel.alternativeText', 'Alternative text'),
  placeholder: t('ed.checkPanel.emptyFieldsAndText', 'Empty fields and text boxes'),
  shrunk: t('ed.checkPanel.textShrunkToFit', 'Text shrunk to fit'),
};

const MEDIUMS: { value: DesignMedium | ''; label: string }[] = [
  { value: '', label: t('ed.checkPanel.automatic', 'Automatic') },
  {
    value: 'document',
    label: t('ed.checkPanel.documentPrintOrScreen', 'Document (print or screen)'),
  },
  { value: 'print', label: t('ed.checkPanel.professionalPrint', 'Professional print') },
  { value: 'screen', label: t('ed.checkPanel.screenOnly', 'Screen only') },
];

/** The count on the tab: errors and warnings. */
export function CheckCount() {
  const issues = useDesign((state) => state.issues);
  if (!issues || issues.length === 0) return null;
  const errors = issues.some((issue) => issue.severity === 'error');
  return (
    <Badge variant={errors ? 'danger' : 'warning'} className="ms-1 px-1.5 py-0 text-xs">
      {issues.length}
      <span className="sr-only"> {t('ed.checkPanel.problems', 'problems')}</span>
    </Badge>
  );
}

function IssueRow({ issue }: { issue: DesignIssue }) {
  const selection = useEditor((state) => state.selection);
  const Icon = issue.severity === 'error' ? AlertOctagon : AlertTriangle;
  const pick = () => {
    if (!issue.blockId) return;
    const { select, setRightTab } = useEditor.getState();
    select(issue.blockId);
    // Selecting opens the block's properties; the list stays in view.
    setRightTab('check');
  };
  const label =
    issue.severity === 'error'
      ? t('ed.checkPanel.error', 'Error')
      : issue.strong
        ? t('ed.checkPanel.strongWarning', 'Strong warning')
        : t('ed.checkPanel.warning', 'Warning');
  const body = (
    <>
      <Icon
        className={`mt-0.5 size-4 shrink-0 ${issue.severity === 'error' ? 'text-danger' : 'text-warning'}`}
        aria-hidden
      />
      <span className="sr-only">{label}: </span>
      <span className="grid gap-0.5">
        <span className="font-medium">{RULE_NAMES[issue.rule]}</span>
        <span>{issue.message}</span>
        <span className="text-fg-muted">{issue.fix}</span>
        {issue.page !== undefined && (
          <span className="text-xs text-fg-muted">Page {issue.page + 1}</span>
        )}
      </span>
    </>
  );
  const className = `flex w-full gap-2 rounded px-2 py-1.5 text-left text-sm ${
    issue.blockId && issue.blockId === selection ? 'bg-primary/10' : ''
  }`;
  return (
    <li data-design-issue={issue.rule} data-severity={issue.severity}>
      {issue.blockId ? (
        <button type="button" className={`${className} hover:bg-fg/5`} onClick={pick}>
          {body}
        </button>
      ) : (
        <div className={className}>{body}</div>
      )}
    </li>
  );
}

function Settings({ workspaceId }: { workspaceId: string }) {
  const client = useQueryClient();
  const settings = useDesignSettings(workspaceId).data ?? {};
  const role = useQuery(workspacesQuery).data?.find((w) => w.id === workspaceId)?.role;
  const admin = role === 'owner' || role === 'admin';
  const mediumId = useId();
  const save = useMutation({
    mutationFn: (next: DesignSettings) => designCheck.setSettings(workspaceId, next),
    onSuccess: (saved) => client.setQueryData(designSettingsKey(workspaceId), saved),
  });
  const off = new Set(settings.off ?? []);
  const toggle = (rule: DesignRule, on: boolean) => {
    const next = new Set(off);
    if (on) next.delete(rule);
    else next.add(rule);
    const { off: _, ...rest } = settings;
    save.mutate(next.size > 0 ? { ...rest, off: [...next] } : rest);
  };
  return (
    <details className="border-t px-3 py-2 text-sm" data-testid="design-settings">
      <summary className="cursor-pointer font-medium">
        {t('ed.checkPanel.rulesForThisWorkspace', 'Rules for this workspace')}
      </summary>
      {!admin && (
        <p className="mt-1 text-fg-muted">
          {t('ed.checkPanel.ownersAndAdminsCan', 'Owners and admins can change these.')}
        </p>
      )}
      <div className="mt-2 grid gap-1">
        <Label htmlFor={mediumId}>{t('ed.checkPanel.documentsAreFor', 'Documents are for')}</Label>
        <NativeSelect
          id={mediumId}
          value={settings.medium ?? ''}
          disabled={!admin || save.isPending}
          onChange={(event) => {
            const { medium: _, ...rest } = settings;
            const value = event.target.value as DesignMedium | '';
            save.mutate(value ? { ...rest, medium: value } : rest);
          }}
        >
          {MEDIUMS.map((medium) => (
            <option key={medium.value} value={medium.value}>
              {medium.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <ul className="mt-2 grid gap-1">
        {(Object.keys(RULE_NAMES) as DesignRule[]).map((rule) => (
          <li key={rule} className="flex items-center gap-2">
            <Checkbox
              id={`${mediumId}-${rule}`}
              checked={!off.has(rule)}
              disabled={!admin || save.isPending}
              onCheckedChange={(on) => toggle(rule, on === true)}
            />
            <Label htmlFor={`${mediumId}-${rule}`} className="font-normal">
              {RULE_NAMES[rule]}
            </Label>
          </li>
        ))}
      </ul>
      {save.isError && (
        <p role="alert" className="mt-1 text-danger">
          The settings could not be saved: {(save.error as Error).message}
        </p>
      )}
    </details>
  );
}

export function CheckPanel({ workspaceId }: { workspaceId: string }) {
  const issues = useDesign((state) => state.issues);
  const failed = useDesign((state) => state.failed);
  const markers = useDesign((state) => state.markers);
  const setMarkers = useDesign((state) => state.setMarkers);
  const markersId = useId();
  const list = issues ? ordered(issues) : [];
  const errors = list.filter((issue) => issue.severity === 'error').length;
  return (
    <section aria-label={t('ed.checkPanel.designCheck', 'Design check')} className="grid">
      <div className="flex items-center gap-2 px-3 py-2">
        <Switch id={markersId} checked={markers} onCheckedChange={setMarkers} />
        <Label htmlFor={markersId} className="font-normal">
          {t('ed.checkPanel.showMarkersOnThe', 'Show markers on the pages')}
        </Label>
      </div>
      <p
        className="px-3 pb-2 text-sm text-fg-muted"
        aria-live="polite"
        data-testid="design-summary"
      >
        {failed
          ? t('ed.checkPanel.theCheckCouldNot', 'The check could not run: {failed}', { failed })
          : !issues
            ? t('ed.checkPanel.checking', 'Checking…')
            : list.length === 0
              ? t('ed.checkPanel.noProblemsFound', 'No problems found.')
              : `${errors > 0 ? `${errors} ${errors === 1 ? 'error stops' : 'errors stop'} publishing. ` : ''}${list.length - errors} ${list.length - errors === 1 ? 'warning' : 'warnings'}.`}
      </p>
      {issues && list.length === 0 && !failed && (
        <CheckCircle2 className="mx-auto mb-2 size-6 text-success" aria-hidden />
      )}
      <ul className="grid gap-0.5 px-1 pb-2">
        {list.map((issue) => (
          <IssueRow
            key={`${issue.rule}-${issue.blockId ?? ''}-${issue.page ?? ''}`}
            issue={issue}
          />
        ))}
      </ul>
      <Settings workspaceId={workspaceId} />
    </section>
  );
}

/** Subtle markers on a page where the check found something: red for errors, amber for warnings. */
export function DesignMarkers({ page, scale }: { page: number; scale: number }) {
  const issues = useDesign((state) => state.issues);
  const markers = useDesign((state) => state.markers);
  if (!markers || !issues) return null;
  const px = (points: number) => points * scale;
  return (
    <>
      {issues
        .filter((issue) => issue.page === page && issue.rect)
        .map((issue) => {
          const rect = issue.rect as NonNullable<DesignIssue['rect']>;
          const error = issue.severity === 'error';
          return (
            <div
              key={`m-${issue.rule}-${issue.blockId ?? ''}`}
              className={`absolute rounded-sm border border-dotted ${
                error ? 'border-danger/70 bg-danger/5' : 'border-warning/70 bg-warning/5'
              }`}
              data-design-marker={issue.rule}
              title={issue.message}
              style={{
                left: px(rect.x) - 2,
                top: px(rect.y) - 2,
                width: px(rect.width) + 4,
                height: px(rect.height) + 4,
              }}
            />
          );
        })}
    </>
  );
}
