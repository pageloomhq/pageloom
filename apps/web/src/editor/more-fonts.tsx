// The More fonts dialog (docs/design/fonts.md, "More fonts dialog"; build item 4.8): search the
// Google Fonts library by name, category and script, names drawn in their own fonts (only the
// letters of the name, loaded for the rows in view), whole families or single styles added to My
// fonts, uploads, and brand fonts (adr/0160). Loaded when first opened.
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  NativeSelect,
} from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Star, Upload } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { ApiError, type FontFamilyInfo, fonts } from '../lib/api';
import { workspacesQuery } from '../lib/queries';
import {
  faceName,
  libraryFaces,
  type MenuFamily,
  previewFamily,
  styleKey,
  styleSummary,
  useFontFamilies,
} from './font-catalog';

const CATEGORIES = ['serif', 'sans-serif', 'display', 'handwriting', 'monospace'];
const SCRIPTS = [
  'latin',
  'latin-ext',
  'cyrillic',
  'greek',
  'arabic',
  'hebrew',
  'devanagari',
  'bengali',
  'tamil',
  'telugu',
  'thai',
  'vietnamese',
];
const FONT_FILES = '.ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2';

interface Row {
  family: string;
  source: 'upload' | 'google';
  /** The faces the library or the files offer. */
  faces: { weight: number; style: 'normal' | 'italic' }[];
  previewUrl?: string;
}

/** A family name drawn in its own font once its row scrolls into view. */
function PreviewName({ row }: { row: Row }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [css, setCss] = useState<string>();
  useEffect(() => {
    const element = ref.current;
    if (!element || !row.previewUrl || typeof IntersectionObserver === 'undefined') return;
    const family: MenuFamily = {
      family: row.family,
      builtin: false,
      faces: row.faces,
      previewUrl: row.previewUrl,
    };
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      setCss(previewFamily(family));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [row]);
  return (
    <span ref={ref} style={css ? { fontFamily: `"${css}", system-ui` } : undefined}>
      {row.family}
    </span>
  );
}

/** Up and Down move between the rows' boxes, Home and End to the first and last. */
function moveInList(event: KeyboardEvent<HTMLElement>) {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
  if (!keys.includes(event.key)) return;
  const boxes = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-font-row]')];
  if (boxes.length === 0) return;
  const at = boxes.indexOf(document.activeElement as HTMLElement);
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? boxes.length - 1
        : Math.max(0, Math.min(boxes.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)));
  event.preventDefault();
  boxes[next]?.focus();
  boxes[next]?.scrollIntoView({ block: 'nearest' });
}

