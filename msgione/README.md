# MSGI One – Alumni Platform

Static HTML/CSS/vanilla-JS frontend (`public/`) on Vercel, backed by Supabase (Postgres, PostGIS, Auth, Realtime, Storage, Edge Functions).

## Status
| Stage | Scope | State |
|---|---|---|
| 1 | Database, RLS, privacy RPCs, storage, realtime | **Done and tested** (`supabase/migrations`, `supabase/tests`) |
| 2 | Auth and 7-step registration wired to Supabase | **Built; needs your dashboard setup** (`SETUP_STAGE2.md`) |
| 3 | Admin verification queue | **Deferred** until the college provides official alumni records (mobile OTP also deferred) |
| 4 | Profile, directory, connections | **Built** (`public/app-data.js`) |
| 5 | Community, messaging, comments, connections | **Built; apply latest Stage 5 migrations and verify with two alumni accounts** |
| 6 | Chapters, events, mentorship, opportunities, contributions, notifications | Next |
| 7 | Storage uploads, in-app and Web Push notifications, Edge Functions | Pending |
| 8 | Vercel deploy, Median.co checks, SETUP_GUIDE | Pending |

Some modules in `public/index.html` remain prototype-only; Stages 2, 4 and 5 are wired to Supabase.

Before Stage 5 live testing, apply the new files in `supabase/migrations/` in timestamp order, including `20261202000000_stage5_reliability.sql`. It adds live connection updates and tightens nested-comment validation.

## Privacy model (enforced in the database)
- Other users and admins can never read `profile_private` (mobile, postcode, exact location), `user_preferences`, saved items or push subscriptions.
- No policy gives admins access to `messages`, `conversations` or `conversation_members`. Reporting copies only the reported message into `reports.content_snapshot`.
- Admins act on posts, comments, messages and chapters only via `resolve_report()`, which touches just the reported item.
- Admins see academic data for verification (`admin_verification_queue`), members-visible profiles (`directory`), official content, and aggregate stats (small groups suppressed).
- Admin accounts exist only as rows in `admins`, added through the SQL editor. Nothing in the API can write to it.

## Run the tests (local Postgres 16 + PostGIS)
`supabase/tests/stub.sql` fakes Supabase's `auth`/`storage`; then run the migration and `privacy.sql`. It prints `ALL PRIVACY TESTS PASSED`.
