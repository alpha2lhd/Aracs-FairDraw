// Browser integration test with local Postgres and stubbed Auth. No external writes.
// Run after starting a local static server at localhost:3000.
const { chromium } = require('playwright'),
  { PGlite } = require('@electric-sql/pglite');
const assert = require('node:assert/strict'),
  fs = require('fs');
const uuid = (n) => '00000000-0000-4000-8000-00000000000' + n;
(async () => {
  const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto');
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec('create schema extensions; create extension pgcrypto schema extensions;');
  const migrations = fs
    .readdirSync('supabase/migrations')
    .filter((n) => n.endsWith('.sql'))
    .sort();
  await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 insert into auth.users select ('00000000-0000-4000-8000-00000000000'||i)::uuid,'test'||i||'@example.invalid',now() from generate_series(1,2)i;`);
  for (const migration of migrations)
    await db.exec(fs.readFileSync('supabase/migrations/' + migration, 'utf8'));
  await db.exec(`insert into fairdraw.first_organizer(email) values ('test1@example.invalid');
 update fairdraw.contest set opens=now()-interval '1 hour',closes=now()+interval '1 day';`);
  const b = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: ['--no-sandbox'],
  });
  try {
    const page = await b.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let id = 2;
    let authCalls = 0;
    await page.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin === 'http://localhost:3000') return route.continue();
      let json;
      if (url.pathname.startsWith('/auth/v1/')) authCalls++;
      if (url.pathname === '/rest/v1/rpc/fairdraw_participant') {
        const { op, payload } = req.postDataJSON();
        assert.ok(!payload.form?.password);
        if (op === 'register' && payload.email === 'test1@example.invalid') {
          return route.fulfill({ status: 400, json: { code: 'P0001', message: 'staff cannot enter' } });
        }
        json = (
          await db.query('select public.fairdraw_participant($1,$2) as result', [
            op,
            JSON.stringify(payload),
          ])
        ).rows[0].result;
      } else if (url.pathname === '/auth/v1/logout') {
        json = {};
      } else if (url.pathname === '/auth/v1/token') {
        assert.equal(url.searchParams.get('grant_type'), 'password');
        json = {
          access_token: 'test',
          refresh_token: 'test',
          expires_in: 3600,
          token_type: 'bearer',
          user: { id: uuid(id), email: 'test@example.invalid' },
        };
      } else if (url.pathname === '/rest/v1/rpc/fairdraw_challenge_info') {
        json = (await db.query('select public.fairdraw_challenge_info() as result')).rows[0].result;
      } else if (url.pathname === '/rest/v1/rpc/fairdraw_action') {
        const { op, payload } = req.postDataJSON();
        await db.exec(`set test.uid='${uuid(id)}'`);
        json = (
          await db.query('select public.fairdraw_action($1,$2) as result', [op, JSON.stringify(payload)])
        ).rows[0].result;
      } else return route.abort();
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(json) });
    });
    const fill = (k, v) => page.fill('[name=' + k + ']', v);
    const login = async () => {
      await fill('email', 'test@example.invalid');
      await fill('password', 'local-only');
      await page.click('#auth button');
    };
    await page.goto('http://localhost:3000/index.html?utm_source=test#overview');
    await page.getByText('Open now').waitFor();
    await page.click('#enter');
    await fill('email', 'test1@example.invalid');
    await fill('phone', '0550 11 22 33');
    await fill('name', 'Test Participant');
    await fill('city', 'Algiers');
    await fill('instagram', '@sample');
    await page.click('#entry .primary');
    await fill('title', 'Test Idea');
    await page.selectOption('select', { index: 1 });
    await fill('problem', 'A problem');
    await fill('solution', 'A solution');
    await page.click('#entry .primary');
    await fill('password', 'local-only');
    await page.click('#back');
    await page.click('#entry .primary');
    assert.equal(await page.inputValue('[name=password]'), '');
    await fill('password', 'local-only');
    for (const c of await page.locator('input[type=checkbox]').all()) await c.check();
    await page.click('#entry .primary');
    await page.getByText(/email belongs to a staff account/).waitFor();
    assert.equal(
      await page
        .locator('#entry .error')
        .getByText(/connection/)
        .count(),
      0,
    );
    await page.click('#back');
    await page.click('#back');
    await fill('email', 'Test@example.invalid');
    await page.click('#entry .primary');
    assert.equal(await page.inputValue('[name=title]'), 'Test Idea');
    await page.click('#entry .primary');
    await fill('password', 'local-only');
    for (const c of await page.locator('input[type=checkbox]').all()) await c.check();
    await page.click('#entry .primary');
    await page.getByText('Submitted', { exact: true }).waitFor();
    const number = await page.locator('b[dir=ltr]').innerText();
    await page.reload();
    await page.click('#account');
    await page.getByText(number, { exact: true }).waitFor();
    await page.getByText('Sign out', { exact: true }).click();
    await page.click('#account');
    assert.equal(await page.locator('#previous-entry').isVisible(), false);
    await fill('identifier', '+213550112233');
    await fill('password', 'local-only');
    await page.click('#auth button');
    await page.getByText(number, { exact: true }).waitFor();
    assert.equal(authCalls, 0);
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('local-only')), false);
    await page.goto('http://localhost:3000/staff.html');
    await page.getByText(/A staff account/).waitFor();
    assert.equal(await page.locator('#rows').count(), 0);
    await page.click('main .primary');
    await login();
    await page.waitForSelector('.bar .signin');
    await page.getByText(/A staff account/).waitFor();
    assert.equal(await page.locator('#rows').count(), 0);
    await page.evaluate(() => localStorage.removeItem('fairdraw-auth'));
    id = 1;
    await page.reload();
    await page.click('main .primary');
    await login();
    await page.locator('#dates').waitFor();
    // A shared device must offer staff sign-out before showing the application.
    const token = await page.evaluate(() => localStorage.getItem('fairdraw-participant-v1'));
    await page.evaluate(() => localStorage.removeItem('fairdraw-participant-v1'));
    await page.goto('http://localhost:3000/');
    await page.getByText('Open now').waitFor();
    await page.click('#enter');
    await page.getByText(/A staff account is signed in/).waitFor();
    assert.equal(await page.locator('#entry').count(), 0);
    await page.click('#staff-block button');
    await page.locator('#entry').waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('fairdraw-auth')), null);
    await page.evaluate((t) => localStorage.setItem('fairdraw-participant-v1', t), token);
    await page.goto('http://localhost:3000/staff.html');
    await page.click('main .primary');
    await login();
    await page.locator('#dates').waitFor();
    await fill('opens', '2020-01-01T09:05');
    await fill('closes', '2098-12-31T21:30');
    const datesSaved = page.waitForResponse(
      (r) => r.url().endsWith('/rpc/fairdraw_action') && r.request().postDataJSON()?.op === 'dates',
    );
    await page.click('#dates button');
    const times = await (await datesSaved).json();
    assert.equal(Date.parse(times.opens), Date.parse('2020-01-01T08:05:00Z'));
    assert.equal(Date.parse(times.closes), Date.parse('2098-12-31T20:30:00Z'));
    await page.waitForFunction(
      () => document.querySelector('[name=closes]')?.defaultValue === '2098-12-31T21:30',
    );
    await page.fill('#search', '+213550112233');
    await page.click('.entry');
    await page.getByText('+213550112233', { exact: true }).waitFor();
    await page.selectOption('[name=status]', 'eligible');
    await page.click('#review .primary');
    await page.locator('#rows').getByText('Eligible', { exact: true }).waitFor();
    await db.exec("update fairdraw.contest set closes=now()-interval '1 minute'");
    await page.reload();
    await page.click('#publish button');
    await fill('draw_at', '2099-01-01T10:00');
    await page.check('input[type=checkbox]');
    await page.click('#lock button');
    await page.locator('#draw button').waitFor();
    await page.goto('http://localhost:3000/');
    await page.fill('#lookup', number);
    assert.equal(await page.innerText('#numbers'), number);
    await page.click('#account');
    await page.getByText('Eligible', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await page.click('.lang');
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.click('#account');
    await page.getByText('مؤهل', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      'Passed: staff session warning and sign-out, staff email refusal and correction, registration without Auth requests, phone sign-in, private dashboard, Arabic, staff login, Algiers schedule, review, list publication, lock, public lookup.',
    );
  } finally {
    await b.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
