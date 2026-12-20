import { routes, t } from 'temenos';
import { StarterDetail, StarterError, StarterParams, StarterSummary } from './starters.schema';
import { startersService } from './starters.service';

// Public: the starters hold nothing of anyone's, and assistants read them too (search_starters).
export const startersRoutes = routes('/v1/starters', { tag: 'Starters', errors: StarterError })
  .get('/', () => startersService.list(), {
    public: true,
    response: t.Array(StarterSummary),
    cache: { maxAge: '1h' },
    detail: { description: 'Starter templates to begin a new template from (adr/0163).' },
  })
  .get('/:starterId', ({ params }) => startersService.get(params.starterId), {
    public: true,
    params: StarterParams,
    response: StarterDetail,
    cache: { maxAge: '1h' },
  });
