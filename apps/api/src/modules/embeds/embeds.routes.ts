import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { TemplateError } from '../templates/templates.schema';
import {
  CreatedEmbedSession,
  EmbedError,
  EmbedParams,
  EmbedSession,
  NewEmbedSession,
} from './embeds.schema';
import { embedsService } from './embeds.service';

// Whoever may edit templates may hand out an editor for one; partners call this from their server.
const write = workspaceAccess({ content: ['write'] }, { key: 'templates' });

export const embedsRoutes = routes('/v1/workspaces/:workspaceId/embed-sessions', {
  tag: 'Embedding',
  errors: { ...EmbedError, ...TemplateError },
})
  .post('/', ({ body, user, params }) => embedsService.create(user.id, params.workspaceId, body), {
    params: t.Object({ workspaceId: t.String() }),
    body: NewEmbedSession,
    guard: write,
    response: CreatedEmbedSession,
    detail: {
      description:
        'A short-lived token that opens one template in the studio editor inside an iframe on `origin`, themed with `theme`. Call it from your server and give the iframe `url` (or the token to `@pageloom/designer`). The editor acts as the member who asked, within the scopes read and templates, on that template only.',
    },
  })
  .get('/current', () => embedsService.current(), {
    params: t.Object({ workspaceId: t.String() }),
    // Only an embed token has a current session; the iframe reads its origin and theme here.
    guard: workspaceAccess(undefined, { embed: true }),
    response: EmbedSession,
    detail: { hide: true },
  })
  .delete('/:sessionId', ({ params }) => embedsService.revoke(params.sessionId), {
    params: EmbedParams,
    guard: write,
    response: EmbedSession,
    detail: { description: 'Ends an embed session now: its token stops working.' },
  });
