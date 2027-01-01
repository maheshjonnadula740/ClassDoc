# ClassHub — Architecture Context (`docs/context.md`)

**Authoritative Source of Truth:** `docs/architecture.md` + `docs/ARCHITECTURE_V1.md`

## Resolved Decisions (from `/grill-me`)
1. **Primary Student Verification Channel:** `@vvitu.ac.in` email/password via Supabase Auth (roll number extracted from local-part; email verification temporarily off during dev).
2. **Grading Defaults:** Points scale (`0..max_marks`).
3. **Cross-Subdomain Cookie Sharing:** Single domain first (section resolved from DB after login); `a/b/c` subdomains optional later.
4. **Faculty Mobile Scope:** Deferred until Android (Expo) phase.
5. **Active Storage:** Supabase Storage (`materials` public 25 MB, `submissions` private 20 MB, `section-branding` public 2 MB read-only).
6. **Active Primary DB:** TiDB Cloud Starter (`classhub-dev`, v8.5.3, TLS required) for core academic data + Supabase Auth (`classhub`, `hjzznwahrasmcswtrejs`).

## Composite Foreign Key Guarantees
- `student_section_enrollments (section_id, academic_term_id)` → `sections (id, academic_term_id)`
- `allowed_roll_numbers (section_id, academic_term_id)` → `sections (id, academic_term_id)`
- `subject_offerings (section_id, academic_term_id)` → `sections (id, academic_term_id)`
- `faculty_subject_assignments (subject_id, section_id, academic_term_id)` → `subject_offerings (subject_id, section_id, academic_term_id)`
- `timetable_versions (section_id, academic_term_id)` → `sections (id, academic_term_id)`
- `material_section_targets` → `materials` & `subject_offerings` (term + offering consistency)
- `announcement_section_targets` → `announcements` & `sections` (term consistency)
- `assignment_section_targets` → `assignments` & `subject_offerings` (term + offering consistency)
- `submissions (assignment_id, section_id)` → `assignment_section_targets (assignment_id, section_id)`
- `submission_answers` → `submissions (id, assignment_id)` & `assignment_questions (id, assignment_id)`

## Public `section-branding` Bucket Rules
- `public = true` for known-URL downloads (`/storage/v1/object/public/section-branding/...`).
- **No** `anon` `SELECT` policy on `storage.objects` (anonymous listing denied).
- Writes/deletes require `authenticated` with `current_user_rank() >= 20` (CR Admin for own section or Main Admin).
- Pre-login branding fetched only via `public.get_public_section_branding(p_slug)` (`p_slug IN ('a','b','c')`, 7 public fields only).
