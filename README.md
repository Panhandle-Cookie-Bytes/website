# Robotics Quizzes

A FIRST Robotics learning platform built with React, TypeScript, Vite, and Supabase. Phases 1–9 provide authentication and privacy-aware profiles, team spaces and role-based membership, quiz authoring and practice, and a personalized dashboard. Phase 10 adds live games, Phase 11 adds privacy-controlled leaderboards, Phase 12 adds verified achievements, Phase 13 adds quiz management, Phase 14 adds public profiles with configurable statistics and team-affiliation sharing, Phase 15 adds account settings and safe account deletion, Phase 16 audits database indexes and RLS coverage, Phase 17 adds platform administration and moderation, Phase 18 improves responsive live-game layouts and adds install metadata, Phase 19 adds configurable seasons and protected question citations, Phase 20 lazy-loads page routes, and Phase 21 adds focused automated validation plus deployment checks.

## Stack and theme

- React, TypeScript, Vite, and React Router
- Supabase Auth, PostgreSQL, Row Level Security, and private Storage for profile images
- Existing palette: `#013132`, `#1C2541`, `#5BC0BE`, `#3A506B`, and `#FFFFFF`
- DM Sans and Space Grotesk typography

## Run locally

1. Install Node.js LTS (Node 20 or newer) and npm.
2. Install dependencies:
   ```sh
   npm install
   ```
3. Copy `.env.example` to `.env.local` and add your Supabase project URL and publishable (or legacy anon) key:
   ```env
   VITE_SUPABASE_URL=https://your-project-id.supabase.co
   VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key
   ```
   Use the base project URL, without `/rest/v1/`. Never put a `service_role` or secret key in this frontend.
4. Start the development server:
   ```sh
   npm run dev
   ```

Without these environment variables, the public homepage shell and About Us page remain available; Supabase-backed quiz discovery and account actions show a configuration error. The app does not create simulated accounts, teams, quizzes, or members.

## Set up Supabase

### 1. Apply the database migrations in order

In the Supabase project, open **SQL Editor** and run these files in order:

