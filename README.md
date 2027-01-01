# ARACS FairDraw · New Year Challenge 2027

The public page is `index.html`. Staff use `staff.html`. Both pages use plain HTML, CSS and JavaScript. There is no frontend build, framework or application server. The database and the signed draw run on Supabase.

## Current connection

The included `config.js` points to **SAYL-DECEMBER2026**. The FairDraw migrations and the JavaScript Edge Function `fairdraw-draw` are already installed there. **Do not run the migrations again on that project.** The browser receives a publishable key only. Never put a secret or service-role key in these files.

Staff still use the shared project's Supabase Auth accounts and role checks. New participants register with their entry in FairDraw's private schema. This creates no shared Auth user, sends no code or confirmation email and changes no SAYL settings. Review permissions across the shared project before launch.

## Participant access

On a shared device, sign out of the staff portal before handing it to an applicant. The form checks for an active staff session before opening. A staff email or an active staff session prevents entry even if other details differ. An applicant using their own device can enter directly.

1. Choose **Submit your idea**. Fill out the entry, check the contact details and choose a FairDraw password on the review step. Submitting saves the entry and opens **My entry** immediately.
2. Return with an email or mobile number and that password. Private access lasts 14 days. Signing in again replaces the previous session. Signing out revokes it. Five consecutive wrong passwords trigger a ten-minute pause.
3. Save the password securely. There is no automatic participant password reset. Never grant access to a private idea based only on an unverified contact address or number.

Email addresses are trimmed and compared case-insensitively. Algerian mobile numbers in local, +213 or 00213 format, including Arabic digits, share one stored international form. Other countries require a country code. Unique indexes reject reuse of either identifier, the Instagram handle or a nonempty team name. This cannot verify ownership, prevent someone claiming another person's details or detect a person using entirely different details. Check ownership separately before awarding a prize.

The database stores a bcrypt password hash and a digest of a random session token separately from the idea. The browser stores the token only. The downloadable draft can contain personal data and never contains the password. Staff can view contact details and review entries. They cannot read passwords or participant sessions through the dashboard.

## Open the site

Serve this folder with any static HTTP server. For example, run `python3 -m http.server 3000` and open http://localhost:3000. For a public site, serve only the HTML, CSS, root JavaScript files and `assets/` over HTTPS. Keep the source archive, tests, SQL and Git directory outside the public web root. HTTPS or localhost is required for proof verification.

Registration starts in **Coming soon**. Visitors can download a private JSON draft and import it when registration opens. The draft stays on the visitor’s device until submission. Registration and idea submission happen in one step. The official dates are stored in Supabase. No sample accounts or entries are included.

## Before registration

