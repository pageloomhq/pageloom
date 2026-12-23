import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  NativeSelect,
} from '@pageloom/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Link,
  Outlet,
  useNavigate,
  useParams,
  useRouteContext,
  useRouterState,
} from '@tanstack/react-router';
import {
  Archive,
  BarChart3,
  CalendarClock,
  CreditCard,
  Database,
  FileText,
  Fingerprint,
  KeyRound,
  LogOut,
  ScrollText,
  Send,
  ShieldCheck,
  SquareTerminal,
  Store,
  UserRound,
  Users,
} from 'lucide-react';
import { FeedbackButton } from './feedback-button';
import { t } from './i18n';
import { LanguageMenu, StudioThemeMenu } from './i18n/language-menu';
import { auth } from './lib/api';
import { workspacesQuery } from './lib/queries';

const nav = () =>
  [
    { to: '/w/$workspaceId/templates', label: t('nav.templates', 'Templates'), icon: FileText },
    {
      to: '/w/$workspaceId/marketplace',
      label: t('nav.marketplace', 'Marketplace'),
      icon: Store,
    },
    { to: '/w/$workspaceId/keys', label: t('nav.keys', 'API keys'), icon: KeyRound },
    {
      to: '/w/$workspaceId/schedules',
      label: t('nav.schedules', 'Schedules'),
      icon: CalendarClock,
    },
    { to: '/w/$workspaceId/delivery', label: t('nav.delivery', 'Delivery'), icon: Send },
    { to: '/w/$workspaceId/data', label: t('nav.data', 'Data connectors'), icon: Database },
    { to: '/w/$workspaceId/members', label: t('nav.members', 'Members'), icon: Users },
    { to: '/w/$workspaceId/usage', label: t('nav.usage', 'Usage'), icon: BarChart3 },
    { to: '/w/$workspaceId/billing', label: t('nav.billing', 'Billing'), icon: CreditCard },
    { to: '/w/$workspaceId/archive', label: t('nav.archive', 'Archive'), icon: Archive },
    { to: '/w/$workspaceId/audit', label: t('nav.audit', 'Audit log'), icon: ScrollText },
    { to: '/w/$workspaceId/sso', label: t('nav.sso', 'Single sign-on'), icon: Fingerprint },
    {
      to: '/w/$workspaceId/playground',
      label: t('nav.playground', 'API playground'),
      icon: SquareTerminal,
    },
  ] as const;

/** The frame around a workspace's screens: workspace switcher, navigation, theme and account. */
export function WorkspaceShell() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId' });
  const { session } = useRouteContext({ from: '/w/$workspaceId' });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const list = useQuery(workspacesQuery);
  const screen = useRouterState({ select: (state) => state.matches.at(-1)?.routeId });

  const signOut = async () => {
    await auth.signOut().catch(() => {});
    queryClient.clear();
    await navigate({ to: '/sign-in' });
  };

  return (
    <div className="grid h-dvh grid-cols-[14rem_1fr] grid-rows-[3.5rem_1fr]">
      <header className="col-span-2 flex items-center gap-3 border-b bg-surface px-4">
        <Link to="/" className="flex items-center gap-2 font-semibold">
          <span
            aria-hidden
            className="grid size-8 place-items-center rounded-md bg-primary text-primary-fg"
          >
            P
          </span>
          Pageloom
        </Link>
        <label className="sr-only" htmlFor="workspace">
          {t('shell.workspace', 'Workspace')}
        </label>
        <NativeSelect
          id="workspace"
          className="w-56"
          value={workspaceId}
          onChange={(event) =>
            navigate({
              to: '/w/$workspaceId/templates',
              params: { workspaceId: event.target.value },
            })
          }
        >
          {(list.data ?? []).map((workspace) => (
            <option key={workspace.id} value={workspace.id}>
              {workspace.name}
            </option>
          ))}
        </NativeSelect>
        <span className="ms-auto" />
        <FeedbackButton workspaceId={workspaceId} />
        <LanguageMenu />
        <StudioThemeMenu />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('shell.account', 'Account: {name}', { name: session.user.name })}
            >
              <UserRound />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{session.user.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {session.user.role === 'admin' && (
              <DropdownMenuItem onSelect={() => navigate({ to: '/admin' })}>
                <ShieldCheck /> {t('shell.admin', 'Admin')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={signOut}>
              <LogOut /> {t('shell.signOut', 'Sign out')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      <nav
        aria-label={t('shell.workspace', 'Workspace')}
        className="overflow-y-auto border-e bg-panel p-3"
      >
        <ul className="grid gap-0.5">
          {nav().map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link
                to={to}
                params={{ workspaceId }}
                className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-fg-muted transition-colors duration-(--pl-duration-fast) hover:bg-surface-muted hover:text-fg [&.active]:bg-primary/10 [&.active]:font-medium [&.active]:text-primary"
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-4 px-2 text-xs text-fg-muted">
          {t('shell.build', 'Build {release}', { release: __RELEASE__ })}
        </p>
      </nav>
      <main className="min-h-0 overflow-auto">
        {/* Each screen rises in as it opens; the frame around it stays still. */}
        <div key={screen} className="h-full animate-rise">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
