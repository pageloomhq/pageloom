import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Alert } from './alert';
import { Badge } from './badge';
import { Checkbox } from './checkbox';
import { Label } from './label';
import { NativeSelect } from './select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table';

const meta = { title: 'Components/Data' } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const VersionsTable: Story = {
  render: () => (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Version</TableHead>
          <TableHead>Published</TableHead>
          <TableHead>Serves</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>3</TableCell>
          <TableCell>2 hours ago</TableCell>
          <TableCell>
            <Badge variant="success">production</Badge>
          </TableCell>
        </TableRow>
        <TableRow>
          <TableCell>2</TableCell>
          <TableCell>Yesterday</TableCell>
          <TableCell>
            <Badge variant="outline">staging</Badge>
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  ),
};

export const Choices: Story = {
  render: () => (
    <div className="grid max-w-xs gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="env">Environment</Label>
        <NativeSelect id="env" defaultValue="staging">
          <option value="staging">Staging</option>
          <option value="production">Production</option>
        </NativeSelect>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="generate" />
        <Label htmlFor="generate">Generate documents</Label>
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.selectOptions(canvas.getByLabelText('Environment'), 'production');
    await expect(canvas.getByLabelText('Environment')).toHaveValue('production');
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Generate documents' }));
    await expect(canvas.getByRole('checkbox', { name: 'Generate documents' })).toBeChecked();
  },
};

export const Messages: Story = {
  render: () => (
    <div className="grid max-w-md gap-2">
      <Alert>Copy the key now: it is shown only once.</Alert>
      <Alert variant="success">Version 4 is live in production.</Alert>
      <Alert variant="warning">This plan has 120 credits left.</Alert>
      <Alert variant="danger">The template has 2 errors.</Alert>
    </div>
  ),
};
