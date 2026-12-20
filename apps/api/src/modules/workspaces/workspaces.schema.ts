import { t } from 'temenos';

const Role = t.String({ description: 'owner, admin, editor or viewer' });

/** A workspace the user belongs to, with their role in it. */
export const Workspace = t.Object({
  id: t.String(),
  name: t.String(),
  slug: t.String(),
  role: Role,
});

export const WorkspaceSettings = t.Object({
  requireTwoFactor: t.Boolean(),
  pdfExpiryDays: t.Integer(),
  /** A `credits.low` webhook is sent when the balance falls below this; 0 turns it off. */
  creditsLowAt: t.Integer(),
  /** Days generated PDFs are kept in the archive (adr/0187); null keeps none. */
  archiveDays: t.Union([t.Integer(), t.Null()]),
});

export const WorkspaceSettingsPatch = t.Partial(
  t.Object({
    requireTwoFactor: t.Boolean(),
    pdfExpiryDays: t.Integer({ minimum: 1, maximum: 365 }),
    creditsLowAt: t.Integer({ minimum: 0, maximum: 100_000_000 }),
    archiveDays: t.Union([t.Integer({ minimum: 1, maximum: 3650 }), t.Null()]),
  }),
);

export const WorkspaceDetail = t.Composite([Workspace, t.Object({ settings: WorkspaceSettings })]);

export const WorkspaceMember = t.Object({
  id: t.String(),
  userId: t.String(),
  name: t.String(),
  email: t.String(),
  role: Role,
});

export const WorkspaceParams = t.Object({ workspaceId: t.String() });
