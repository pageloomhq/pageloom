// Live co-editing (adr/0196): who may change the shared draft.
import { allows } from '../../auth/access';
import { memberRole } from '../../common/guards/workspace-access';

export const liveService = {
  /**
   * Only members whose role writes content change the draft; viewers follow it live and their
   * changes stay suggestions. A member removed while the socket is open writes nothing either.
   */
  async readOnly(workspaceId: string, userId: string | undefined): Promise<boolean> {
    if (!userId) return true;
    const role = await memberRole(workspaceId, userId);
    return role === null || !allows(role, { content: ['write'] });
  },
};
