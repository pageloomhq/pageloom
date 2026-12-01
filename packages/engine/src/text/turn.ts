/**
 * Waits for the event loop to turn. HarfBuzz objects that are no longer used are freed by
 * finalizers, which never run while renders follow one another without a turn, so memory would
 * grow with every font parsed.
 */
export const nextTurn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