[Landing page](https://aracs.tech/2027/) · [Staff portal](https://aracs.tech/2027/staff.html) · [Instagram](https://www.instagram.com/aracstech/)

1. **Website update.** Upload the website files together to the live 2027 directory, including the updated HTML references. The old site can continue accepting confirmed accounts until the first new mobile registration. That submission automatically closes the old registration path. If entries exist from the earlier site, the login dialog offers a separate previous-account option. Test registrations in an isolated project only.
2. **Challenge information.** The social link goes to @aracstech. Set `ANNOUNCEMENT_URL` in `config.js` when the specific post is available. Agree on evidence retention, deletion, prize scope, eligibility and contact details.
3. **Staff.** Sign in at the staff portal with your existing authorized email and password. Only the organizer can save dates and run the draw. Participant accounts cannot become staff.
4. **Timing.** Check the live schedule on the public page and staff dashboard. Times use Algiers time. The draw date is set separately.
5. **Launch checks.** Verify access controls, backups and quotas. Monitor signup volume and abuse. Rehearse the draw separately.

For additional staff, a project administrator may grant `reviewer` to a confirmed user in the Supabase SQL editor. Check the UUID carefully. Reviewers see private submissions and record decisions. Organizers also manage dates and the draw.

```sql
insert into fairdraw.staff (uid, role)
select id, 'reviewer' from auth.users
where id = 'REPLACE_WITH_CONFIRMED_USER_UUID'::uuid
  and email_confirmed_at is not null
returning uid, role;
```

## Staff password recovery

If signed in, open [Staff password](https://aracs.tech/2027/password.html) in the same browser. Check the account email before saving. This changes the shared Auth password used by SAYL and the staff portal.

If signed out, staff can request an optional recovery link. Keep the password page in the Supabase Auth redirect allowlist. Recovery is subject to the shared project's delivery limits. Routine participant registration and staff login require no mail.

## Run the competition

- Each participant provides an email, mobile number, name, location, Instagram handle, optional team name, project details and an optional HTTPS evidence link. The database assigns a permanent number. It blocks duplicate accounts, handles and nonempty team names. Staff must still check duplicate people or teams using different details.
- Check the published social steps, evidence, ownership, problem and feasibility manually. Treat evidence links as untrusted. Do not enter credentials on a submitted site. Never ask for public disclosure of an idea. Participants see the review status and message under **My entry**. Ask for corrections or missing evidence by message and handle replies privately via the official email.
- After closing, publish the provisional numbers. Allow time for corrections. Resolve every pending review and check the final list before locking. The list must contain at least one eligible entry.
- Lock once and schedule a future draw at least ten minutes away. The actual time aligns with the first drand Quicknet round at or after the requested time. There is no unlock or redraw button. Make a public, timestamped announcement of the list file, its SHA-256, algorithm version, count, lock time and round before that round occurs. Encourage entrants to keep a copy. A database owner has privileged access, so independent records matter.
- At or after the scheduled time, an organizer selects **Verify & publish winner**. If drand is unavailable or verification fails, pause, refresh the status, then retry the same round. Never substitute another source. The server writes a single result in a locked transaction. The public page polls for updates. Download the JSON proof from **Draw & results** and verify it. Contact the winner through their registered email.
- There is no automated social verification, general notification mailer, private file storage, or post-lock correction workflow. For a material error after locking, suspend the competition and publicly document a resolution before taking any further action.

## Verify the result

The implementation is readable in `verify.js`. The list is the ASCII entry numbers in ascending byte order, one per line, UTF-8, LF, no trailing newline. Hash the exact downloaded file with `sha256sum eligible.txt`. Compare the hash and posted round to an announcement saved before the draw.

The function verifies the round’s BLS signature with the pinned [Quicknet key](https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/info). The signed message is SHA-256 of the eight-byte unsigned big-endian round. Randomness is SHA-256 of the raw signature, encoded in lowercase hex.

The v1 seed is `ARACS-2027|v1|LIST_HASH|ROUND|RANDOMNESS|`. Append a decimal counter starting at 0. Take the first 32 bits of SHA-256 of this UTF-8 string as an unsigned big-endian integer. For N entries, reject values at or above `floor(2^32 / N) × N` and increment the counter. The first accepted value modulo N is the zero-based index. The result hash covers the seed followed by `INDEX|WINNER|LOCKED_AT|DRAWN_AT` with integer Unix seconds. The public verification tool checks the signature, list, index, winner and hash. A file alone cannot establish the actual publication time or eligibility decisions.

## Moving to an empty Supabase project

Run the files under `supabase/migrations/` in filename order in the SQL editor of a new, empty project. In that new project only, reserve the first organizer with `insert into fairdraw.first_organizer(email) values ('replace-with-your-lowercase-email');` using the chosen email address. Deploy `supabase/functions/fairdraw-draw/index.js` with the supplied function configuration. The function validates the bearer token through Supabase Auth and checks the organizer role before fetching a beacon. Leave service credentials in the Edge runtime. Replace the URL and publishable key in `config.js`, then follow the registration checklist above.

## Local checks

No dependencies are needed to serve the site. For the optional tests, provide Node 22+, `@electric-sql/pglite@0.6.4`, Playwright and a Chromium executable (set `CHROME` if it is outside /usr/bin/chromium). With the local server listening on port 3000, run from this folder.

```sh
node tests/check.cjs
node tests/browser.cjs
node tests/password.cjs
```

The first test runs the database migrations in memory and exercises the Edge handler against a historical signed Quicknet round with test-only entries and simulated HTTP responses. The second uses local PostgreSQL with simulated Auth and blocks external writes. They do not exercise production mail delivery or perform a live official draw.

## Assets

The ARACS mark comes from the ARACS Technologies public website. The bulb illustration was created for this page. The fonts, Lucide icons, Supabase browser client and Noble BLS verifier are bundled locally. See `assets/LICENSES.txt` for attribution.

## Social link previews

Share https://aracs.tech/2027/ for the public challenge. The landing page, staff portal and staff password page each have their own static Open Graph and large-image X card tags. Never share a recovery URL. Staff pages remain excluded from search indexing.

The images in `assets/og/` are 1200 × 630 JPEGs. Each page links to a public, versioned copy in the FairDraw GitHub repository. Keep the repository public or switch the image URLs to another public HTTPS host before making it private. To change an image, publish its replacement first, then update the Open Graph and X image URLs together. Platforms may cache old previews. After publishing the HTML pages, refresh the public challenge URL in the Facebook Sharing Debugger and LinkedIn Post Inspector if needed.
