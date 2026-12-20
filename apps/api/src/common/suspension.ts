// Workspace suspension (build item 5.11b, adr/0189): staff can stop a workspace from making PDFs;
// it can still sign in, read and export. Checked wherever a PDF is made or a job is queued or run.
import { workspaceSuspension } from '@pageloom/db';
import { eq } from 'drizzle-orm';
import { ForbiddenException } from 'temenos';
import { db } from '../database/db';

export async function suspensionOf(workspaceId: string) {
  const [row] = await db
    .select()
    .from(workspaceSuspension)
    .where(eq(workspaceSuspension.workspaceId, workspaceId));
  return row ?? null;
}

/** 403 WORKSPACE_SUSPENDED when staff suspended the workspace. */
export async function assertActive(workspaceId: string): Promise<void> {
  if (await suspensionOf(workspaceId)) {
    throw new ForbiddenException(
      'This workspace is suspended and cannot make PDFs. Contact support.',
      { code: 'WORKSPACE_SUSPENDED' },
    );
  }
}
