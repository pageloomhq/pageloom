// Page setup for a section (docs/design/editor.md, "Pages and sections"): size, orientation and margins,
// shown in the person's unit and stored in points.
import {
  type Box,
  type PageSetup,
  setLineNumbers,
  type TemplateDocument,
  updatePageSetup,
} from '@pageloom/core';
import { Label, NativeSelect } from '@pageloom/ui';
import { useEffect, useId, useState } from 'react';
import { t } from '../i18n';
import { useEditor } from './store';
import { MIN_CONTENT, MIN_SIDE, PRESETS, showIn, toPoints, type Unit } from './units';

export function pageMarginsOf(template: TemplateDocument, section: number): Box {
  return template.sections[section]?.page.margins ?? { top: 0, right: 0, bottom: 0, left: 0 };
}

/** A number field in the shown unit that commits on Enter or when it loses focus. */
export function UnitField({
  label,
  points,
  unit,
  onCommit,
  min = 0,
}: {
  label: string;
  points: number;
  unit: Unit;
  onCommit(points: number): void;
  min?: number;
}) {
  const id = useId();
  const [text, setText] = useState(showIn(points, unit));
  useEffect(() => setText(showIn(points, unit)), [points, unit]);
  const commit = () => {
    const value = Number(text.replace(',', '.'));
    if (!Number.isFinite(value) || toPoints(value, unit) < min) {
      setText(showIn(points, unit));
      return;
    }
    const next = Math.round(toPoints(value, unit) * 100) / 100;
    if (Math.abs(next - points) > 0.004) onCommit(next);
  };
  return (
    <div className="grid gap-1">
      <Label htmlFor={id} className="text-xs text-fg-muted">
        {label}
      </Label>
      <div className="flex items-center gap-1">
        <input
          id={id}
          inputMode="decimal"
          className="h-8 w-full rounded-md border bg-surface px-2 text-sm tabular-nums"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit();
            if (event.key === 'Escape') setText(showIn(points, unit));
          }}
        />
        <span className="text-xs text-fg-muted">{unit}</span>
      </div>
    </div>
  );
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

