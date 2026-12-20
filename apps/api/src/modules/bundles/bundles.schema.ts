import { t } from 'temenos';

export const BundleParams = t.Object({ workspaceId: t.String(), templateId: t.String() });

export const BundleQuery = t.Object({
  /** A published version to export; the draft when left out. */
  version: t.Optional(t.Integer({ minimum: 1 })),
});
