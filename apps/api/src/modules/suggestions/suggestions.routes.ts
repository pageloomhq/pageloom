import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { TemplateError } from '../templates/templates.schema';
import {
  NewSuggestion,
  Suggestion,
  SuggestionDetail,
  SuggestionError,
  SuggestionParams,
  SuggestionTemplateParams,
} from './suggestions.schema';
import { suggestionsService } from './suggestions.service';

// Any member suggests, viewers too; content writers decide. Never API keys (adr/0184).
const people = workspaceAccess(undefined, { key: false });
const writers = workspaceAccess({ content: ['write'] });

export const suggestionsRoutes = routes('/v1/workspaces/:workspaceId', {
  tag: 'Suggestions',
  errors: { ...SuggestionError, ...TemplateError },
})
  .get(
    '/templates/:templateId/suggestions',
    ({ params }) => suggestionsService.list(params.templateId),
    {
      params: SuggestionTemplateParams,
      guard: people,
      response: t.Array(Suggestion),
      detail: { description: "The template's suggestions, newest first, without their drafts." },
    },
  )
  .post(
    '/templates/:templateId/suggestions',
    ({ params, body, user }) => suggestionsService.create(user.id, params.templateId, body),
    {
      params: SuggestionTemplateParams,
      body: NewSuggestion,
      bodyLimit: '5mb',
      guard: people,
      response: Suggestion,
      detail: {
        description:
          'Suggests a whole draft made from draft revision `baseRevision` (409 SUGGESTION_STALE when the draft changed since).',
      },
    },
  )
  .get('/suggestions/:suggestionId', ({ params }) => suggestionsService.get(params.suggestionId), {
    params: SuggestionParams,
    guard: people,
    response: SuggestionDetail,
    detail: {
      description: 'The suggested draft and what accepting it would change, block by block.',
    },
  })
  .post(
    '/suggestions/:suggestionId/accept',
    ({ params, user, set }) => {
      set.status = 200;
      return suggestionsService.accept(user.id, params.suggestionId);
    },
    {
      params: SuggestionParams,
      guard: writers,
      response: Suggestion,
      detail: {
        description:
          'Saves the suggestion as the draft, while the draft is still its base revision.',
      },
    },
  )
  .post(
    '/suggestions/:suggestionId/reject',
    ({ params, user, set }) => {
      set.status = 200;
      return suggestionsService.reject(user.id, params.suggestionId);
    },
    { params: SuggestionParams, guard: writers, response: Suggestion },
  )
  .delete(
    '/suggestions/:suggestionId',
    ({ params, user }) => suggestionsService.withdraw(user.id, params.suggestionId),
    {
      params: SuggestionParams,
      guard: people,
      response: Suggestion,
      detail: { description: 'Withdraws an open suggestion; its author only. It stays listed.' },
    },
  );
