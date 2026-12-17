import type { TenantResolver } from 'temenos';

const WORKSPACE_PATH = /^\/v1\/workspaces\/([^/?#]+)/;

/**
 * The tenant of a request is the workspace in its path, `/v1/workspaces/:workspaceId/...`. It is the
 * client's word: `workspaceAccess()` checks that the user is a member before anything else runs.
 */
export const workspaceFromPath: TenantResolver = (request) => {
  const match = WORKSPACE_PATH.exec(new URL(request.url).pathname);
  return match ? decodeURIComponent(match[1] as string) : null;
};
