import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import {
  parseThemeChoice,
  resolveTheme,
  type SystemPreferences,
  THEME_STORAGE_KEY,
  type Theme,
  type ThemeChoice,
} from './theme';

interface ThemeState {
  choice: ThemeChoice;
  theme: Theme;
  setChoice(choice: ThemeChoice): void;
}

const ThemeContext = createContext<ThemeState | null>(null);

const DARK = '(prefers-color-scheme: dark)';
const MORE_CONTRAST = '(prefers-contrast: more)';

function readSystem(): SystemPreferences {
  return { dark: matchMedia(DARK).matches, moreContrast: matchMedia(MORE_CONTRAST).matches };
}

function readStored(): ThemeChoice {
  try {
    return parseThemeChoice(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

export function ThemeProvider({
  children,
  initial,
}: {
  children: ReactNode;
  /** A fixed starting choice (stories, tests); otherwise the stored one. */
  initial?: ThemeChoice;
}) {
  const [choice, setChoiceState] = useState<ThemeChoice>(() => initial ?? readStored());
  const [system, setSystem] = useState<SystemPreferences>(readSystem);

  useEffect(() => {
    const queries = [matchMedia(DARK), matchMedia(MORE_CONTRAST)];
    const update = () => setSystem(readSystem());
    for (const query of queries) query.addEventListener('change', update);
    return () => {
      for (const query of queries) query.removeEventListener('change', update);
    };
  }, []);

  const theme = resolveTheme(choice, system);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const value = useMemo<ThemeState>(
    () => ({
      choice,
      theme,
      setChoice(next) {
        setChoiceState(next);
        try {
          localStorage.setItem(THEME_STORAGE_KEY, next);
        } catch {
          // Private windows may refuse storage; the choice still holds for this visit.
        }
      },
    }),
    [choice, theme],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeState {
  const state = useContext(ThemeContext);
  if (!state) throw new Error('useTheme needs a <ThemeProvider> above it');
  return state;
}
