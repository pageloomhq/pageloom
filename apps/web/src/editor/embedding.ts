// The editor embedded in a partner's page (adr/0194): what the page that opened it changes.
import { createContext, useContext } from 'react';

export interface Embedding {
  /** Hides Pageloom's name and links. */
  hideBranding: boolean;
  /** Called after each saved draft, to tell the partner's page. */
  onSaved(revision: number): void;
}

export const EmbeddingContext = createContext<Embedding | null>(null);

export const useEmbedding = (): Embedding | null => useContext(EmbeddingContext);