export function PageSetupPanel({
  pageSize,
}: {
  pageSize: { width: number; height: number } | null;
}) {
  const template = useEditor((state) => state.template);
  const sectionId = useEditor((state) => state.section);
  const unit = useEditor((state) => state.unit);
  const setUnit = useEditor((state) => state.setUnit);
  const setSection = useEditor((state) => state.setSection);
  const run = useEditor((state) => state.run);
  const [problem, setProblem] = useState<string | null>(null);
  const sizeId = useId();
  const orientationId = useId();
  const unitId = useId();
  const sectionFieldId = useId();
  if (!template) return null;
  const index = Math.max(
    0,
    template.sections.findIndex((s) => s.id === sectionId),
  );
  const section = template.sections[index];
  if (!section) return null;
  const page = section.page;
  const custom = typeof page.size !== 'string';

  const change = (set: Partial<PageSetup>, unset: (keyof PageSetup)[] = []) => {
    setProblem(null);
    run((t) => updatePageSetup(t, { section: section.id, set, unset }));
  };

  const setMargin = (side: (typeof SIDES)[number], value: number) => {
    const margins = { ...page.margins, [side]: value };
    if (pageSize) {
      const width = pageSize.width - margins.left - margins.right;
      const height = pageSize.height - margins.top - margins.bottom;
      if (width < MIN_CONTENT || height < MIN_CONTENT) {
        setProblem(
          t(
            'ed.pageSetup.theMarginsMustLeave',
            'The margins must leave at least {showIn} {unit} for content.',
            { showIn: showIn(MIN_CONTENT, unit), unit },
          ),
        );
        return;
      }
    }
    change({ margins });
  };

  const setCustom = (side: 'width' | 'height', value: number) => {
    if (value < MIN_SIDE) {
      setProblem(
        t('ed.pageSetup.aPageSideMust', 'A page side must be at least {showIn} {unit}.', {
          showIn: showIn(MIN_SIDE, unit),
          unit,
        }),
      );
      return;
    }
    const size =
      typeof page.size === 'string' ? (pageSize ?? { width: 595.28, height: 841.89 }) : page.size;
    change({ size: { ...size, [side]: value } });
  };

  return (
    <section className="grid gap-4 p-3" aria-label={t('ed.pageSetup.pageSetup', 'Page setup')}>
      {template.sections.length > 1 && (
        <div className="grid gap-1">
          <Label htmlFor={sectionFieldId}>{t('ed.pageSetup.section', 'Section')}</Label>
          <NativeSelect
            id={sectionFieldId}
            value={section.id}
            onChange={(event) => setSection(event.target.value)}
          >
            {template.sections.map((s, i) => (
              <option key={s.id} value={s.id}>
                Section {i + 1}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <div className="grid gap-1">
        <Label htmlFor={sizeId}>{t('ed.pageSetup.pageSize', 'Page size')}</Label>
        <NativeSelect
          id={sizeId}
          value={custom ? 'custom' : (page.size as string)}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'custom') {
              change({ size: pageSize ?? { width: 595.28, height: 841.89 } });
            } else change({ size: value as PageSetup['size'] });
          }}
        >
          {PRESETS.map((preset) => (
            <option key={preset} value={preset}>
              {preset}
            </option>
          ))}
          <option value="custom">{t('ed.pageSetup.custom', 'Custom')}</option>
        </NativeSelect>
      </div>
      {custom && (
        <div className="grid grid-cols-2 gap-2">
          <UnitField
            label={t('ed.pageSetup.width', 'Width')}
            points={(page.size as { width: number }).width}
            unit={unit}
            onCommit={(value) => setCustom('width', value)}
          />
          <UnitField
            label={t('ed.pageSetup.height', 'Height')}
            points={(page.size as { height: number }).height}
            unit={unit}
            onCommit={(value) => setCustom('height', value)}
          />
        </div>
      )}
      <div className="grid gap-1">
        <Label htmlFor={orientationId}>{t('ed.pageSetup.orientation', 'Orientation')}</Label>
        <NativeSelect
          id={orientationId}
          value={page.orientation ?? 'portrait'}
          onChange={(event) =>
            event.target.value === 'portrait'
              ? change({}, ['orientation'])
              : change({ orientation: 'landscape' })
          }
        >
          <option value="portrait">{t('ed.pageSetup.portrait', 'Portrait')}</option>
          <option value="landscape">{t('ed.pageSetup.landscape', 'Landscape')}</option>
        </NativeSelect>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">{t('ed.pageSetup.margins', 'Margins')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {SIDES.map((side) => (
            <UnitField
              key={side}
              label={side[0]?.toUpperCase() + side.slice(1)}
              points={page.margins[side]}
              unit={unit}
              onCommit={(value) => setMargin(side, value)}
            />
          ))}
        </div>
      </fieldset>
      <div className="grid gap-1">
        <Label htmlFor={unitId}>{t('ed.pageSetup.units', 'Units')}</Label>
        <NativeSelect
          id={unitId}
          value={unit}
          onChange={(event) => setUnit(event.target.value as Unit)}
        >
          <option value="mm">{t('ed.pageSetup.millimetres', 'Millimetres')}</option>
          <option value="in">{t('ed.pageSetup.inches', 'Inches')}</option>
          <option value="pt">{t('ed.pageSetup.points', 'Points')}</option>
        </NativeSelect>
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`${unitId}-lines`}>{t('ed.pageSetup.lineNumbers', 'Line numbers')}</Label>
        <NativeSelect
          id={`${unitId}-lines`}
          value={section.lineNumbers ? String(section.lineNumbers.every ?? 1) : 'off'}
          onChange={(event) => {
            const value = event.target.value;
            run((t) =>
              setLineNumbers(t, {
                section: section.id,
                ...(value !== 'off' && { lineNumbers: { every: Number(value) } }),
              }),
            );
          }}
        >
          <option value="off">{t('ed.pageSetup.linesOff', 'None')}</option>
          <option value="1">{t('ed.pageSetup.linesEvery', 'Every line')}</option>
          <option value="5">{t('ed.pageSetup.linesFifth', 'Every fifth line')}</option>
        </NativeSelect>
      </div>
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
    </section>
  );
}
