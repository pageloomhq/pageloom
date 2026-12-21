// Live co-editing of a template draft (build item 5.9, adr/0196): every editor of one template
// joins its room; Yjs updates and awareness frames are relayed to the others as they come. The
// server keeps no document: newcomers ask the room (`hello`) and peers answer with what they have.
import { currentUser, realtime, routes } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { templatesService } from '../templates/templates.service';
import { LiveError, LiveFrame, liveFrames } from './live.schema';
import { liveService } from './live.service';

const room = (templateId: string) => `template:${templateId}`;

export const liveSocket = routes('/v1/workspaces/:workspaceId/templates', {
  tag: 'Live',
  // Members with a session; API keys and embed tokens do not edit live.
  guard: workspaceAccess(undefined, { key: false }),
}).ws('/:templateId/live', {
  body: LiveFrame,
  channels: [liveFrames],
  presence: true,
  messageLimit: { max: 120, per: '10s' },
  async open(ws) {
    // 404 for a template of another workspace or one that is gone.
    await templatesService.get(ws.data.params.templateId);
    await realtime.join(room(ws.data.params.templateId));
    const readOnly = await liveService.readOnly(ws.data.params.workspaceId, currentUser()?.id);
    return { joined: true, readOnly };
  },
  async message(ws, body) {
    const user = currentUser();
    if (
      body.kind === 'update' &&
      (await liveService.readOnly(ws.data.params.workspaceId, user?.id))
    ) {
      throw LiveError.LIVE_READ_ONLY();
    }
    await realtime.publish(
      liveFrames,
      { kind: body.kind, data: body.data, from: String(user?.id ?? '') },
      { to: { room: room(ws.data.params.templateId) }, skipSender: true },
    );
  },
});
