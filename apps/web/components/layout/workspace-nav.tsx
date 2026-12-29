import Link from 'next/link';

export interface NavItem {
  href: string;
  label: string;
}

export const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  { href: '/admin', label: 'Overview & Users' },
  { href: '/admin/academics', label: 'Academics' },
  { href: '/admin/branding', label: 'Branding' },
  { href: '/admin/announcements', label: 'Global Announcements' },
];

export const FACULTY_NAV_ITEMS: readonly NavItem[] = [
  { href: '/faculty', label: 'My Courses' },
  { href: '/faculty/announcements', label: 'Section Announcements' },
];

export const STUDENT_NAV_ITEMS: readonly NavItem[] = [
  { href: '/student', label: 'Overview' },
  { href: '/student/subjects', label: 'Subjects & Materials' },
  { href: '/student/announcements', label: 'Announcements' },
];

export function WorkspaceNav({ items, currentPath }: { items: readonly NavItem[]; currentPath: string }) {
  return (
    <nav aria-label="Workspace navigation" className="flex flex-wrap gap-2 border-b border-neutral-800 pb-3">
      {items.map((item) => {
        const active = currentPath === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
              active
                ? 'bg-neutral-100 text-neutral-950'
                : 'border border-neutral-800 bg-neutral-900/60 text-neutral-300 hover:bg-neutral-800 hover:text-neutral-100'
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
