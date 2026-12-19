// Query keys and loaders shared by routes and screens, so every screen reads the same cache.
import { auth, workspaces } from './api';

export const sessionQuery = { queryKey: ['session'], queryFn: auth.session, staleTime: 60_000 };
export const workspacesQuery = { queryKey: ['workspaces'], queryFn: workspaces.list };
