// Live co-editing (adr/0196): who may change the shared draft.
import { memberRole } from '../../common/guards/workspace-access';

export const liveService = {
  /** Viewers follow the draft live; their changes stay suggestions. */
  async readOnly(workspaceId: string, userId: string | undefined): Promise<boolean> {
    if (!userId) return true;
    return (await memberRole(workspaceId, userId)) === 'viewer';
  },
};
