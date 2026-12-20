import {
  Alert,
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Label,
  NativeSelect,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, Link, useParams } from '@tanstack/react-router';
import { ChevronLeft, PenLine, Rocket, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { ApiError, type Environment, templates } from '../lib/api';
import { dateTime, timeAgo } from '../lib/format';
import { EditTemplateDialog } from './templates';

const ENVIRONMENTS: { id: Environment; label: string; hint: string }[] = [
  { id: 'staging', label: 'Staging', hint: 'For trying a version before customers see it.' },
  {
    id: 'production',
    label: 'Production',
    hint: 'What API calls without a pin get. Owners and admins only.',
  },
];

const failure = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Something went wrong.';

/** Each problem that stopped a publish; the design check's point to the editor's Check panel. */
function PublishProblems({ error }: { error: unknown }) {
  if (!(error instanceof ApiError) || error.code !== 'TEMPLATE_NOT_PUBLISHABLE') return null;
  const problems = (error.details?.errors ?? []) as { code: string; message: string }[];
  if (problems.length === 0) return null;
  const design = problems.some((problem) => problem.code.startsWith('design.'));
  return (
    <>
      <ul className="mt-1 list-disc pl-5" data-testid="publish-problems">
        {[...new Set(problems.map((problem) => problem.message))].map((message) => (
          <li key={message}>{message}</li>
        ))}
      </ul>
      {design && <p className="mt-1">The Check panel in the editor shows where each one is.</p>}
    </>
  );
}

function EnvironmentCard({
  workspaceId,
  templateId,
  environment,
  current,
  versions,
}: {
  workspaceId: string;
  templateId: string;
  environment: (typeof ENVIRONMENTS)[number];
  current: number | null;
  versions: number[];
}) {
  const queryClient = useQueryClient();
  const [version, setVersion] = useState<string>('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['templates', workspaceId] });
  const deploy = useMutation({
    mutationFn: () =>
      templates.deploy(workspaceId, templateId, environment.id, Number(version || versions[0])),
    onSuccess: refresh,
  });
  const rollback = useMutation({
    mutationFn: () => templates.rollback(workspaceId, templateId, environment.id),
    onSuccess: refresh,
  });
  const selectId = `deploy-${environment.id}`;
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <CardTitle>{environment.label}</CardTitle>
          {current === null ? (
            <Badge>Nothing deployed</Badge>
          ) : (
            <Badge variant="success">Version {current}</Badge>
          )}
        </div>
        <CardDescription>{environment.hint}</CardDescription>
      </CardHeader>
      {versions.length > 0 && (
        <div className="flex items-end gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor={selectId}>Version</Label>
            <NativeSelect
              id={selectId}
              className="w-32"
              value={version || String(versions[0])}
              onChange={(event) => setVersion(event.target.value)}
            >
              {versions.map((number) => (
                <option key={number} value={number}>
                  Version {number}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button onClick={() => deploy.mutate()} disabled={deploy.isPending}>
            <Rocket /> Deploy to {environment.label.toLowerCase()}
          </Button>
          <Button
            variant="outline"
            onClick={() => rollback.mutate()}
            disabled={rollback.isPending || current === null}
          >
            <Undo2 /> Roll back
          </Button>
        </div>
      )}
      {(deploy.isError || rollback.isError) && (
        <Alert variant="danger">{failure(deploy.error ?? rollback.error)}</Alert>
      )}
    </Card>
  );
}

function TemplatePage() {
  const { workspaceId, templateId } = useParams({ from: '/w/$workspaceId/templates/$templateId' });
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ['templates', workspaceId, 'detail', templateId],
    queryFn: () => templates.get(workspaceId, templateId),
  });
  const versions = useQuery({
    queryKey: ['templates', workspaceId, 'versions', templateId],
    queryFn: () => templates.versions(workspaceId, templateId),
  });
  const deployments = useQuery({
    queryKey: ['templates', workspaceId, 'deployments', templateId],
    queryFn: () => templates.deployments(workspaceId, templateId),
  });
  const publish = useMutation({
    mutationFn: () => templates.publish(workspaceId, templateId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['templates', workspaceId] }),
  });

  if (detail.isError) {
    return (
      <div className="p-6">
        <Alert variant="danger">{failure(detail.error)}</Alert>
      </div>
    );
  }
  const template = detail.data;
  if (!template) return <p className="p-6 text-fg-muted">Loading…</p>;
  const numbers = (versions.data ?? []).map((version) => version.number).sort((a, b) => b - a);
  const errors = template.warnings.filter((issue) => issue.severity === 'error').length;

  return (
    <div className="mx-auto grid max-w-5xl gap-5 p-6">
      <Link
        to="/w/$workspaceId/templates"
        params={{ workspaceId }}
        className="flex w-fit items-center gap-1 text-sm text-fg-muted hover:text-fg"
      >
        <ChevronLeft className="size-4" aria-hidden /> Templates
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{template.name}</h1>
        <EditTemplateDialog workspaceId={workspaceId} template={template} />
        <span className="flex flex-wrap gap-1">
          {template.folder && <Badge variant="outline">{template.folder}</Badge>}
          {template.tags.map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </span>
        <span className="ml-auto" />
        <Button variant="outline" asChild>
          <Link
            to="/w/$workspaceId/templates/$templateId/edit"
            params={{ workspaceId, templateId: template.id }}
          >
            <PenLine aria-hidden /> Open editor
          </Link>
        </Button>
        <Button onClick={() => publish.mutate()} disabled={publish.isPending}>
          Publish draft
        </Button>
      </div>
      <p className="text-sm text-fg-muted">
        Draft revision {template.draftRevision}, changed {timeAgo(template.updatedAt)}.
        {template.warnings.length > 0 &&
          ` ${template.warnings.length} lint notes${errors ? `, ${errors} of them errors` : ''}.`}{' '}
      </p>
      {publish.isError && (
        <Alert variant="danger">
          {failure(publish.error)}
          <PublishProblems error={publish.error} />
        </Alert>
      )}
      {publish.isSuccess && (
        <Alert variant="success">Published version {publish.data.number}.</Alert>
      )}

      <section aria-labelledby="environments" className="grid gap-3">
        <h2 id="environments" className="text-lg font-semibold">
          Environments
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          {ENVIRONMENTS.map((environment) => (
            <EnvironmentCard
              key={environment.id}
              workspaceId={workspaceId}
              templateId={templateId}
              environment={environment}
              current={template.environments[environment.id]}
              versions={numbers}
            />
          ))}
        </div>
      </section>

      <section aria-labelledby="versions" className="grid gap-3">
        <h2 id="versions" className="text-lg font-semibold">
          Versions
        </h2>
        {numbers.length === 0 ? (
          <p className="text-fg-muted">
            Nothing published yet. Publishing makes a version that never changes.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Version</TableHead>
                <TableHead>Published</TableHead>
                <TableHead>Engine</TableHead>
                <TableHead>Serves</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(versions.data ?? [])
                .toSorted((a, b) => b.number - a.number)
                .map((version) => (
                  <TableRow key={version.number}>
                    <TableCell className="font-medium">{version.number}</TableCell>
                    <TableCell title={dateTime(version.createdAt)}>
                      {timeAgo(version.createdAt)}
                    </TableCell>
                    <TableCell className="font-mono text-sm">
                      {version.engineVersion} · {version.profile}
                    </TableCell>
                    <TableCell>
                      <span className="flex gap-1">
                        {ENVIRONMENTS.filter(
                          (e) => template.environments[e.id] === version.number,
                        ).map((e) => (
                          <Badge key={e.id} variant={e.id === 'production' ? 'success' : 'outline'}>
                            {e.id}
                          </Badge>
                        ))}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        )}
      </section>

      {(deployments.data ?? []).length > 0 && (
        <section aria-labelledby="history" className="grid gap-3">
          <h2 id="history" className="text-lg font-semibold">
            Deployment history
          </h2>
          <ol className="grid gap-1 text-sm">
            {(deployments.data ?? []).toReversed().map((deployment) => (
              <li key={`${deployment.environment}-${deployment.createdAt}`} className="flex gap-2">
                <span className="w-40 text-fg-muted" title={dateTime(deployment.createdAt)}>
                  {timeAgo(deployment.createdAt)}
                </span>
                <span>
                  {deployment.rollback ? 'Rolled back' : 'Deployed'} {deployment.environment}
                  {deployment.rollback
                    ? ` to version ${deployment.version}`
                    : ` version ${deployment.version}`}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/templates/$templateId')({
  component: TemplatePage,
});
