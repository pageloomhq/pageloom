import { Separator, ThemeMenu } from '@pageloom/ui';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import { FileText, LayoutDashboard } from 'lucide-react';
import { useEffect } from 'react';
import { RumOverlay } from './rum/overlay';
import { setRumRoute } from './rum/rum';

const NAV = [
  { to: '/', label: 'Home', icon: LayoutDashboard },
  { to: '/preview', label: 'Engine preview', icon: FileText },
] as const;

/** The frame around every screen: navigation, theme and the developer overlay. */
export function AppShell() {
  // Samples are filed under the matched route's pattern, never the filled-in path.
  const pattern = useRouterState({ select: (state) => state.matches.at(-1)?.fullPath ?? '/' });
  useEffect(() => setRumRoute(pattern), [pattern]);

  return (
    <div className="grid h-dvh grid-cols-[13rem_1fr] grid-rows-[3rem_1fr]">
      <header className="col-span-2 flex items-center justify-between border-b bg-surface px-3">
        <Link to="/" className="flex items-center gap-2 font-semibold">
          <span
            aria-hidden
            className="grid size-6 place-items-center rounded-sm bg-primary text-primary-fg"
          >
            P
          </span>
          Pageloom Studio
        </Link>
        <ThemeMenu />
      </header>
      <nav aria-label="Studio" className="border-r bg-surface p-2">
        <ul className="grid gap-0.5">
          {NAV.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link
                to={to}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-fg-muted hover:bg-surface-muted hover:text-fg [&.active]:bg-surface-muted [&.active]:font-medium [&.active]:text-fg"
                activeOptions={{ exact: true }}
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </Link>
            </li>
          ))}
        </ul>
        <Separator className="my-2" />
        <p className="px-2 text-xs text-fg-muted">Build {__RELEASE__}</p>
      </nav>
      <main className="min-h-0 overflow-auto">
        <Outlet />
      </main>
      <RumOverlay />
    </div>
  );
}