1. [`supabase/migrations/20261109000000_phase1_foundation.sql`](./supabase/migrations/20261109000000_phase1_foundation.sql) — creates or upgrades profiles, the Auth profile trigger, profile RLS, and private avatar storage.
2. [`supabase/migrations/20261112000000_phase2_teams.sql`](./supabase/migrations/20261112000000_phase2_teams.sql) — creates teams, memberships, invitations, team roles, secure invite functions, and team RLS. Enforces up to **15 students and 4 coaches** per team.
3. [`supabase/migrations/20261112190000_phase3_quizzes.sql`](./supabase/migrations/20261112190000_phase3_quizzes.sql) — creates quizzes, multiple-choice questions, team assignments, attempts, scoring, and protected quiz RPCs.
4. [`supabase/migrations/20261116000000_phase4_homepage.sql`](./supabase/migrations/20261116000000_phase4_homepage.sql) — enables anonymous read-only access to published public quiz metadata and adds protected dashboard statistics/activity functions.
5. [`supabase/migrations/20261116010000_phase5_live_games.sql`](./supabase/migrations/20261116010000_phase5_live_games.sql) — creates live game rooms, secure join codes, server-side question snapshots and scoring, protected game RPCs, and adds safe room state to Supabase Realtime.
6. [`supabase/migrations/20261117000000_phase6_team_management.sql`](./supabase/migrations/20261117000000_phase6_team_management.sql) — adds team quiz-creation settings, team dashboard statistics/activity/leaderboard RPCs, private team-logo storage, and migrates live-game join codes to 8 characters.
7. [`supabase/migrations/20261119000000_phase7_quiz_explorer.sql`](./supabase/migrations/20261119000000_phase7_quiz_explorer.sql) — adds quiz difficulty and preview settings, public explorer/detail/preview RPCs, category normalization, favorites, and ratings.
8. [`supabase/migrations/20261120000000_phase8_quiz_creation.sql`](./supabase/migrations/20261120000000_phase8_quiz_creation.sql) — adds team-only visibility, quiz settings and tags, rich question types, private quiz-image storage, historical attempt snapshots, and 8-character team invitations with lookup throttling.
9. [`supabase/migrations/20261130000000_phase9_practice_mode.sql`](./supabase/migrations/20261130000000_phase9_practice_mode.sql) — adds ordered server-validated answer submission, final scoring, and server-calculated attempt summaries.
10. [`supabase/migrations/20261203000000_fix_quiz_detail_estimated_time.sql`](./supabase/migrations/20261203000000_fix_quiz_detail_estimated_time.sql) — fixes quiz details failing to load because PostgreSQL's `greatest` expression was incorrectly schema-qualified.
11. [`supabase/migrations/20261203165200_live_game_clock_sync.sql`](./supabase/migrations/20261203165200_live_game_clock_sync.sql) — provides the server clock in live-game snapshots so answer timers stay synchronized with server-side answer deadlines.
12. [`supabase/migrations/20261203174500_phase10_live_game_mode.sql`](./supabase/migrations/20261203174500_phase10_live_game_mode.sql) — upgrades live games with six-character PINs, guest joining, configurable timers and scoring, safe per-question results, host controls, and reconnect support.
13. [`supabase/migrations/20261203181300_live_game_finish_when_all_answered.sql`](./supabase/migrations/20261203181300_live_game_finish_when_all_answered.sql) — closes the question and reveals results immediately after all active players have answered.
14. [`supabase/migrations/20261203181600_global_quiz_creation_and_unified_team_coaches.sql`](./supabase/migrations/20261203181600_global_quiz_creation_and_unified_team_coaches.sql) — lets all registered users create quizzes, removes the team quiz-creation setting, and merges administrators into the coach role with a shared four-coach cap.
15. [`supabase/migrations/20261203183500_live_game_multi_select.sql`](./supabase/migrations/20261203183500_live_game_multi_select.sql) — adds secure select-all-that-apply scoring and results to live games.
16. [`supabase/migrations/20261204014000_live_game_scoring_and_usernames.sql`](./supabase/migrations/20261204014000_live_game_scoring_and_usernames.sql) — adds quiz-configured, speed-weighted live-game points, hides submitted answers until results, and allows common special characters in usernames.
17. [`supabase/migrations/20261210160000_phase11_leaderboards.sql`](./supabase/migrations/20261210160000_phase11_leaderboards.sql) — adds privacy-controlled public player and quiz leaderboards, private team member rankings, and aggregate public team competitions.
18. [`supabase/migrations/20261210170000_phase12_achievements.sql`](./supabase/migrations/20261210170000_phase12_achievements.sql) — stores achievement progress, awards milestones from verified quiz/live-game events, backfills only achievements supported by existing activity, and adds privacy-safe profile RPCs.
19. [`supabase/migrations/20261211120000_phase13_my_quizzes.sql`](./supabase/migrations/20261211120000_phase13_my_quizzes.sql) — adds protected quiz management RPCs for favorites, duplication, publishing, statistics, and deletion, preserving historical attempts and image access.
20. [`supabase/migrations/20261211130000_phase14_user_profile.sql`](./supabase/migrations/20261211130000_phase14_user_profile.sql) — adds opt-in controls for public profile statistics and team affiliations, plus privacy-checked RPCs for public profiles, public quiz activity, and public team affiliations.
21. [`supabase/migrations/20261211140000_phase15_settings.sql`](./supabase/migrations/20261211140000_phase15_settings.sql) — stores notification preferences and adds privacy-safe account anonymization, quiz succession, and deletion safeguards.
22. [`supabase/migrations/20261212120000_phase16_database_architecture.sql`](./supabase/migrations/20261212120000_phase16_database_architecture.sql) — adds indexes for common foreign-key lookups and fails if RLS is disabled on any application table.
23. [`supabase/migrations/20261213120000_phase17_admin_moderation.sql`](./supabase/migrations/20261213120000_phase17_admin_moderation.sql) — adds a separate platform-administrator registry, private quiz reports, audit tables, protected moderation functions, and safeguards against republishing removed quizzes.
24. [`supabase/migrations/20261214120000_phase19_seasonal_content.sql`](./supabase/migrations/20261214120000_phase19_seasonal_content.sql) — adds optional creator-entered seasons and question source references, protected RPC access with RLS and HTTPS validation, and preserves season/citation data when duplicating quizzes.
25. [`supabase/migrations/20261215100000_phase20_scoring_assignment_moderation.sql`](./supabase/migrations/20261215100000_phase20_scoring_assignment_moderation.sql) — adds 1,000/2,000/no-points quiz scoring, per-question live timers and host skipping, an eight-team account limit, student/coach team-owner classification, approved student quiz assignments and stats, individual assignment access, and heuristic public-quiz content screening.
26. [`supabase/migrations/20261216100000_assignment_email_queue.sql`](./supabase/migrations/20261216100000_assignment_email_queue.sql) — adds private delivery tracking fields for the Google Apps Script assignment-email queue and marks pre-existing assignments as already handled.
27. [`supabase/migrations/20261216110000_team_column_select_permissions.sql`](./supabase/migrations/20261216110000_team_column_select_permissions.sql) — grants authenticated team members column-level read access to the Phase 20 owner-role and assignment-approval fields; existing row-level security still applies.
28. [`supabase/migrations/20261216120000_quiz_point_value_adapter_fix.sql`](./supabase/migrations/20261216120000_quiz_point_value_adapter_fix.sql) — repairs quiz question saves on databases where Phase 20 is already applied by adapting 1,000-point values for the legacy replacement function.
29. [`supabase/migrations/20261216130000_delete_quiz_live_game_guard.sql`](./supabase/migrations/20261216130000_delete_quiz_live_game_guard.sql) — reports a clear reason when a quiz cannot be deleted because live-game history still references it.
30. [`supabase/migrations/20261216140000_quiz_delete_history_cleanup.sql`](./supabase/migrations/20261216140000_quiz_delete_history_cleanup.sql) — allows quiz creators to delete a quiz and its quiz attempts, team assignments, live games, and associated results together.
31. [`supabase/migrations/20261216150000_public_quiz_phone_number_precision.sql`](./supabase/migrations/20261216150000_public_quiz_phone_number_precision.sql) — corrects phone-number screening to require ten digits and includes regression checks for false positives.
32. [`supabase/migrations/20261216160000_assign_quiz_to_all_students.sql`](./supabase/migrations/20261216160000_assign_quiz_to_all_students.sql) — adds a bulk team assignment option that creates individual assignments for all non-coach members, including an owner whose role is student.
33. [`supabase/migrations/20261216170000_live_game_results_at_timer_end.sql`](./supabase/migrations/20261216170000_live_game_results_at_timer_end.sql) — reveals a live-game question's results when its timer expires, including in manually advanced games.

If earlier migrations have already been applied, run only the migrations you have not applied yet. Do not skip Phase 2; Phase 3 and Phase 4 depend on its team tables and access helpers.

If Phase 20 has already been applied and saving a quiz fails, run the quiz point-value adapter fix migration above in the Supabase SQL Editor. Editing or rerunning the historical Phase 20 migration will not update an already-applied database.

To delete quizzes together with their attempt history, team assignments, and live-game results, apply the quiz deletion history cleanup migration above. It replaces the earlier live-game deletion guard.

Before applying Phase 20, check for accounts already over the new limit:

```sql
select user_id, count(*) as team_count
from public.team_members
group by user_id
having count(*) > 8;
```

The migration intentionally stops rather than deleting existing memberships if this query returns rows. Remove excess memberships deliberately in the SQL Editor, then rerun the migration.

It also stops if an existing public quiz fails the new text screen. Unpublish it or remove the flagged text, then rerun the migration; existing team/private quizzes are not blocked by that screen.

### Public-quiz screening rules

The current blocked patterns are implemented in `public.quiz_public_text_is_safe(text)` in [`supabase/migrations/20261215100000_phase20_scoring_assignment_moderation.sql`](./supabase/migrations/20261215100000_phase20_scoring_assignment_moderation.sql). It checks email addresses, phone-like number sequences, street addresses, and a hard-coded profanity/insult list: `fuck`, `fucking`, `shit`, `bullshit`, `bitch`, `asshole`, `bastard`, `cunt`, `dickhead`, `idiot`/`idiots`, `stupid`, `moron`/`morons`, `loser`/`losers`, `dumbass`, `crap`, `damn`, `jerk`, `wtf`, and “shut up”. There is not currently an in-site editor for these rules. To change the rules on an already-migrated project, add a new SQL migration that replaces this function; editing the historical Phase 20 file alone does not update the database.

