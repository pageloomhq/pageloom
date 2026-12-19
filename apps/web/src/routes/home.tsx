import { Badge, Button, Card, CardDescription, CardHeader, CardTitle } from '@pageloom/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { getSession } from '../lib/api';

/** The start screen until the dashboard (4.2): who is signed in, and where to go. */
export function HomePage() {
  const session = useQuery({ queryKey: ['session'], queryFn: getSession, retry: false });
  return (
    <div className="mx-auto grid max-w-3xl gap-4 p-6">
      <h1 className="text-2xl font-semibold">Welcome to Pageloom Studio</h1>
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle>Account</CardTitle>
            {session.isPending ? (
              <Badge>Checking</Badge>
            ) : session.data ? (
              <Badge variant="success">Signed in</Badge>
            ) : (
              <Badge variant="outline">
                {session.isError ? 'API not reachable' : 'Not signed in'}
              </Badge>
            )}
          </div>
          <CardDescription>
            {session.data
              ? `${session.data.user.name} (${session.data.user.email})`
              : 'Templates, keys and usage arrive with the dashboard.'}
          </CardDescription>
        </CardHeader>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Engine preview</CardTitle>
          <CardDescription>
            A 10-page sample laid out by the same engine as the PDF, in a Web Worker.
          </CardDescription>
        </CardHeader>
        <div>
          <Button asChild>
            <Link to="/preview">Open the preview</Link>
          </Button>
        </div>
      </Card>
    </div>
  );
}
