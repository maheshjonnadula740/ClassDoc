# LearnSpark — Online Courses Dashboard (`courses/`)

Responsive Next.js (App Router) + TypeScript + Tailwind CSS v4 web application inspired by the playful "Education Website Courses" concept.

## Run locally

```bash
cd courses
npm install
npm run dev
```

Open http://localhost:3040

## Pages
- **`/` — Student Dashboard:** Continue Learning cards with progress bars & enrolled avatar stacks, Upcoming Lessons table with status pills, and Recommended for You with category filter pills.
- **`/courses/[slug]` — Course & Lesson Player:** Embedded video player, lesson switcher sidebar with `localStorage`-persisted completion checkboxes, live progress recalculation, and tabbed Overview / Text Materials / Resources panel.

## Swapping to Supabase / PostgreSQL later
All mock seed data lives exclusively in `src/lib/data.ts`, and types live in `src/lib/types.ts`. Replace those helpers with your Supabase or Postgres queries without touching any UI component.