To find which individual field is being rejected, run this in the Supabase SQL Editor and replace the quiz UUID:

```sql
with quiz as (
    select * from public.quizzes
    where id = '0385d69b-4542-45fb-920f-a9e30a6d34fa'::uuid
),
fields as (
    select 'quiz title'::text as field, title as content from quiz
    union all select 'description', description from quiz
    union all select 'season', competition_season from quiz
    union all select 'tag', unnest(tags) from quiz
    union all
    select 'combined quiz metadata', concat_ws(' ', title, description, competition_season, array_to_string(tags, ' '))
    from quiz
    union all
    select 'question prompt', question.prompt
    from public.quiz_questions question join quiz on quiz.id = question.quiz_id
    union all
    select 'question explanation', question.explanation
    from public.quiz_questions question join quiz on quiz.id = question.quiz_id
    union all
    select 'answer option', options.option_text
    from public.quiz_questions question
    join quiz on quiz.id = question.quiz_id
    cross join lateral unnest(question.options) as options(option_text)
    union all
    select 'combined question content', concat_ws(' ', question.prompt, question.explanation, array_to_string(question.options, ' '))
    from public.quiz_questions question
    join quiz on quiz.id = question.quiz_id
    union all
    select 'source title', source.source_title
    from public.quiz_question_sources source
    join public.quiz_questions question on question.id = source.question_id
    join quiz on quiz.id = question.quiz_id
    union all
    select 'source section', source.section_reference
    from public.quiz_question_sources source
    join public.quiz_questions question on question.id = source.question_id
    join quiz on quiz.id = question.quiz_id
    union all
    select 'source page', source.page_reference
    from public.quiz_question_sources source
    join public.quiz_questions question on question.id = source.question_id
    join quiz on quiz.id = question.quiz_id
    union all
    select 'source URL', source.source_url
    from public.quiz_question_sources source
    join public.quiz_questions question on question.id = source.question_id
    join quiz on quiz.id = question.quiz_id
    union all
    select 'combined question source', concat_ws(' ', source.source_title, source.section_reference, source.page_reference, source.source_url)
    from public.quiz_question_sources source
    join public.quiz_questions question on question.id = source.question_id
    join quiz on quiz.id = question.quiz_id
)
select field, content
from fields
where content is not null
    and not public.quiz_public_text_is_safe(content);
```

### Database architecture

The existing schema is kept as the single source of truth; Phase 16 does not create duplicate tables or copy production data into a second model. Its table names map to the requested concepts as follows:

- Teams, memberships, invitations, quizzes, attempts, favorites, and ratings use `teams`, `team_members`, `team_invitations`, `quizzes`, `quiz_attempts`, `quiz_favorites`, and `quiz_ratings`.
- Quiz questions use `quiz_questions`. Their ordered choices and correct-choice indexes are stored together as arrays; `quiz_attempt_questions` preserves immutable question snapshots for completed attempts.
- Attempt responses use `quiz_attempt_answers`; live sessions use `live_games`, with join codes isolated in `live_game_secrets`, and participants/responses stored in `live_game_players` and `live_game_answers`.
- Achievement catalog and user progress use `achievement_definitions` and `user_achievement_progress`.
- Team privacy and quiz publication are represented by `visibility` and `status` rather than duplicate `privacy` and `published` columns. Membership and response tables use composite keys where they prevent duplicate relationships or submissions.

Phase 16 verified RLS on the 22 application tables that existed at that point and added indexes for common lookups. Phase 17 adds five platform-administration, report, and audit tables; RLS is enabled on all five, with protected `SECURITY DEFINER` RPCs performing validated access and writes. The `Database` type in `src/types/database.ts` includes the application tables and their public foreign-key relationships; app-facing result types remain alongside it. When a linked Supabase project is available, compare it with `supabase gen types typescript --linked --schema public` before publishing schema changes.

Phase 19 stores season labels as creator-entered text rather than baking a competition year into the schema. Creators can attach up to five source references per question; source links must use HTTPS. The reference table has RLS enabled and no client table grants: protected RPCs check quiz editing or published-quiz access before writing or returning citations. Citations are supplied by creators and are not independently verified. FIRST program topic suggestions are editable tags, not official rules or generated quiz answers.

Platform-administrator access is stored separately from profiles and team roles. After applying Phase 17, a project owner must grant the first administrator directly in the Supabase SQL Editor:

```sql
insert into public.platform_administrators (user_id, granted_by, grant_reason)
values (
  '<administrator-profile-uuid>'::uuid,
  '<grantor-profile-uuid>'::uuid,
  'Initial platform administrator designation'
);
```

Both UUIDs must belong to existing profiles. Authenticated users have no table write privileges, so they cannot grant this role to themselves. Remove access through the SQL Editor by deleting that administrator's registry row. Deploy account suspension separately with `supabase functions deploy moderate-account`; the function uses Supabase's server-side service-role secret and writes an audit outcome. Never add the service-role key to Cloudflare or any `VITE_` variable.

### 2. Configure Supabase Auth URLs and providers

In **Authentication → URL Configuration**:

- Set **Site URL** to `https://website-6r2.pages.dev`.
- Add allowed redirect URLs `http://localhost:5173/**` and `https://website-6r2.pages.dev/**`.
- If you add a custom domain later, also add `https://your-domain.example/**`.

In **Authentication → Providers**, enable email/password and email confirmations. To use Google or GitHub, enable each provider and configure its OAuth credentials. In the Google/GitHub developer console, use the Supabase callback URL shown in provider settings (`https://<project-ref>.supabase.co/auth/v1/callback`). Users return to `/auth/callback` after authentication.

Email/password registration requires entering the same password twice. Password fields on sign-in, registration, reset, and account security screens include an eye control that reveals the password only while pressed.

Deploy the account-deletion Edge Function with `supabase functions deploy delete-account`. Keep `SUPABASE_SERVICE_ROLE_KEY` available only to trusted server-side code; never add it to frontend environment variables.

Assignment notifications use Google Apps Script and the Google account that owns the script; no Resend account or Supabase CLI is needed. After applying the assignment-email queue migration above:

