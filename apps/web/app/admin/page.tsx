import { APP_NAME } from '@classhub/shared';
import { AdminProvisionForms } from '../../components/admin/admin-forms';
import { SignOutButton } from '../../components/auth/sign-out-button';
import { ADMIN_NAV_ITEMS, WorkspaceNav } from '../../components/layout/workspace-nav';
import { requireActorRole } from '../../lib/server/auth';

export default async function AdminWorkspacePage() {
  const actor = await requireActorRole(['main_admin']);

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">
            {APP_NAME} · Main Admin
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">
            {actor.displayName ?? actor.email ?? 'Administrator'}
          </h1>
          <p className="text-xs text-neutral-400">
            Roles: {actor.roles.map((r) => r.role).join(', ')}
          </p>
        </div>
        <SignOutButton />
      </header>

      <WorkspaceNav items={ADMIN_NAV_ITEMS} currentPath="/admin" />

      <AdminProvisionForms />
    </main>
  );
}
