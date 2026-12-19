import { routes } from 'temenos';
import { RumAccepted, RumBeacon } from './rum.schema';
import { rumCleanupCron, rumService } from './rum.service';

// The studio's real-user monitoring beacon (build item 4.1, adr/0152). Public, because the sign-in page
// is measured too; the global rate limit applies, a beacon holds at most 30 samples, and the fields are
// fixed lists or numbers, so nothing personal can be stored.
export const rumRoutes = routes('/v1/rum', { tag: 'Studio' })
  .use(rumCleanupCron)
  .post('/', ({ body }) => rumService.record(body), {
    public: true,
    body: RumBeacon,
    response: RumAccepted,
    detail: { hide: true, description: 'Performance samples from the studio.' },
  });
