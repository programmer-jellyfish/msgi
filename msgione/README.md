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
| 6 | Chapters, events, mentorship, opportunities, contributions, notifications and admin content tools | **Built; apply Stage 6 migration and test** |
| 7 | Storage uploads, Web Push notifications, Edge Functions | **Built; configure VAPID secrets and deploy function** |
| 8 | Vercel deploy, Median.co checks, SETUP_GUIDE | Pending |

Some overview, places and official alumni-record administration remain prototype/deferred; Stages 2, 4, 5, 6 and 7 have live Supabase integrations.

Before Stage 5 live testing, apply the new files in `supabase/migrations/` in timestamp order, including `20261202000000_stage5_reliability.sql`. It adds live connection updates and tightens nested-comment validation.

For security assurance changes, also apply `20261202000100_security_assurance.sql`. Its admin MFA/AAL2 enforcement and chapter-resource policy are required in the live database. `vercel.json` adds CSP and anti-framing headers; these take effect on Vercel deployments.

Stage 6 adds `20261202000200_stage6.sql`. Apply it after the security-assurance migration. It makes event registration capacity-safe, restricts mentorship status changes to a server-validated RPC, limits chapter member lists to members while exposing aggregate counts, and honors notification preferences. Verify with `supabase/tests/stage6.sql` after applying the schema and migrations to a local Postgres test database.

Stage 7 adds `20261202000300_stage7.sql`, Web Push support, avatar uploads, chapter-resource uploads, and the `push-dispatch` Edge Function. Apply it after Stage 6. Generate a VAPID key pair, set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` as Supabase Edge Function secrets, and replace `vapidPublicKey` in `public/config.js` with the public key. Deploy `supabase/functions/push-dispatch` and invoke it only from an AAL2 administrator session or an authenticated trusted server workflow.

## Privacy model (enforced in the database)
- Other users and admins can never read `profile_private` (mobile, postcode, exact location), `user_preferences`, saved items or push subscriptions.
- No policy gives admins access to `messages`, `conversations` or `conversation_members`. Reporting copies only the reported message into `reports.content_snapshot`.
- Admins act on posts, comments, messages and chapters only via `resolve_report()`, which touches just the reported item.
- Admins see academic data for verification (`admin_verification_queue`), members-visible profiles (`directory`), official content, and aggregate stats (small groups suppressed).
- Admin accounts exist only as rows in `admins`, added through the SQL editor. Nothing in the API can write to it.
- Admin database access requires Supabase Auth AAL2. Admins must enroll a TOTP authenticator on first sign-in; database RLS/RPC checks reject admin access at AAL1.
- Chapter-resource storage reads require a matching `chapter_resources` record and membership in its chapter.

## Run the tests (local Postgres 16 + PostGIS)
`supabase/tests/stub.sql` fakes Supabase's `auth`/`storage`; then run the migration and `privacy.sql`. It prints `ALL PRIVACY TESTS PASSED`.
