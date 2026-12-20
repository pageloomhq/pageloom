import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { AssistantBody, AssistantError, AssistantReply } from './assistant.schema';
import { assistantService } from './assistant.service';

// Editors and up, in the studio only: no API key scope (adr/0171).
const write = workspaceAccess({ content: ['write'] });

export const assistantRoutes = routes('/v1/workspaces/:workspaceId/templates', {
  tag: 'Assistant',
  errors: AssistantError,
}).post(
  '/:templateId/assistant',
  async ({ params, body, set }) => {
    const reply = await assistantService.turn(params.workspaceId, params.templateId, body);
    set.status = 200;
    return reply;
  },
  {
    params: t.Object({ workspaceId: t.String(), templateId: t.String() }),
    body: AssistantBody,
    guard: write,
    response: AssistantReply,
    bodyLimit: '2mb',
    timeout: '3m',
    rateLimit: { max: 20, per: '1m', by: 'user' },
    detail: {
      description:
        "One turn of the template assistant (adr/0171): the person's message and the draft in, the assistant's reply, tappable choices and editor commands out. The studio applies the commands to its draft as one undo step; nothing of the template is stored. A daily number of turns per plan.",
    },
  },
);
