// The first-run checklist (adr/0212). Lazy: the templates page is in the entry chunk.
import { Button } from '@pageloom/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Check, Circle, X } from 'lucide-react';
import { useState } from 'react';
import { t } from '../i18n';
import { apiKeys, credits, type TemplateSummary } from '../lib/api';
import { HIDE_KEY, onboardingSteps, type Step } from './onboarding-steps';

function hidden(workspaceId: string): boolean {
  try {
    return localStorage.getItem(HIDE_KEY(workspaceId)) === 'hidden';
  } catch {
    return false;
  }
}

export default function Onboarding({
  workspaceId,
  templates,
}: {
  workspaceId: string;
  templates: readonly TemplateSummary[];
}) {
  const [closed, setClosed] = useState(() => hidden(workspaceId));
  const keys = useQuery({
    queryKey: ['api-keys', workspaceId],
    queryFn: () => apiKeys.list(workspaceId),
    enabled: !closed,
  });
  const usage = useQuery({
    queryKey: ['usage', workspaceId],
    queryFn: () => credits.usage(workspaceId),
    enabled: !closed,
  });
  if (closed || !keys.data || !usage.data) return null;
  const steps = onboardingSteps({
    templates,
    keys: keys.data,
    generated: usage.data.reduce((sum, u) => sum + u.pages, 0),
  });
  const left = steps.filter((s) => !s.done).length;
  if (left === 0) return null;
  const close = () => {
    try {
      localStorage.setItem(HIDE_KEY(workspaceId), 'hidden');
    } catch {}
    setClosed(true);
  };

  return (
    <section
      aria-labelledby="onboarding-title"
      className="rounded-lg border bg-surface-muted p-4"
      data-testid="onboarding"
    >
      <div className="flex items-start gap-3">
        <div>
          <h2 id="onboarding-title" className="font-semibold">
            {t('onboarding.title', 'Get to your first PDF')}
          </h2>
          <p className="text-sm text-fg-muted">
            {t(
              'onboarding.left',
              '{count, plural, one {# step left} other {# steps left}}, about ten minutes in all.',
              { count: left },
            )}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="ms-auto"
          aria-label={t('onboarding.hide', 'Hide the checklist')}
          onClick={close}
        >
          <X />
        </Button>
      </div>
      <ol className="mt-3 grid gap-2">
        {steps.map((step) => (
          <li key={step.id} className="flex items-center gap-2 text-sm">
            {step.done ? (
              <Check aria-hidden className="size-4 text-success" />
            ) : (
              <Circle aria-hidden className="size-4 text-fg-muted" />
            )}
            <span className={step.done ? 'text-fg-muted line-through' : ''}>
              <span className="sr-only">
                {step.done ? t('onboarding.done', 'Done:') : t('onboarding.todo', 'To do:')}{' '}
              </span>
              <StepText step={step} workspaceId={workspaceId} />
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function StepText({ step, workspaceId }: { step: Step; workspaceId: string }) {
  const template = step.templateId;
  switch (step.id) {
    case 'template':
      return (
        <>
          {t(
            'onboarding.template',
            'Make a template: choose New template and start from a starter.',
          )}
        </>
      );
    case 'publish':
      return template ? (
        <Link
          to="/w/$workspaceId/templates/$templateId/edit"
          params={{ workspaceId, templateId: template }}
        >
          {t('onboarding.publish', 'Add sample data and publish a version')}
        </Link>
      ) : (
        <>{t('onboarding.publish', 'Add sample data and publish a version')}</>
      );
    case 'deploy':
      return template ? (
        <Link
          to="/w/$workspaceId/templates/$templateId"
          params={{ workspaceId, templateId: template }}
        >
          {t('onboarding.deploy', 'Deploy it to production')}
        </Link>
      ) : (
        <>{t('onboarding.deploy', 'Deploy it to production')}</>
      );
    case 'key':
      return (
        <Link to="/w/$workspaceId/keys" params={{ workspaceId }}>
          {t('onboarding.key', 'Make a test API key (free, pages are marked TEST)')}
        </Link>
      );
    case 'pdf':
      return (
        <Link to="/w/$workspaceId/playground" params={{ workspaceId }}>
          {t('onboarding.pdf', 'Make your first PDF in the API playground, or with Fill in')}
        </Link>
      );
  }
}
