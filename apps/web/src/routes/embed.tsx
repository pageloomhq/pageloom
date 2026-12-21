// The designer embedded in a partner's page (build item 5.13b, adr/0194). The partner's server makes
// a short-lived embed session and puts its URL in an iframe; the token arrives in the fragment, so it
// never reaches a server log, and every call carries it as a bearer token instead of a cookie.
import { useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { type Embedding, EmbeddingContext } from '../editor/embedding';
import { getEngine } from '../engine/shared';
import { t } from '../i18n';
import { type EmbedSession, type EmbedTheme, embeds, setBearer } from '../lib/api';
import { workspacesQuery } from '../lib/queries';
import { TemplateEditor } from './editor';

/** Messages to and from the partner's page. */
type Outgoing =
  | { type: 'pageloom:ready'; templateId: string }
  | { type: 'pageloom:saved'; templateId: string; revision: number }
  | { type: 'pageloom:error'; code: string };
type Incoming = { type: 'pageloom:token'; token: string };

/** The origin of the page around this frame, where the browser says. */
export function parentOrigin(): string | null {
  const ancestors = (window.location as Location & { ancestorOrigins?: DOMStringList })
    .ancestorOrigins;
  if (ancestors && ancestors.length > 0) return ancestors[0] ?? null;
  try {
    return document.referrer ? new URL(document.referrer).origin : null;
  } catch {
    return null;
  }
}

function useToken(): string | null {
  return useMemo(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
    // Out of the address bar and history once read.
    if (token) history.replaceState(history.state, '', window.location.pathname);
    return token;
  }, []);
}

function applyTheme(theme: EmbedTheme) {
  const root = document.documentElement;
  if (theme.mode) root.dataset.theme = theme.mode;
  if (theme.accent) root.style.setProperty('--pl-color-primary', theme.accent);
  if (theme.accentText) root.style.setProperty('--pl-color-primary-text', theme.accentText);
  if (theme.radius !== undefined) {
    root.style.setProperty('--pl-radius-sm', `${theme.radius / 2}px`);
    root.style.setProperty('--pl-radius-md', `${theme.radius}px`);
    root.style.setProperty('--pl-radius-lg', `${theme.radius * 1.5}px`);
  }
}

function Embed() {
  const { workspaceId, templateId } = useParams({ strict: false }) as {
    workspaceId: string;
    templateId: string;
  };
  const token = useToken();
  const queryClient = useQueryClient();
  const [session, setSession] = useState<EmbedSession | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setProblem(
        t('embed.noToken', 'This editor needs an embed link from the page that opened it.'),
      );
      return;
    }
    setBearer(token);
    getEngine().setToken(token);
    let gone = false;
    embeds.current(workspaceId).then(
      (found) => {
        if (gone) return;
        const around = parentOrigin();
        // Only the partner's own page may show it; its messages go only there too.
        if (
          window.parent === window ||
          around !== found.origin ||
          found.templateId !== templateId
        ) {
          setProblem(
            t('embed.wrongPage', 'This editor can only open inside the page it was made for.'),
          );
          return;
        }
        // The token acts as an editor of this one template: the editor's role checks see that.
        queryClient.setQueryDefaults(workspacesQuery.queryKey, {
          staleTime: Number.POSITIVE_INFINITY,
          retry: false,
        });
        queryClient.setQueryData(workspacesQuery.queryKey, [
          { id: workspaceId, name: '', slug: '', role: 'editor' },
        ]);
        applyTheme(found.theme);
        setSession(found);
      },
      () => {
        if (!gone)
          setProblem(
            t('embed.expired', 'This editing link has expired. Reload the page to get a new one.'),
          );
      },
    );
    return () => {
      gone = true;
    };
  }, [token, workspaceId, templateId, queryClient]);

  const send = useMemo(
    () => (message: Outgoing) => {
      if (session) window.parent.postMessage(message, session.origin);
    },
    [session],
  );

  // A new token from the partner's page before the old one expires.
  useEffect(() => {
    if (!session) return;
    const onMessage = (event: MessageEvent<Incoming>) => {
      if (event.origin !== session.origin || event.source !== window.parent) return;
      if (event.data?.type === 'pageloom:token' && typeof event.data.token === 'string') {
        setBearer(event.data.token);
        getEngine().setToken(event.data.token);
      }
    };
    window.addEventListener('message', onMessage);
    send({ type: 'pageloom:ready', templateId });
    return () => window.removeEventListener('message', onMessage);
  }, [session, send, templateId]);

  useEffect(() => {
    if (problem && session) send({ type: 'pageloom:error', code: 'EMBED_FAILED' });
  }, [problem, session, send]);

  const embedding = useMemo<Embedding | null>(
    () =>
      session && {
        hideBranding: session.theme.hideBranding === true,
        onSaved: (revision) => send({ type: 'pageloom:saved', templateId, revision }),
      },
    [session, send, templateId],
  );

  if (problem)
    return (
      <p role="alert" className="p-6 text-danger">
        {problem}
      </p>
    );
  if (!embedding)
    return (
      <p className="p-6 text-fg-muted">
        {t('ed.editor.openingTheTemplate', 'Opening the template…')}
      </p>
    );
  return (
    <EmbeddingContext.Provider value={embedding}>
      <TemplateEditor workspaceId={workspaceId} templateId={templateId} />
      {!embedding.hideBranding && (
        <a
          href="https://pageloomhq.github.io/pageloom/"
          target="_blank"
          rel="noreferrer"
          className="fixed bottom-2 end-2 rounded bg-surface px-2 py-0.5 text-xs text-fg-muted shadow"
        >
          {t('embed.poweredBy', 'Made with Pageloom')}
        </a>
      )}
    </EmbeddingContext.Provider>
  );
}

export const Route = createLazyRoute('/embed/$workspaceId/$templateId')({ component: Embed });
