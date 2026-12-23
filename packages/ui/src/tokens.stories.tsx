import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = { title: 'Foundations/Tokens' } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const COLOURS = [
  ['bg', 'fg'],
  ['surface', 'fg'],
  ['surface-muted', 'fg'],
  ['panel', 'fg'],
  ['canvas', 'fg'],
  ['primary', 'primary-fg'],
  ['secondary', 'secondary-fg'],
  ['danger', 'danger-fg'],
  ['success', 'success-fg'],
  ['warning', 'warning-fg'],
] as const;

export const Colours: Story = {
  render: () => (
    <div className="grid grid-cols-3 gap-2">
      {COLOURS.map(([background, text]) => (
        <div
          key={background}
          className="rounded-md border p-3 text-sm"
          style={{ background: `var(--color-${background})`, color: `var(--color-${text})` }}
        >
          {background}
        </div>
      ))}
    </div>
  ),
};

export const Type: Story = {
  render: () => (
    <div className="grid gap-1">
      <p className="text-2xl font-semibold">Heading 2xl</p>
      <p className="text-xl font-semibold">Heading xl</p>
      <p className="text-lg">Large text</p>
      <p className="text-base">Body text, the studio default</p>
      <p className="text-sm text-fg-muted">Small muted text</p>
      <p className="text-xs">Extra small</p>
      <p className="font-mono text-sm">{'{{ invoice.total }}'}</p>
    </div>
  ),
};

/** Every role in every theme side by side, so axe checks colour contrast in each one. */
export const AllThemes: Story = {
  render: () => (
    <div className="grid grid-cols-3 gap-2">
      {(['light', 'dark', 'contrast'] as const).map((theme) => (
        <div key={theme} data-theme={theme} className="grid gap-1 rounded-md bg-bg p-3 text-fg">
          <p className="text-sm font-semibold">{theme}</p>
          <p className="text-sm text-fg-muted">Muted text</p>
          {COLOURS.map(([background, text]) => (
            <span
              key={background}
              className="rounded-sm px-2 py-0.5 text-xs"
              style={{ background: `var(--color-${background})`, color: `var(--color-${text})` }}
            >
              {background}
            </span>
          ))}
        </div>
      ))}
    </div>
  ),
};
