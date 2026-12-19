import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Badge } from './badge';
import { Button } from './button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './card';
import { Separator } from './separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

const meta = { title: 'Components/Surfaces' } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const TemplateCard: Story = {
  render: () => (
    <Card className="max-w-sm">
      <CardHeader>
        <div className="flex items-center gap-2">
          <CardTitle>Invoice</CardTitle>
          <Badge variant="success">Published</Badge>
        </div>
        <CardDescription>Version 4 · edited 2 hours ago</CardDescription>
      </CardHeader>
      <Separator />
      <CardContent className="flex gap-1">
        <Badge>finance</Badge>
        <Badge variant="outline">A4</Badge>
        <Badge variant="warning">Draft changes</Badge>
        <Badge variant="danger">2 errors</Badge>
      </CardContent>
      <CardFooter>
        <Button size="sm">Open</Button>
        <Button size="sm" variant="ghost">
          Duplicate
        </Button>
      </CardFooter>
    </Card>
  ),
};

export const PanelTabs: Story = {
  render: () => (
    <Tabs defaultValue="design" className="max-w-sm">
      <TabsList>
        <TabsTrigger value="design">Design</TabsTrigger>
        <TabsTrigger value="data">Data</TabsTrigger>
        <TabsTrigger value="check">Check</TabsTrigger>
      </TabsList>
      <TabsContent value="design">Fonts, colours and spacing.</TabsContent>
      <TabsContent value="data">Sample data sets.</TabsContent>
      <TabsContent value="check">Design check results.</TabsContent>
    </Tabs>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('tab', { name: 'Data' }));
    await expect(canvas.getByText('Sample data sets.')).toBeVisible();
    await userEvent.keyboard('{ArrowRight}');
    await expect(canvas.getByRole('tab', { name: 'Check' })).toHaveFocus();
  },
};
