import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  NativeSelect,
  ThemeMenu,
} from '@pageloom/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useNavigate, useParams, useRouteContext } from '@tanstack/react-router';
import {
  BarChart3,
  CalendarClock,
  CreditCard,
  FileText,
  KeyRound,
  LogOut,
  ScrollText,
  Send,
  ShieldCheck,
  SquareTerminal,
  UserRound,
} from 'lucide-react';
import { auth } from './lib/api';
import { workspacesQuery } from './lib/queries';

const NAV = [
  { to: '/w/$workspaceId/templates', label: 'Templates', icon: FileText },
  { to: '/w/$workspaceId/keys', label: 'API keys', icon: KeyRound },
  { to: '/w/$workspaceId/schedules', label: 'Schedules', icon: CalendarClock },
  { to: '/w/$workspaceId/delivery', label: 'Delivery', icon: Send },
  { to: '/w/$workspaceId/usage', label: 'Usage', icon: BarChart3 },
  { to: '/w/$workspaceId/billing', label: 'Billing', icon: CreditCard },
  { to: '/w/$workspaceId/audit', label: 'Audit log', icon: ScrollText },
  { to: '/w/$workspaceId/playground', label: 'API playground', icon: SquareTerminal },
] as const;

/** The frame around a workspace's screens: workspace switcher, navigation, theme and account. */
export function WorkspaceShell() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId' });
  const { session } = useRouteContext({ from: '/w/$workspaceId' });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const list = useQuery(workspacesQuery);

  const signOut = async () => {
    await auth.signOut().catch(() => {});
    queryClient.clear();
    await navigate({ to: '/sign-in' });
  };

  return (
    <div className="grid h-dvh grid-cols-[14rem_1fr] grid-rows-[3rem_1fr]">
      <header className="col-span-2 flex items-center gap-3 border-b bg-surface px-3">
        <Link to="/" className="flex items-center gap-2 font-semibold">
          <span
            aria-hidden
            className="grid size-6 place-items-center rounded-sm bg-primary text-primary-fg"
          >
            P
          </span>
          Pageloom
        </Link>
        <label className="sr-only" htmlFor="workspace">
          Workspace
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
        <span className="ml-auto" />
        <ThemeMenu />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={`Account: ${session.user.name}`}>
              <UserRound />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{session.user.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {session.user.role === 'admin' && (
              <DropdownMenuItem onSelect={() => navigate({ to: '/admin' })}>
                <ShieldCheck /> Admin
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={signOut}>
              <LogOut /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      <nav aria-label="Workspace" className="border-r bg-surface p-2">
        <ul className="grid gap-0.5">
          {NAV.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link
                to={to}
                params={{ workspaceId }}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-fg-muted hover:bg-surface-muted hover:text-fg [&.active]:bg-surface-muted [&.active]:font-medium [&.active]:text-fg"
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-4 px-2 text-xs text-fg-muted">Build {__RELEASE__}</p>
      </nav>
      <main className="min-h-0 overflow-auto">
        <Outlet />
      </main>
    </div>
  );
}
