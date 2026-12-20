// The design check in the studio (docs/specs/design-check.md; adr/0161): the engine's rules, run by the
// worker on the template as it prints, shortly after each change, with the workspace's settings.
import type { TemplateDocument } from '@pageloom/core';
import type { DesignIssue, DesignSettings } from '@pageloom/engine';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { create } from 'zustand';
import { getEngine } from '../engine/shared';
import { designCheck } from '../lib/api';
import { previewData } from './data-model';
import { useEditor } from './store';

export interface DesignState {
  /** What the last check found; null before the first one. */
  issues: DesignIssue[] | null;
  /** Why the last check could not run, such as sample data the template cannot be laid out with. */
  failed: string | null;
  running: boolean;
  /** Markers on the pages. */
  markers: boolean;
  setMarkers(on: boolean): void;
}

export const useDesign = create<DesignState>((set) => ({
  issues: null,
  failed: null,
  running: false,
  markers: true,
  setMarkers: (markers) => set({ markers }),
}));

/** After this long without a change, the check runs. */
const QUIET_MS = 400;

export const designSettingsKey = (workspaceId: string) => ['design-check', workspaceId] as const;

export function useDesignSettings(workspaceId: string) {
  return useQuery({
    queryKey: designSettingsKey(workspaceId),
    queryFn: () => designCheck.settings(workspaceId),
    staleTime: 60_000,
  });
}

/** Errors first, then strong warnings, then the rest; each by page. */
export function ordered(issues: readonly DesignIssue[]): DesignIssue[] {
  const rank = (issue: DesignIssue) => (issue.severity === 'error' ? 0 : issue.strong ? 1 : 2);
  return [...issues].sort((a, b) => rank(a) - rank(b) || (a.page ?? -1) - (b.page ?? -1));
}

/** Runs the check whenever the template, the sample set or the settings change. */
export function useDesignCheck(workspaceId: string): void {
  const settings = useDesignSettings(workspaceId).data;
  useEffect(() => {
    if (!settings) return;
    let newest = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = (template: TemplateDocument | null) => {
      if (!template) return;
      const ask = ++newest;
      useDesign.setState({ running: true });
      const data = previewData(template, useEditor.getState().dataSet);
      getEngine()
        .check(template, data, settings as DesignSettings)
        .then(({ design }) => {
          if (ask === newest) useDesign.setState({ issues: design, failed: null, running: false });
        })
        .catch((error: Error) => {
          if (ask === newest) useDesign.setState({ failed: error.message, running: false });
        });
    };
    const later = (template: TemplateDocument | null) => {
      clearTimeout(timer);
      timer = setTimeout(() => run(template), QUIET_MS);
    };
    run(useEditor.getState().template);
    const stop = useEditor.subscribe((state, previous) => {
      if (state.template !== previous.template || state.dataSet !== previous.dataSet) {
        later(state.template);
      }
    });
    return () => {
      newest = -1;
      clearTimeout(timer);
      stop();
    };
  }, [settings]);
}