1. Open [script.google.com](https://script.google.com), create a project, and paste in [`google-apps-script/assignment-email.gs`](./google-apps-script/assignment-email.gs).
2. In **Project Settings → Script Properties**, add `SUPABASE_URL` (your project URL), `SUPABASE_SERVICE_ROLE_KEY` (from Supabase **Project Settings → API Keys**), and `SITE_URL` (your deployed website origin, for example `https://website-6r2.pages.dev`). Optionally set `EMAIL_SENDER_NAME`.
3. In the Apps Script editor, select and run `installQuizAssignmentEmailTrigger` once. Approve the Google account permissions; the script then checks the assignment queue every five minutes and sends email from that Google account.
4. Create a test assignment and check **Executions** in Apps Script if the recipient does not receive a message. Failed messages are retried after 15 minutes. Existing assignments are marked handled by the queue migration and are not emailed retroactively.

The service-role key gives broad database access. Store it only in Script Properties, secure the Google account with two-step verification, and do not share the Apps Script project with untrusted editors (project editors can access its properties). Google Mail sending quotas apply. Public-quiz checks use database heuristics for common contact details, addresses, profanity, and insults; they are not comprehensive moderation and do not replace user reports or administrator review.

Enable **Anonymous Sign-Ins** in Supabase Auth so guests can join a live room without a permanent account. Guest sessions are still authenticated Supabase sessions, which lets the database associate answers with a player and restore the player after a refresh. Guests can connect Google or GitHub from the final leaderboard; OAuth providers must be enabled and the site callback URL must be allowed.

### 3. Configure the app’s environment variables

Use the same two public client settings locally and at deployment:

- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_ANON_KEY` — Supabase publishable key (or legacy anon key)

The key is intended for browser use; Row Level Security protects the data. Do not add a service-role key.

## Set up and deploy on Cloudflare

This repository is configured for the **Cloudflare Workers Builds** workflow:

1. Connect the GitHub repository to a Cloudflare Worker using Workers Builds.
2. Set the build command to `npm run build` and deploy command to `npm run deploy`.
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as build environment variables for Preview and Production.
4. Deploy. The site URL is `https://website-6r2.pages.dev`.

[`wrangler.jsonc`](./wrangler.jsonc) publishes `dist/` as static assets with a React Router single-page-app fallback. Do not add a catch-all `/* /index.html 200` redirect; Wrangler may reject it as an infinite loop. Vite variables are compiled at build time.

For a separate **Cloudflare Pages** project connected directly to Git, use `npm run build` as the build command, `dist` as the output directory, and no deploy command. Choose either Pages or Workers Builds.

The repository's `wrangler.jsonc` is for Workers Builds. A Cloudflare Pages log may warn that this file does not contain `pages_build_output_dir` and skip it; that warning is nonfatal when Pages is configured with `dist` as its output directory. The TypeScript check in `npm run build` must still pass before the build can deploy.

For a local production deploy:

```sh
npm run build
npm run deploy
```

The app publishes a web manifest and references the existing brand image for install metadata. It does not register a service worker, provide offline mode, or claim offline support.

## Pages and capabilities

### Public pages

- `/` — homepage and entry points for teams and quiz practice.
- `/about` — project mission and creator profiles.
- `/explore` — public quiz explorer with search, FIRST program/category/difficulty filters, and sorting.
- `/leaderboards` — global player rankings, team leaderboards, and scores for public quizzes with all-time, monthly, and weekly filters.
- `/settings` — account details, appearance, privacy, notification preferences, sign-out, and account deletion.
- `/users/:username` — public profile, with opt-in quiz statistics, recent public quiz activity, public team affiliations, and eligible achievements.
- `/admin` — platform-administrator-only account, team, public quiz, and report review tools. The role is checked by Supabase and is independent of team roles.

The signed-out homepage includes platform information, public quizzes ranked by completed attempts, and account creation links. The signed-in homepage shows your teams, recent quiz activity, recommendations based on your preferred FIRST program and team assignments, and database-derived completed quiz, score, correct-answer, and streak statistics. Users without activity see empty states instead of fabricated progress. The Phase 4 migration only exposes published public quiz metadata to anonymous visitors; private quizzes, answer keys, and personal dashboard data remain restricted.

Public global and quiz leaderboards include only users who opt in under Settings; the setting is off by default. These boards never expose email addresses or usernames, and show a profile picture only when the user's profile is public. Team member rankings are available only to members of that team. Public team competitions include aggregate results from public quizzes and opted-in participants only, and require at least three eligible participants before a team appears. Time filters use calendar months and weeks (Monday through Sunday).

### Administration and moderation

Only project owners can grant the separate platform-administrator role. Database RPCs verify that role for every administration read and action; team owners and coaches do not receive platform privileges. The administration page provides registered-user, team, published-public-quiz, and report views. Account suspensions and reinstatements go through the `moderate-account` Edge Function, which rejects self-actions and actions against other platform administrators and records an audit result. Users can report another creator's published public quiz for inappropriate content, incorrect answers, copyright concerns, spam, or another issue. Reports are private to administrators and limited to 10 per account in a rolling 24-hour window. Removing a quiz unpublishes and privatizes it, removes active team assignments, retains historical attempts, and blocks republishing until an administrator restores it.

### Public profiles and privacy

Users can make their profile public or private independently of three opt-ins: public leaderboard participation, public quiz statistics/activity, and public team affiliations. All profile data starts private unless the user enables sharing. Public profile pages contain only the display name, profile picture, optional biography/program, and member-since date; the public profile RPC uses an explicit allowlist and does not return email, authentication credentials, or a profile-ID field. Statistics and recent activity are returned only when both the profile is public and the user enables public statistics, and include completed attempts on currently published public quizzes only. Private and team-only quizzes are excluded. Team names/numbers are shown only when the user enables team sharing and the team itself is public; private-team memberships are never revealed. Earned achievements retain the Phase 12 rule and appear only for public profiles whose owner opted into public leaderboards. The user's email and other authentication data are never exposed.

### Settings and account deletion

The Settings page lets users change their display name, username, verified email address, password, public-profile privacy controls, and local light/dark/system appearance. The appearance choices show palette previews: light mode uses the light palette, and dark mode uses the original brand palette. System appearance follows the device preference by default. Notification preferences are stored per account, but notification delivery is not yet enabled. Email changes remain pending until the verification flow completes.

Account deletion requires typing `DELETE`, confirming the action, transferring ownership of every team in Team Settings, and naming an active account to receive any quizzes the user created. The Supabase Edge Function validates the signed-in user and uses the service-role key only server-side. Auth credentials and email are deleted, any legacy email copy in `profiles` is cleared, the profile picture is removed, invitations created by the account are disabled, and retained quiz/game records are anonymized as “Deleted user” with public privacy options turned off. Required quiz-attempt and live-game history remains attached to the anonymized profile; current team memberships, favorites, and achievement progress are removed, while aggregate quiz ratings remain to preserve platform integrity. Quiz ownership is transferred before deletion. The database refuses deletion if team ownership or quiz succession requirements are unmet.

### Achievements

The Profile page shows each achievement's actual progress and earned status. Achievements are awarded by database triggers after a quiz is completed, a quiz is published, a correct live-game answer is submitted, or a team-assigned live game is completed. Existing progress is backfilled only from matching completed attempts, published quizzes, and completed live-game records; the app does not generate sample progress.

Knowledge Seeker counts 10 different completed quizzes. Robotics Expert requires completing an Advanced or Expert quiz for FLL, FTC, or FRC. Game Manual Master requires at least 90% on a quiz in the Game Rules category. Team Player requires answering at least one question in a completed live game using a quiz assigned to one of the player's teams before the game was created. Quick Thinker is earned for a correct timed live-game answer. Public profiles show earned achievements only when the profile is public and the account has opted into public leaderboards; private profile progress remains visible to the account owner.

### Live games

- `/games` — create a room from a published quiz, set question duration, and auto-advance.
- `/games/join` — join with a six-character PIN and display name, with or without a permanent account. A host QR code opens this page with the PIN filled in.
- `/games/:gameId` — manage the lobby, play synchronized questions, view per-question results, and see the final leaderboard.

Hosts must use a registered account and choose a published quiz they can access. Live games accept multiple-choice, true/false, and select-all-that-apply questions; image-based multiple choice remains unsupported. Players may join as guests; a six-character PIN is validated and rate-limited on the server, and display names are unique within each room. Signed-in names prefill the join form once, but players can clear or change them; the name must be nonempty to join. A guest's Supabase anonymous session persists across refreshes and can be linked to Google or GitHub from the completed game's leaderboard. Hosts can remove players, reveal results, show the top-10 leaderboard, start the next question, end the game, and configure automatic progression. Students see their per-question correctness, the correct answer, and points after results are revealed, then their own rank and adjacent players' scores on the leaderboard. When every active player answers, the server ends the question timer and reveals results immediately; otherwise, results are revealed when the configured timer expires. Manual games wait for the host to reveal results, show the leaderboard, and start the next question. Automatic-progression games advance from results to the leaderboard and then continue after five seconds at each stage. The final question ends with the top-five podium instead of an intermediate leaderboard, followed by a scrollable all-player score list. Timers range from 5 to 120 seconds. Correct answers receive time-weighted points up to the per-question value set in the quiz editor; scoring is computed by protected database functions. After submitting, players see their selected choice disabled while other players answer. A player's submitted choice, correct answers, and response counts remain hidden until results are revealed.

Running host game rooms use a distraction-free full-screen view without site navigation or footer; the host’s **End quiz** control ends the game and returns to `/games`.

Double-point questions show a **DOUBLE POINTS!!!** full-screen interstitial for seven seconds before the question. Information slides use a title and description with no answer choices or timer; in live games, students remain on the slide until the host selects **Next**.

Usernames are 3–24 lowercase characters and may include letters, numbers, `@`, `*`, `_`, `.`, and `-`.

The migration adds `live_games` to Supabase Realtime when the standard `supabase_realtime` publication exists. The app also polls while a game is running, so temporary Realtime disconnects do not prevent state recovery. If Anonymous Sign-Ins are disabled, guests cannot join; enable the Supabase Auth setting before deploying this phase.

Live-game and team-invitation codes use the unambiguous alphabet (`A-H`, `J-N`, `P-Z`, and `2-9`). Applying Phase 6 replaces existing live-game codes with 8-character codes; Phase 10 rotates them to six-character PINs. Phase 8 deactivates old 32-character team invitations; team managers must generate fresh 8-character invitation codes. Invitation and live-game PIN lookup are rate-limited on the server.

To add creator information, edit `creators` in [`src/content/about.ts`](./src/content/about.ts). Add an object with `name`, `role`, and `bio`; `link` is optional. Creator information is intentionally kept in one file, and no names or bios are fabricated.

### Teams

- `/teams` — create a team, browse public team spaces, and see your teams.
- `/teams/join` — check and accept an invitation.
- `/teams/:teamId` — team dashboard, roster, and assigned quizzes.
- `/teams/:teamId/settings` — team details, invitations, assignments, ownership transfer, and deletion.

The creator is the team owner. Owners and coaches share the same team-management permissions: they can invite and remove members, manage team roles and settings, change team logos, and assign published quizzes. The owner retains sole authority to transfer ownership or delete the team. Administrators from earlier versions are migrated to coaches; teams allow at most 4 coaches and 15 students (the owner is separate from those caps). Team dashboards show real roster counts, assigned-quiz activity, completion totals, active learners, and a leaderboard; students see their own recent activity, while coaches can review the team’s activity. Team invitations add actual registered users, not demo members.

### Quizzes

- `/explore` — browse published public quizzes, filter by program, category, and difficulty, and sort by popularity, rating, recency, plays, or length.
- `/quizzes` — manage quizzes you created, team quizzes you can access, saved favorites, and drafts.
- `/quizzes/create` — create a quiz with visibility, team, tags, cover art, play settings, and four supported question types.
- `/quizzes/:quizId` — view details and start or repeat a quiz.
- `/quizzes/:quizId/edit` — edit a quiz you created or have team-edit permission for.
- `/quizzes/:quizId/take` — answer one question at a time, receive server-validated feedback, and continue at your own pace.
- `/quizzes/:quizId/results/:attemptId` — see points, percentage correct, right/wrong counts, time spent, and a question-by-question review.

Any registered user can create quizzes, regardless of team membership or role; anonymous live-game guests cannot. Quiz creation is not a team setting. Quizzes support up to 50 questions and 2–6 answer choices per question: multiple choice, true/false, multiple select, and image-based multiple choice. Authors can add images, explanations, point values, optional question time limits, and choose question order with drag and drop. Quiz settings include randomized ordering, attempt limits, explanations, answer visibility, public duplication, and team editing. Drafts are visible to their creator and, when team editing is enabled, authorized team editors. Published quizzes can be private, team-only, or public. Team-only quizzes require a selected team; public quizzes can be discovered by anyone. Quiz content is snapshotted for each attempt, so later edits do not change completed historical reviews. Quiz managers can edit and publish quizzes they own or have team-edit permission for, duplicate editable quizzes or published public quizzes that allow duplication, copy share links, and view aggregate statistics without access to individual learner records. Only creators can delete quizzes; deletion is refused when attempt history or team assignments exist. Unpublishing assigned quizzes is also refused until the assignments are removed.

The public explorer shows only published public quizzes. Quiz cards and details display creator attribution (respecting profile visibility), public associated teams, question count, estimated time, plays, favorites, and community ratings. Signed-in users can save quizzes and rate public quizzes from one to five stars. Correct answers and explanations are never returned by public quiz details or preview functions. Practice answers are checked and scored by protected database functions; client-side code never submits a score.

Correct answers are not readable through the normal quiz/question APIs or sent to the browser before submission. Supabase functions validate submissions and calculate scores; completed result data is only available to the attempt’s owner.

## Test Phase 11

1. Apply the Phase 11 migration after all earlier migrations.
2. With two registered accounts, leave public leaderboard opt-in off for one and on for the other. Complete public quizzes and verify only the opted-in account appears on global and quiz leaderboards.
3. Verify the opt-in profile shows only a display name and permitted public avatar; email addresses and usernames must never appear. Turn opt-in off and confirm the account is removed from public boards.
4. As a team member, check the team member score and completion rankings. As a non-member, verify the team rankings are denied.
5. On public teams, complete public quizzes with at least three opted-in participants and verify aggregate competition rankings; teams with fewer eligible participants should remain hidden.
6. Test all-time, this-month, and this-week filters across global, team, and quiz leaderboards.

## Test Phase 12

1. Apply the Phase 12 migration after Phases 1–11 and open Profile. Confirm all achievement cards begin at actual stored progress, with no fabricated earned badges.
2. Complete a quiz for the first time and then complete a second different quiz. Confirm First Quiz is earned and Knowledge Seeker advances once per different quiz, not for repeat attempts of the same quiz.
3. Finish a quiz with a 100% score; complete an Advanced or Expert FLL/FTC/FRC quiz; and score at least 90% on a Game Rules quiz. Confirm only the corresponding achievements unlock.
4. Publish a quiz and answer a timed live-game question correctly. Confirm Quiz Creator and Quick Thinker unlock from those actions.
5. Complete a live game created from a quiz already assigned to one of your teams after answering at least one question. Confirm Team Player unlocks; an unassigned quiz or an unfinished game must not unlock it.
6. Verify existing progress reflects only matching Supabase activity. On a public profile, confirm earned achievements appear only when profile visibility is public and public leaderboard opt-in is enabled; turn opt-in off and confirm they disappear.

## Test Phase 13

1. Apply the Phase 13 migration after Phases 1–12.
2. Sign in with an account that owns quizzes, belongs to a team, and has favorites. Verify **Created by Me**, **Team Quizzes**, **Favorites**, and **Drafts** show the matching records, and search/program filters work within each tab.
3. As the quiz creator, edit, publish, unpublish, duplicate, copy a share link, and view aggregate statistics. Confirm a duplicate is a private draft and retains question/cover images, and can be edited and saved.
4. As a team coach, verify quizzes with team editing enabled can be edited, published, duplicated, and have statistics viewed, but cannot be deleted. As a student or unrelated user, verify these actions are unavailable and the database rejects direct unauthorized calls.
5. Remove a quiz from Favorites and verify the change persists after reloading. Confirm favorites that are no longer accessible do not reveal private quiz information.
6. Confirm deletion requires browser confirmation, succeeds for an unassigned quiz with no attempts, and is refused for quizzes with historical attempts or team assignments. Confirm assigned quizzes cannot be unpublished until unassigned.
7. Verify statistics contain aggregate counts/scores only, with no learner names or personal information. Test the tabs and action buttons on desktop and a narrow mobile viewport.

## Test Phase 14

1. Apply the Phase 14 migration after Phases 1–13.
2. With two registered accounts, make one profile public and verify only its display name, picture, optional bio/program, and member-since date appear. Confirm the public profile RPCs return no email or standalone profile-ID field; private profiles remain unavailable.
3. Leave statistics and team-affiliation sharing off. Verify no statistics, recent activity, or teams appear on the public profile. Enable statistics and complete both public and team/private quizzes; verify only completions for currently published public quizzes contribute to stats and recent activity.
4. Enable team-affiliation sharing while belonging to both public and private teams. Verify only the public team appears; turn sharing off and confirm all team affiliations disappear.
5. Toggle leaderboard opt-in separately from the other settings. Confirm leaderboard visibility and earned-achievement visibility continue following the opt-in, while public statistics and team sharing follow their own controls.
6. Confirm all privacy settings persist after reload, private profile settings cannot be read through public RPCs, and the settings can be changed without exposing personal account details.

## Test Phase 15

1. Apply the Phase 15 migration after Phase 14 and deploy the `delete-account` Supabase Edge Function.
2. Open `/settings`. Update the display name and username, request an email change, and confirm the email changes only after using the verification link. Change the password and verify the new credentials work.
3. Confirm a device without a saved appearance preference follows its system setting. Switch between light, dark, and system appearance; verify the selected mode applies across navigation and pages and persists after reload, and system mode follows the device preference.
4. Change each notification preference and confirm it persists after reload. Notification delivery is not active in this release.
5. Sign out from Settings and sign in again. Confirm the account and privacy controls remain available.
6. Attempt account deletion while still owning a team; verify the request is refused and transfer ownership in the team’s settings. If the account owns quizzes, name an active successor; verify invalid or missing successors are rejected.
7. Delete a test account after transferring its team ownership and quizzes. Confirm sign-in is removed, the avatar is deleted, public privacy options are disabled, invitations are disabled, and retained quiz/team/live-game records display only the anonymized “Deleted user” identity.
8. Verify the Edge Function is the only client-facing path that uses the service-role key; do not expose that key in Cloudflare or Vite frontend variables.

## Test Phase 16

1. Apply the Phase 16 migration after Phase 15. Confirm it completes and fails safely if RLS has been disabled on any application table.
2. Verify the new indexes exist for invitation creators, team-linked quizzes, assignment creators, game participants, and achievement lookups.
3. Use separate accounts to confirm private quiz/team data and other players’ live responses remain inaccessible; verify the existing protected RPCs continue to support authorized actions.
4. If the project is linked to Supabase CLI, compare the checked-in table and relationship types with `supabase gen types typescript --linked --schema public`.

## Test Phase 17

1. Apply the Phase 17 migration after Phase 16 and confirm RLS is enabled on all five new tables. Verify authenticated users cannot write to the administrator registry or read reports and audit records directly.
2. Grant a test platform administrator through the Supabase SQL Editor. Confirm that administrator can open `/admin`, while an ordinary account, team coach, and team owner cannot access administration data or call protected moderation RPCs.
3. As a registered user, report another creator's published public quiz with each supported reason. Confirm duplicate active reports are rejected, attempts to report your own quiz or a private/draft quiz fail, and the 11th report in 24 hours is rejected.
4. Review and dismiss a report, reopen it, and resolve it with a note. Verify only platform administrators can view reporter details or change report status.
5. Remove a public quiz. Confirm it becomes a private draft, active team assignments are removed, historical attempts remain, and the creator cannot republish it. Restore it and confirm it remains a private draft until its creator publishes it again.
6. Suspend and reinstate a separate test account. Confirm it cannot sign in while suspended, the administrator cannot moderate their own account or another administrator, and both successful and failed actions have audit outcomes.
7. Remove the test administrator through the SQL Editor and confirm `/admin` and all administrator RPCs are denied afterward. Deploy the `moderate-account` Edge Function and verify no service-role key is present in frontend or Cloudflare build variables.

## Test phases 18–21

1. Run `npm test`, `npm run typecheck`, and `npm run build`. The automated tests cover season/citation normalization and XLSX row validation; they do not simulate Supabase authorization or scoring.
2. Apply the Phase 19 migration after Phase 17. Verify a quiz owner or authorized team editor can save a season and question citations, while an unrelated user cannot read draft/private citations or write citation rows directly. Verify published public quizzes expose only citation metadata, never correct answers.
3. Edit, reorder, and duplicate a quiz with citations. Confirm citations remain attached to their intended question positions after saving and are copied to a duplicate. Try non-HTTPS links, oversized fields, six citations on one question, and references to nonexistent question positions; the save should fail without exposing direct table access.
4. On phones and tablets, join a live quiz and verify answers and submit controls are touch-friendly, forms do not trigger automatic zoom, the content fits around device safe areas, and the host/player views remain usable. On a large display, verify the host question and answer choices are enlarged.
5. Inspect the built site manifest and install prompt on supported browsers. Offline behavior is not implemented.
6. With a configured Supabase project and separate test accounts, repeat the existing authentication, coach/student permissions, quiz creation and submission, live-game speed scoring, and unauthorized-access checks in Test Phases 3, 10, 15, and 16. Client unit tests do not replace these database-backed security checks.

## Test Phase 22

1. Check for accounts over eight team memberships, resolve any results deliberately, then apply the Phase 20 migration after Phase 19. Confirm future joins are rejected at the limit and team owners can be classified as students or coaches.
2. Create and publish a quiz with standard, doubled, and no-point questions and allowed per-question timers. Confirm multiple questions can be doubled, at least one must award points, live answers score correctly, and the host can skip a question.
3. Import a formatted `.xlsx` using the quiz editor popup. Verify four answer columns, correct-answer matching, optional timer/point defaults, replacing existing questions, and clear rejection of formulas, malformed rows, invalid values, and oversized files.
4. As a coach, approve a student for quiz assignment. Assign a published quiz to a team student and confirm its notification email arrives; remove approval and verify the student can no longer assign. Confirm team-member stats show individual completion and score data only to the assigned learner and team coaches/owners.
5. Apply the assignment-email queue migration and configure the Google Apps Script described above. Assign a test quiz and verify it arrives from the script owner’s Google account. Check Apps Script **Executions** and the assignment’s delivery fields if a message fails; it will be retried after 15 minutes.
6. Try publishing public quiz titles, descriptions, tags, questions, and answers containing common profanity, contact details, or street addresses; confirm the database rejects them. Confirm team/private quiz content is not screened by this public-content rule. Screening is heuristic; retain the administrator report workflow.

## Test Phase 3

1. Apply all migrations, configure Supabase Auth, set environment variables, and sign in with a real account.
2. Create a quiz with several choices and an explanation. Save it as a draft; verify it is not publicly discoverable.
3. Publish the quiz publicly and confirm it appears in the quiz library. Use a second account to practice and review its score and answers.
4. Create a private published quiz. Verify another account cannot open it before it is assigned.
5. As a team coach or owner, assign a published quiz to a team and set an optional due date. Confirm team members can open and complete it; remove the assignment and verify access is removed.
6. Attempt to edit a quiz after a submission; the database should reject changing its question set.
7. Test quiz creation, discovery, assignment, practice, and About Us on desktop and mobile layouts.

## Test Phase 4

1. Apply the Phase 4 migration after Phases 1–3 and sign out. Verify the homepage shows only published public quizzes, ranked by completed attempts. Check that private and draft quizzes and all question answer keys remain unavailable to anonymous users.
2. Create and complete quizzes using a signed-in account. Confirm the homepage shows that account’s teams, recent created/completed activity, scores, recommendations, and only its own progress statistics.
3. Use an account with no teams or completed quizzes; verify the dashboard shows real zero/empty states, and that recommended quizzes reflect public quizzes and any team assignments.
4. Set a preferred FIRST program in the profile and verify recommendations prioritize quizzes for that program.
5. Test the signed-out homepage, dashboard, navigation links, and quiz cards on desktop and a narrow mobile viewport.

## Test Phase 5

1. Apply the Phase 5 migration after Phases 1–4 and confirm it completes successfully in the Supabase SQL Editor.
2. Sign in with two accounts. As the host, create and publish a quiz with several questions, then open **Live games** and create a room.
3. Join the room from the second account with the displayed code. Confirm the host sees the player join, start the game, and answer from both accounts.
4. Confirm the countdown advances the room, the leaderboard scores correct answers, the final question completes the game, and results persist after refreshing both room pages.
5. Try joining a private/unassigned quiz as an account without access; it should be rejected. Confirm draft quizzes cannot be hosted.
6. Test the lobby, question controls, timer, and final leaderboard on desktop and a narrow mobile viewport.

## Test live-game timer synchronization

1. Apply the live-game clock sync migration after the existing migrations, then deploy the updated frontend.
2. Join a game from a second device whose clock differs from the host's. Confirm both countdowns stay aligned with the server and answers are accepted until the server deadline.
3. If Realtime updates are unavailable, confirm the room still refreshes the question and timer automatically.

## Test Phase 6

1. Apply the Phase 6 migration after Phases 1–5. Verify the migration updates existing live-room codes and completes successfully.
2. As a team owner or coach, upload and remove a JPG, PNG, or WebP team logo. Confirm it appears on the team dashboard and team list, and that students cannot change it.
3. Test the initial Phase 6 student quiz-creation setting only if verifying this migration before applying the final permissions migration below; the final migration removes this setting.
4. Complete assigned quizzes as multiple real team members. Confirm team statistics, recent activity, and leaderboard update with database results; students should only see their own activity.
5. Verify the initial 15-student and 4-coach limits, team settings, and roster permissions. The follow-up migration below makes coaches and former administrators equivalent.
6. Create a live game and verify its code is exactly 8 characters from the unambiguous alphabet; join using the code. Confirm older active game rooms show their new code after migration.

## Test Phase 7

1. Apply the Phase 7 migration after Phases 1–6. Confirm it normalizes existing quiz categories and completes successfully.
2. Sign out and open `/explore`. Verify only published public quizzes are listed and program, category, difficulty, search, and all five sort options work.
3. Open a public quiz detail page while signed out. Confirm creator attribution, public team, difficulty, question count, estimated time, plays, and rating information are shown. Hosting requires sign-in; players can join live games as guests.
4. As a quiz author, enable question previews and publish the quiz. Confirm the detail page shows up to five prompts and choices but never reveals correct answers or explanations. Disable previews and verify the questions are no longer returned.
5. As two signed-in users, save and unsave a quiz and submit ratings. Confirm favorite totals and average ratings update, and the explorer’s Highest rated and Most popular sorting reflects them.
6. Confirm drafts remain available to their creator in the signed-in quiz library and can still be opened and edited from their details page.
7. Test the explorer and details page on desktop and a narrow mobile viewport.

## Test Phase 8

1. Apply the Phase 8 migration after Phases 1–7. Confirm old invitation codes are deactivated and the lookup-throttling table and quiz image bucket are created.
2. Generate an invitation as a coach. Confirm it is 8 characters, works when entered with either case, and the same role’s prior code stops working. Verify excessive lookup attempts are throttled.
3. Create and edit private, team-only, and public quizzes. Confirm team-only quizzes require a team and only its members can access them.
4. Create each supported question type, including a question image, multiple correct answers, per-question points, and optional timing. Reorder and duplicate questions, preview without answer keys, save a draft, and publish.
5. Change quiz content after completing an attempt. Confirm the old result still reflects its saved question snapshot.
6. Configure randomization, multiple attempts, answer/explanation visibility, duplication, and team-edit permissions; verify the database enforces them.

## Test Phase 9

1. Apply the Phase 9 migration after Phases 1–8.
2. Complete a quiz and verify one question is shown at a time, answers are submitted before feedback, and Continue advances to the next question.
3. Verify explanations are only returned when enabled, and that final results show points, percentage correct, correct/incorrect counts, elapsed time, and permitted question review.
4. Use a second account to confirm it cannot read another user's attempt or submit on its behalf.
5. Call answer submission out of order or attempt to alter a submitted answer; the database should reject it. Confirm the database calculates all scores and the client cannot set score values.
6. Complete several attempts and verify the quiz page shows real recent scores to track improvement.

## Test Phase 10

1. Apply the Phase 10, all-answered, and live-game multi-select migrations after the existing migrations, then enable Anonymous Sign-Ins in Supabase Auth.
2. Host a published quiz and verify its six-character PIN, QR join link, player count, timer, auto-advance, and speed-bonus settings.
3. Join from a signed-out browser and a second device using different display names. Verify duplicate names are rejected and a refresh reconnects the same guest player.
4. Start the game, submit from player devices, and confirm correct answers and answer counts stay hidden until results are revealed. Verify the timer stops and results appear as soon as the last active player answers, even with time remaining.
5. Test manual progression, automatic progression, configured question timers, host removal, and ending the game from both a question and results phase.
6. Finish as a guest and connect a Google or GitHub identity; confirm the player remains associated with the same game result. Test with OAuth providers enabled and disabled.
7. Disconnect or block Realtime temporarily and verify polling restores the room state. Test host and player screens on desktop and a narrow mobile viewport.
8. Host a quiz containing a select-all-that-apply question. Choose several options on a player device and submit; verify the timer ends after every active player submits, only the submitting player sees their own selection, and the correct set and exact-match scoring appear only in results.

## Test current team and quiz permissions

1. Apply the final team/quiz permissions migration after all earlier migrations. If it reports a team with more than four coaches and administrators combined, reduce that team’s leadership roster before retrying; the migration stops rather than silently removing members.
2. Sign in with an ordinary registered account that is not on a team. Create, save, and publish a quiz. Confirm an anonymous live-game guest cannot create a quiz.
3. As a former administrator, verify the roster now shows Coach. Confirm coaches and owners can invite coaches or students, change non-owner roles, remove any non-owner member, edit team settings, manage logos, and assign quizzes.
4. Confirm the coach limit remains 4, including former administrators, and the student limit remains 15. Transfer ownership to a coach and to a student; verify the former owner becomes a coach and that the four-coach cap is preserved.
5. Verify the team creation/settings forms no longer show a student quiz-creation option and students can create quizzes without any team-level permission.

Run local code checks:

```sh
npm run typecheck
npm run build
npm run preview
```

The current site version is `0.4.0`.
