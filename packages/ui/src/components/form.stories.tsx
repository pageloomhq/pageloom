import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Input } from './input';
import { Label } from './label';
import { Switch } from './switch';

const meta = { title: 'Components/Form fields' } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const TextField: Story = {
  render: () => (
    <div className="grid max-w-xs gap-1.5">
      <Label htmlFor="name">Template name</Label>
      <Input id="name" placeholder="Invoice" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByLabelText('Template name');
    await userEvent.type(input, 'Quote');
    await expect(input).toHaveValue('Quote');
  },
};

export const Invalid: Story = {
  render: () => (
    <div className="grid max-w-xs gap-1.5">
      <Label htmlFor="slug">Slug</Label>
      <Input id="slug" aria-invalid defaultValue="bad slug" aria-describedby="slug-error" />
      <p id="slug-error" className="text-sm text-danger">
        Use letters, digits and dashes only.
      </p>
    </div>
  ),
};

export const Toggle: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Switch id="repeat" />
      <Label htmlFor="repeat">Repeat header rows</Label>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const toggle = within(canvasElement).getByRole('switch', { name: 'Repeat header rows' });
    await userEvent.click(toggle);
    await expect(toggle).toBeChecked();
    // Keyboard works too.
    await userEvent.keyboard(' ');
    await expect(toggle).not.toBeChecked();
  },
};
