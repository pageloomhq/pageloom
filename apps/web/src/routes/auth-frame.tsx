// The card that signing in and signing up share.
import { Card, CardDescription, CardHeader, CardTitle } from '@pageloom/ui';
import type { ReactNode } from 'react';
import { t } from '../i18n';
import { LanguageMenu, StudioThemeMenu } from '../i18n/language-menu';
import { ApiError } from '../lib/api';

export function AuthFrame({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="relative grid min-h-dvh place-items-center bg-bg p-4">
      <div className="absolute top-3 end-3 flex gap-1">
        <LanguageMenu />
        <StudioThemeMenu />
      </div>
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        {children}
      </Card>
    </main>
  );
}

export const message = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : t('auth.unreachable', 'The studio could not reach the Pageloom API. Is it running?');