export function MoreFonts({
  open,
  onOpenChange,
  workspaceId,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  workspaceId: string;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [script, setScript] = useState('');
  const [sort, setSort] = useState<'popularity' | 'alpha'>('popularity');
  const [debounced, setDebounced] = useState('');
  const [expanded, setExpanded] = useState<string>();
  const [uploadProblems, setUploadProblems] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);
  const client = useQueryClient();
  const { workspace, brandNames } = useFontFamilies(workspaceId);
  const role = useQuery(workspacesQuery).data?.find((w) => w.id === workspaceId)?.role;
  const admin = role === 'owner' || role === 'admin';
  const mine = new Map(workspace.map((family) => [family.family, family]));
  const library = useQuery({
    queryKey: ['font-library', workspaceId, debounced, category, script, sort],
    queryFn: () =>
      fonts.library(workspaceId, {
        ...(debounced && { q: debounced }),
        ...(category && { category }),
        ...(script && { script }),
        sort,
        limit: 50,
      }),
    enabled: open,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['fonts', workspaceId] });
  const add = useMutation({
    mutationFn: ({ family, styles }: { family: string; styles?: string[] }) =>
      fonts.add(workspaceId, family, styles),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: async (faces: FontFamilyInfo['faces']) => {
      for (const face of faces) await fonts.remove(workspaceId, face.id);
    },
    onSettled: refresh,
  });
  const brand = useMutation({
    mutationFn: (families: string[]) => fonts.setBrand(workspaceId, families),
    onSettled: refresh,
  });
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const problems: string[] = [];
      for (const file of files) {
        try {
          await fonts.upload(workspaceId, file);
        } catch (error) {
          problems.push(`${file.name}: ${(error as Error).message}`);
        }
      }
      setUploadProblems(problems);
    },
    onSettled: refresh,
  });
  const problem = (error: unknown) =>
    error instanceof ApiError && (error.code === 'FONT_LIBRARY_UNAVAILABLE' || error.status === 503)
      ? t(
          'ed.moreFonts.theGoogleFontsLibrary',
          'The Google Fonts library is not set up for this server. Uploaded fonts still work.',
        )
      : error instanceof ApiError && error.code === 'FONT_IN_USE'
        ? t(
            'ed.moreFonts.aPublishedTemplateUses',
            'A published template uses this font, so it stays in My fonts.',
          )
        : (error as Error)?.message;
  const failure = library.error ?? add.error ?? remove.error ?? brand.error;
  const busy = add.isPending || remove.isPending || upload.isPending;
  const lower = debounced.toLowerCase();
  const ownMatches = workspace.filter(
    (family) => !lower || family.family.toLowerCase().includes(lower),
  );
  const contentUrl = (family: FontFamilyInfo) => {
    const face =
      family.faces.find((f) => f.weight === 400 && f.style === 'normal') ?? family.faces[0];
    return face && fonts.contentUrl(workspaceId, face.id);
  };
  const rows: Row[] = [
    ...ownMatches
      .filter((family) => !library.data?.families.some((f) => f.family === family.family))
      .map((family) => {
        const previewUrl = contentUrl(family);
        return {
          family: family.family,
          faces: family.faces,
          source: family.source,
          ...(previewUrl && { previewUrl }),
        };
      }),
    ...(library.data?.families ?? []).map((family) => {
      const own = mine.get(family.family);
      const previewUrl = own
        ? contentUrl(own)
        : family.preview
          ? fonts.previewUrl(workspaceId, family.family)
          : undefined;
      return {
        family: family.family,
        faces: libraryFaces(family.styles) as Row['faces'],
        source: 'google' as const,
        ...(previewUrl && { previewUrl }),
      };
    }),
  ];
  const toggleBrand = (family: string) =>
    brand.mutate(
      brandNames.includes(family)
        ? brandNames.filter((name) => name !== family)
        : [...brandNames, family],
    );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>{t('ed.moreFonts.fonts', 'Fonts')}</DialogTitle>
          <DialogDescription>
            {t(
              'ed.moreFonts.tickAFontTo',
              'Tick a font to add it to My fonts, or open its styles to add only some. Fonts are copied into the workspace, so documents never depend on Google.',
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-[1fr_14rem] gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <Input
              aria-label={t('ed.moreFonts.searchFonts', 'Search fonts')}
              placeholder={t('ed.moreFonts.searchFonts', 'Search fonts')}
              value={q}
              onChange={(event) => setQ(event.target.value)}
            />
            <div className="grid grid-cols-3 gap-2">
              <NativeSelect
                aria-label={t('ed.moreFonts.category', 'Category')}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="">{t('ed.moreFonts.allCategories', 'All categories')}</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label={t('ed.moreFonts.script', 'Script')}
                value={script}
                onChange={(event) => setScript(event.target.value)}
              >
                <option value="">{t('ed.moreFonts.allScripts', 'All scripts')}</option>
                {SCRIPTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                aria-label={t('ed.moreFonts.sort', 'Sort')}
                value={sort}
                onChange={(event) => setSort(event.target.value as 'popularity' | 'alpha')}
              >
                <option value="popularity">{t('ed.moreFonts.popular', 'Popular')}</option>
                <option value="alpha">{t('ed.moreFonts.aToZ', 'A to Z')}</option>
              </NativeSelect>
            </div>
            {failure ? (
              <p role="status" className="text-sm text-fg-muted">
                {problem(failure)}
              </p>
            ) : null}
            {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: arrow keys move between the rows' boxes */}
            <ul
              className="h-80 overflow-auto rounded-md border"
              aria-label={t('ed.moreFonts.fontsFound', 'Fonts found')}
              onKeyDown={moveInList}
            >
              {rows.map((row) => {
                const id = `font-${row.family.replace(/\W+/g, '-')}`;
                const own = mine.get(row.family);
                const open = expanded === row.family;
                return (
                  <li key={row.family} className="border-b px-3 py-2 last:border-0">
                    <div className="flex items-center gap-3">
                      <Checkbox
                        id={id}
                        data-font-row=""
                        checked={own !== undefined}
                        disabled={busy}
                        onCheckedChange={(checked) =>
                          checked
                            ? add.mutate({ family: row.family })
                            : own && remove.mutate(own.faces)
                        }
                      />
                      <label htmlFor={id} className="flex-1 truncate text-lg">
                        <PreviewName row={row} />
                      </label>
                      <span className="text-sm text-fg-muted">{styleSummary(row.faces)}</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={open}
                        aria-controls={`${id}-styles`}
                        aria-label={t('ed.moreFonts.stylesOf2', 'Styles of {family}', {
                          family: row.family,
                        })}
                        onClick={() => setExpanded(open ? undefined : row.family)}
                      >
                        {open ? (
                          <ChevronDown aria-hidden />
                        ) : (
                          <ChevronRight className="rtl:-scale-x-100" aria-hidden />
                        )}
                      </Button>
                    </div>
                    {open && (
                      <fieldset
                        id={`${id}-styles`}
                        className="m-0 mt-2 grid grid-cols-2 gap-1 border-0 p-0 ps-8"
                      >
                        <legend className="sr-only">
                          {t('ed.moreFonts.stylesOf', 'Styles of {family}', { family: row.family })}
                        </legend>
                        {row.faces.map((face) => {
                          const key = styleKey(face);
                          const have = own?.faces.find((f) => styleKey(f) === key);
                          const faceId = `${id}-${key}`;
                          return (
                            <div key={key} className="flex items-center gap-2 text-sm">
                              <Checkbox
                                id={faceId}
                                checked={have !== undefined}
                                disabled={busy || (row.source !== 'google' && !have)}
                                onCheckedChange={(checked) =>
                                  checked
                                    ? add.mutate({ family: row.family, styles: [key] })
                                    : have && remove.mutate([have])
                                }
                              />
                              <label htmlFor={faceId}>{faceName(face)}</label>
                            </div>
                          );
                        })}
                      </fieldset>
                    )}
                  </li>
                );
              })}
              {rows.length === 0 && !library.isLoading && (
                <li className="px-3 py-6 text-center text-sm text-fg-muted">
                  {t('ed.moreFonts.noFontsFound', 'No fonts found.')}
                </li>
              )}
            </ul>
          </div>
          <section
            aria-label={t('ed.moreFonts.myFonts', 'My fonts')}
            className="flex min-w-0 flex-col gap-2"
          >
            <h3 className="font-medium">{t('ed.moreFonts.myFonts', 'My fonts')}</h3>
            <ul className="flex max-h-72 flex-col gap-1 overflow-auto">
              {workspace.map((family) => {
                const isBrand = brandNames.includes(family.family);
                return (
                  <li key={family.family} className="flex items-center gap-1 text-sm">
                    <span className="flex-1 truncate">
                      {family.family}
                      {isBrand && !admin && (
                        <span className="text-fg-muted"> {t('ed.moreFonts.brand', '(brand)')}</span>
                      )}
                    </span>
                    {admin && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-pressed={isBrand}
                        aria-label={t('ed.moreFonts.brandFont', 'Brand font: {family}', {
                          family: family.family,
                        })}
                        title={t(
                          'ed.moreFonts.brandFontsAreOffered',
                          'Brand fonts are offered first in every template',
                        )}
                        disabled={brand.isPending}
                        onClick={() => toggleBrand(family.family)}
                      >
                        <Star aria-hidden className={isBrand ? 'fill-current' : undefined} />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('ed.moreFonts.remove2', 'Remove {family}', {
                        family: family.family,
                      })}
                      disabled={busy}
                      onClick={() => remove.mutate(family.faces)}
                    >
                      {t('ed.moreFonts.remove', 'Remove')}
                    </Button>
                  </li>
                );
              })}
              {workspace.length === 0 && (
                <li className="text-sm text-fg-muted">
                  {t('ed.moreFonts.onlyTheBuiltIn', 'Only the built-in fonts so far.')}
                </li>
              )}
            </ul>
            <input
              ref={fileInput}
              type="file"
              accept={FONT_FILES}
              multiple
              hidden
              aria-label={t('ed.moreFonts.fontFiles', 'Font files')}
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = '';
                if (files.length > 0) upload.mutate(files);
              }}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={upload.isPending}
              onClick={() => fileInput.current?.click()}
            >
              <Upload aria-hidden />
              {upload.isPending
                ? t('ed.moreFonts.uploading', 'Uploading…')
                : t('ed.moreFonts.uploadFont', 'Upload font')}
            </Button>
            <p className="text-xs text-fg-muted">
              {t(
                'ed.moreFonts.ttfOtfWoffOr',
                'TTF, OTF, WOFF or WOFF2. Fonts whose licence forbids embedding are refused.',
              )}
            </p>
            {uploadProblems.length > 0 && (
              <div role="status" className="text-sm text-fg-muted">
                {uploadProblems.map((text) => (
                  <p key={text}>{text}</p>
                ))}
              </div>
            )}
          </section>
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>OK</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
