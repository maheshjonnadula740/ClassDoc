import { listSectionBranding, listSections } from '@classhub/api';
import { APP_NAME } from '@classhub/shared';
import { BrandingManager } from '../../../components/admin/branding-manager';
import { SignOutButton } from '../../../components/auth/sign-out-button';
import { ADMIN_NAV_ITEMS, WorkspaceNav } from '../../../components/layout/workspace-nav';
import { requireActorRole } from '../../../lib/server/auth';
import { createSupabaseServerClient } from '../../../lib/supabase/server';

export default async function AdminBrandingPage() {
  await requireActorRole(['main_admin']);
  const supabase = await createSupabaseServerClient();

  const [sections, branding] = await Promise.all([
    listSections(supabase),
    listSectionBranding(supabase),
  ]);

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">
            {APP_NAME} · Main Admin
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">Section Branding</h1>
        </div>
        <SignOutButton />
      </header>

      <WorkspaceNav items={ADMIN_NAV_ITEMS} currentPath="/admin/branding" />

      <BrandingManager
        sections={sections.ok ? sections.data : []}
        initialBranding={branding.ok ? branding.data : []}
      />
    </main>
  );
}
