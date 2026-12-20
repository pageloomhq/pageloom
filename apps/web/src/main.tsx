import { ThemeProvider, TooltipProvider, uiText } from '@pageloom/ui';
import '@pageloom/ui/styles.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { warmEngine } from './engine/shared';
import { loadLocale, t } from './i18n';
import { createStudioRouter } from './router';
import { measureStage, startRum } from './rum/rum';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
});
const router = createStudioRouter(queryClient);

startRum();

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root');
// The language's messages first (adr/0172): English needs nothing loaded.
loadLocale().then(() => {
  uiText.close = t('ui.close', 'Close');
  createRoot(root).render(
    <StrictMode>
      <ThemeProvider>
        <TooltipProvider>
          <QueryClientProvider client={queryClient}>
            <RouterProvider router={router} />
          </QueryClientProvider>
        </TooltipProvider>
      </ThemeProvider>
    </StrictMode>,
  );
  // "Studio usable": the first screen has rendered and the main thread is free again.
  requestAnimationFrame(() =>
    setTimeout(() => {
      measureStage('studio.usable', performance.now());
      document.documentElement.dataset.studioReady = 'true';
      warmEngine();
    }),
  );
});
