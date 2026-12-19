import type { Preview } from '@storybook/react-vite';
import { THEMES, type ThemeChoice } from '../src/theme';
import { ThemeProvider } from '../src/theme-provider';
import '../src/styles.css';

const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'Studio theme',
      toolbar: { title: 'Theme', icon: 'paintbrush', items: [...THEMES], dynamicTitle: true },
    },
  },
  initialGlobals: { theme: 'light' },
  decorators: [
    (Story, context) => (
      // Keyed so a theme change remounts the provider with the new starting choice.
      <ThemeProvider key={context.globals.theme} initial={context.globals.theme as ThemeChoice}>
        <div className="bg-bg p-4 text-fg">
          <Story />
        </div>
      </ThemeProvider>
    ),
  ],
  parameters: {
    // Accessibility violations fail the story's test (axe through the a11y addon).
    a11y: { test: 'error' },
    layout: 'fullscreen',
  },
};

export default preview;
