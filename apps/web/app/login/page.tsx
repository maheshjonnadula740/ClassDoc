import { redirect } from 'next/navigation';
import { APP_NAME, sectionSlugSchema } from '@classhub/shared';
import { LoginForm } from '../../components/auth/login-form';
import { sanitizeRedirectPath } from '../../lib/auth/routing';
import { getActorDefaultPath, getCurrentActor } from '../../lib/server/auth';
import { createSupabaseServerClient } from '../../lib/supabase/server';

interface PublicSectionBranding {
  section_id: string;
  section_name: string;
  section_slug: string;
  accent_color: string | null;
  welcome_message: string | null;
  banner_path: string | null;
  logo_path: string | null;
}

interface LoginPageProps {
  searchParams: Promise<{ next?: string; section?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const safeNext = sanitizeRedirectPath(params.next);

  const actor = await getCurrentActor();
  if (actor) {
    if (actor.isActive && safeNext) {
      redirect(safeNext);
    }
    redirect(getActorDefaultPath(actor));
  }

  let branding: PublicSectionBranding | null = null;
  const parsedSlug = sectionSlugSchema.safeParse(params.section?.toLowerCase());
  if (parsedSlug.success) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase.rpc('get_public_section_branding', {
        p_slug: parsedSlug.data,
      });
      const row = (Array.isArray(data) ? data[0] : data) as PublicSectionBranding | undefined;
      if (row?.section_id) {
        branding = row;
      }
    } catch {
      // Fail gracefully when branding RPC is unavailable or returns no row
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-6 shadow-sm">
        <div className="mb-6 space-y-1.5">
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">{APP_NAME}</p>
          <h1 className="text-2xl font-semibold tracking-tight">
            {branding ? branding.section_name : 'Sign in'}
          </h1>
          {branding?.welcome_message ? (
            <p className="text-sm text-neutral-300">{branding.welcome_message}</p>
          ) : (
            <p className="text-sm text-neutral-400">Access your section workspace.</p>
          )}
        </div>

        <LoginForm nextPath={safeNext} />
      </div>
    </main>
  );
}
