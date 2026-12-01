# Adding alumni in bulk (prototype)

Creates real accounts that can log in (email already confirmed), with profile, private location, and a registration row.

## One time
SQL Editor > New query > paste `supabase/migrations/20260101000200_bulk_import.sql` > Run.

## Each import
1. Table Editor > `alumni_import` > **Insert** > **Import data from CSV**. Use `supabase/seed/alumni_import_template.csv` as the format.
2. SQL Editor, run: `select public.run_alumni_import();`
3. Look at results: `select email, processed, result from public.alumni_import order by id;`
   Fix any `ERROR` rows (edit the row in Table Editor) and run step 2 again. Done rows are skipped.
4. When finished, clear the staging table: `delete from public.alumni_import;`

## Columns
email, full_name, temp_password (8+ chars; leave blank to auto-generate, shown in `result`), registration_number (4+ chars, unique),
department, joining_year, graduation_year, organisation, designation, domain, skills (separate with ;), interests (separate with ;),
city, country, bio, show_city (true/false), status (verified by default; or pending, under_review, action_required, rejected).

People can then sign in at the normal Sign in page with their email and temp password.
