let draft = {};
const participant = (op, payload) => rpc('participant', { op, payload });
function showEntry(entry, legacy = false) {
  const won = eventData.proof?.winner === entry.number;
  popup(
    t('My entry', 'مشاركتي'),
    `
    <div class="row"><span style="overflow-wrap:anywhere" dir="ltr">${esc(entry.email)}</span>
    <button class="link" onclick="${legacy ? 'signOut()' : 'leaveEntry()'}">${icon('log-out')}${t('Sign out', 'خروج')}</button></div>
    <div class="note"><b dir="ltr">${esc(entry.number)}</b><h3>${won ? t('You won! Contact ARACS by email.', 'لقد فزت! تواصل مع ARACS عبر البريد.') : states[entry.status]}</h3>
        ${entry.status === 'submitted' ? t('Your number confirms receipt. Eligibility is still pending.', 'رقمك يؤكد الاستلام فقط. لم تُحدد الأهلية بعد.') : ''}
        ${entry.message ? `<p dir="auto">${esc(entry.message)}</p><a class="link" href="mailto:aracstechnologies@gmail.com?subject=${encodeURIComponent(entry.number)}">${t('Contact the team', 'تواصل مع الفريق')}</a>` : ''}</div>
        <p>${date(entry.submitted_at)} · ${t('Algiers', 'الجزائر')}</p>
        <dl>${details(entry.form)}</dl>
    <a class="link" href="#draw" onclick="panel.close()">${nav.draw} ${icon('arrow-right')}</a>`,
  );
}
function connectEntry({ token, entry }) {
  localStorage.setItem(participantKey, token);
  setAccount();
  draft = {};
  showEntry(entry);
}
async function leaveEntry() {
  const token = localStorage.getItem(participantKey);
  localStorage.removeItem(participantKey);
  setAccount();
  panel.close();
  try {
    await participant('logout', { token });
  } catch {
    popup(
      t('Signed out on this device', 'تم تسجيل الخروج من هذا الجهاز'),
      `<p>${t('Sign in again to invalidate the previous session.', 'سجّل الدخول مجدداً لإلغاء الجلسة السابقة.')}</p>`,
    );
  }
}
// Only displayed if the previous website accepted an Auth-owned entry.
function previousEntry() {
  projectLogin(
    async () => {
      try {
        const entry = await action('mine');
        if (entry) return showEntry(entry, true);
        popup(
          t('My entry', 'مشاركتي'),
          '<p>' + t('No previous entry for this account.', 'لا توجد مشاركة سابقة لهذا الحساب.') + '</p>',
        );
      } catch {
        popup(t('My entry', 'مشاركتي'), '<p>' + retry + '</p>');
      }
    },
    t('Previous email account', 'حساب البريد السابق'),
  );
}
async function account() {
  if (!db) return popup(t('Sign in', 'دخول'), `<p>${offline}</p>`);
  const token = localStorage.getItem(participantKey);
  if (token) {
    try {
      const entry = await participant('mine', { token });
      if (token !== localStorage.getItem(participantKey)) return;
      if (entry) return showEntry(entry);
      localStorage.removeItem(participantKey);
      setAccount();
    } catch {
      return popup(
        t('My entry', 'مشاركتي'),
        `<p>${retry}</p><button class="link" onclick="leaveEntry()">${t('Sign out', 'خروج')}</button>`,
      );
    }
  }
  popup(
    t('Sign in', 'تسجيل الدخول'),
    `
    <form id="auth">
    <label>${t('Email or mobile number', 'البريد الإلكتروني أو رقم الهاتف')}<input name="identifier" autocomplete="username" required dir="ltr" maxlength="254"></label>
    <label>${t('Password', 'كلمة المرور')}<input name="password" autocomplete="current-password" type="password" required dir="ltr"></label>
    <div class="error" role="alert"></div>
    <button class="btn primary">${t('View my entry', 'عرض مشاركتي')} ${icon('arrow-right')}</button>
    </form>
    <button hidden id="previous-entry" onclick="previousEntry()">${t('Entered before mobile numbers were required?', 'شاركت قبل طلب رقم الهاتف؟')}</button>
    ${phase() === 'open' ? `<button class="link" onclick="startEntry()">${t('New here? Submit your idea', 'مشارك جديد؟ قدّم فكرتك')}</button>` : ''}`,
  );
  const previous = $('#previous-entry');
  participant('has_legacy', {})
    .then((value) => {
      if (value) {
        previous.className = 'link';
        previous.hidden = false;
      }
    })
    .catch(() => {});
  $('#auth').onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target,
      button = form.querySelector('button'),
      error = form.querySelector('.error');
    button.disabled = true;
    const invalid = t(
      'Check your email or phone and your FairDraw password.',
      'تحقق من البريد أو الهاتف وكلمة مرور FairDraw.',
    );
    try {
      const result = await participant('login', Object.fromEntries(new FormData(form)));
      if (result.error)
        error.textContent =
          result.error === 'wait'
            ? t('Too many attempts. Try again in 10 minutes.', 'محاولات كثيرة. حاول بعد 10 دقائق.')
            : invalid;
      else connectEntry(result);
    } catch (err) {
      error.textContent = err.message === 'invalid password' ? invalid : retry;
    } finally {
      button.disabled = false;
    }
  };
}
const staffNotice = t(
  'A staff account is signed in. Staff cannot enter this draw. If another person is applying on this device, sign out of staff first or use a private window.',
  'تم تسجيل الدخول بحساب الفريق. لا يمكن لأعضاء الفريق المشاركة في القرعة. إذا كان شخص آخر يريد المشاركة من هذا الجهاز، سجّل الخروج أولاً أو استخدم نافذة خاصة.',
);
const staffEmailNotice = t(
  'This email belongs to a staff account. Staff cannot enter the draw.',
  'هذا البريد مرتبط بحساب الفريق. لا يمكن لأعضاء الفريق المشاركة في القرعة.',
);
const checkSessionNotice = t(
  'We couldn’t check the signed-in account. Try again or open this page in a private window.',
  'تعذر التحقق من الحساب الحالي. أعد المحاولة أو افتح الصفحة في نافذة خاصة.',
);
function staffBlock(container, onSignOut) {
  container.textContent = staffNotice;
  const leave = document.createElement('button');
  leave.type = 'button';
  leave.className = 'btn secondary';
  leave.textContent = t('Sign out of staff', 'تسجيل خروج الفريق');
  const feedback = document.createElement('div');
  feedback.setAttribute('role', 'alert');
  container.append(document.createElement('br'), leave, feedback);
  leave.onclick = async () => {
    leave.disabled = true;
    try {
      const { error } = await db.auth.signOut({ scope: 'local' });
      if (error || (await db.auth.getSession()).data.session) throw Error();
      user = null;
      onSignOut();
    } catch {
      feedback.textContent = checkSessionNotice;
      leave.disabled = false;
    }
  };
}
async function hasStaffSession() {
  const { data, error } = await db.auth.getSession();
  if (error) throw error;
  return !!data.session && !!(await action('staff'));
}
async function startEntry() {
  if (phase() === 'open' && !connectionFailed) {
    if (localStorage.getItem(participantKey)) return account();
    try {
      if (await hasStaffSession()) {
        popup(t('Staff account', 'حساب الفريق'), '<div id="staff-block"></div>');
        return staffBlock($('#staff-block'), startEntry);
      }
    } catch {
      return popup(t('Check your account', 'تحقق من حسابك'), '<p>' + checkSessionNotice + '</p>');
    }
    return wizard(0, true);
  }
  if (phase() === 'soon' || connectionFailed) return wizard(0, false);
  location.hash = 'draw';
}
function submissionMessage(err) {
  const invalid = t(
    'Check the project details, Instagram username and evidence link. Use an HTTPS link or leave it blank.',
    'تحقق من تفاصيل المشروع واسم إنستغرام ورابط الإثبات. استخدم رابط HTTPS أو اتركه فارغاً.',
  );
  return (
    {
      'registration closed': t('Registration is closed.', 'التسجيل مغلق.'),
      'list locked': t('Registration is closed.', 'التسجيل مغلق.'),
      'staff cannot enter': staffEmailNotice,
      'organizer cannot enter': staffEmailNotice,
      'invalid password': t(
        'Use at least 8 characters and no more than 72 bytes.',
        'استخدم 8 أحرف على الأقل وبحد أقصى 72 بايت.',
      ),
      'invalid phone': t('Go back and check your mobile number.', 'ارجع وتحقق من رقم الهاتف.'),
      'invalid email': t('Go back and check your email address.', 'ارجع وتحقق من بريدك الإلكتروني.'),
      'invalid field': invalid,
      'invalid form': invalid,
      'invalid contact': invalid,
      'invalid request': t('Shorten your entry and try again.', 'اختصر مشاركتك وأعد المحاولة.'),
    }[err.message] ||
    t(
      'We couldn’t confirm your submission. Keep this page open. Try signing in with your entry details before submitting again.',
      'تعذّر تأكيد استلام مشاركتك. اترك هذه الصفحة مفتوحة وحاول تسجيل الدخول ببيانات المشاركة قبل إعادة الإرسال.',
    )
  );
}
const checks = [
  ...social,
  t('I own this idea or have permission to submit it.', 'أملك هذه الفكرة أو لديّ إذن بتقديمها.'),
  t('I accept the challenge rules and privacy notice.', 'أوافق على شروط التحدي وإشعار الخصوصية.'),
];
const groups = [
  ['name', 'email', 'phone', 'city', 'instagram', 'team'],
  ['title', 'category', 'problem', 'solution'],
  ['evidence'],
];
function field(k) {
  const value = esc(draft[k]);
  let input;
  if (k === 'email')
    input = `<input name="email" type="email" autocomplete="email" value="${value}" required maxlength="254" dir="ltr">`;
  else if (k === 'phone')
    input = `<input name="phone" type="tel" autocomplete="tel" placeholder="0550 12 34 56" value="${value}" required maxlength="35" dir="ltr"><small>${t('Use an Algerian mobile number or include your country code.', 'أدخل رقم هاتف جزائري أو أضف رمز بلدك.')}</small>`;
  else if (k === 'category')
    input = `<select name="category" required><option value="">${t('Choose one', 'اختر فئة')}</option>${categories.map((s) => `<option ${s === draft[k] ? 'selected' : ''}>${s}</option>`).join('')}</select>`;
  else if (['solution', 'problem'].includes(k))
    input = `<textarea name="${k}" dir="auto" maxlength="1600" required>${value}</textarea>`;
  else
    input = `<input name="${k}" value="${value}" dir="auto" ${k === 'evidence' ? 'type="url" pattern="https://.+" placeholder="https://…" maxlength="500"' : k === 'instagram' ? 'pattern="@?[A-Za-z0-9_.]{1,30}" maxlength="31" placeholder="@username" required' : 'maxlength="100" ' + (k === 'team' ? '' : 'required')}>`;
  return `<label>${labels[k]}${input}</label>`;
}
function wizard(i, live) {
  const titles = [
    t('About you', 'بياناتك'),
    t('Your idea', 'فكرتك'),
    t('Review your entry', 'راجع مشاركتك'),
  ];
  popup(
    i + 1 + ' / 3 · ' + titles[i],
    `
    ${!live ? `<div class="note">${connectionFailed ? retry : t('Registration hasn’t opened yet. Prepare a private draft now and import it when registration opens. Nothing is submitted.', 'لم يفتح التسجيل بعد. حضّر مسودة خاصة واستوردها عند فتح التسجيل. لن يُرسل أي طلب الآن.')}</div>` : ''}
    ${!i ? `<button class="link" id="import">${icon('file-text')} ${t('Import a saved draft', 'استيراد مسودة محفوظة')}</button><input style="display:none" type="file" id="file" accept=".json">` : ''}
    ${live && !i ? `<button class="link" onclick="account()">${t('Already registered? Sign in', 'سبق لك التسجيل؟ سجّل الدخول')}</button>` : ''}
    <form id="entry" novalidate>
      ${i === 2 ? `<dl>${details({ ...draft, evidence: '' })}</dl>` : ''}
      ${groups[i].map(field).join('')}
      ${
        i === 2 && live
          ? `<label>${t('Create a FairDraw password', 'أنشئ كلمة مرور FairDraw')}<input type="password" dir="ltr" name="password" required minlength="8" autocomplete="new-password"><small>${t('Use at least 8 characters. Save it to check your entry later.', 'استخدم 8 أحرف على الأقل. احفظها لمتابعة مشاركتك لاحقاً.')}</small></label>
      <div class="note">${privacy}</div>${checks.map((s) => `<label><input type="checkbox" required>${s}</label>`).join('')}<small>${t('One submission only. Check everything before sending.', 'مشاركة واحدة فقط. تحقق من البيانات قبل الإرسال.')}</small>`
          : ''
      }
      ${i === 2 && !live ? `<small>${t('This file contains your contact details and idea. Keep it private.', 'يحتوي الملف على بياناتك وفكرتك. احتفظ به في مكان خاص.')}</small>` : ''}
      <div class="error" role="alert"></div>
      <div class="row"><button type="button" class="btn secondary" id="back">${i ? t('Back', 'رجوع') : t('Close', 'إغلاق')}</button>
      <button class="btn primary">${i !== 2 ? t('Continue', 'متابعة') : live ? t('Submit idea', 'إرسال الفكرة') : t('Download draft', 'تنزيل المسودة')} ${icon(i === 2 && !live ? 'download' : 'arrow-right')}</button></div>
    </form>`,
  );
  const form = $('#entry'),
    error = form.querySelector('.error');
  const remember = () => {
    for (const key of groups[i]) draft[key] = form.elements[key].value.trim();
    if (draft.instagram) draft.instagram = draft.instagram.replace(/^@/, '').toLowerCase();
  };
  form.oninput = remember;
  $('#back').onclick = () => {
    remember();
    if (i) wizard(i - 1, live);
    else panel.close();
  };
  if (i === 0) {
    $('#import').onclick = () => $('#file').click();
    $('#file').onchange = async (e) => {
      try {
        const f = e.target.files[0];
        if (f.size > 40000) throw Error();
        const data = JSON.parse(await f.text());
        if (data.format !== 'fairdraw-draft-1') throw Error();
        draft = {};
        for (const key of groups.flat()) if (typeof data[key] === 'string') draft[key] = data[key];
        if (Number.isInteger(data.categoryIndex)) draft.category = categories[data.categoryIndex] || '';
        wizard(0, live);
      } catch {
        error.textContent = t('Choose a FairDraw draft file.', 'اختر ملف مسودة من FairDraw.');
      }
    };
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    remember();
    const invalid = [...form.querySelectorAll('input,select,textarea')].find(
      (el) => !el.validity.valid || (el.required && !el.value.trim()),
    );
    if (invalid) {
      invalid.focus();
      error.textContent = t(
        'Check the highlighted field and complete all required steps.',
        'راجع الحقل المحدد وأكمل جميع الخطوات المطلوبة.',
      );
      return;
    }
    if (i === 0) {
      const phone = draft.phone
        .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) % 16))
        .replace(/[\s().-]/g, '')
        .replace(/^00/, '+');
      if (!/^(?:0|[+]?213)[567][0-9]{8}$|^[+](?!213)[1-9][0-9]{7,14}$/.test(phone)) {
        error.textContent = t(
          'Enter a valid mobile number with the country code or an Algerian 05, 06 or 07 number.',
          'أدخل رقم هاتف صحيحاً مع رمز البلد أو رقماً جزائرياً يبدأ بـ 05 أو 06 أو 07.',
        );
        form.elements.phone.focus();
        return;
      }
      if (!/^[^@\s]+@[^@\s]+[.][^@.\s]+$/.test(draft.email)) {
        error.textContent = t('Enter a valid email address.', 'أدخل بريداً إلكترونياً صالحاً.');
        form.elements.email.focus();
        return;
      }
    }
    if (i < 2) return wizard(i + 1, live);
    if (!live) {
      download(
        'fairdraw-draft.json',
        JSON.stringify(
          { ...draft, format: 'fairdraw-draft-1', categoryIndex: categories.indexOf(draft.category) },
          null,
          2,
        ),
        'application/json',
      );
      popup(
        t('Draft exported', 'تم تصدير المسودة'),
        `<p>${t('Your draft is for your own records. Import it here when registration opens to submit your idea.', 'هذه المسودة للاحتفاظ بها. استوردها هنا عند فتح التسجيل لإرسال فكرتك.')}</p><button class="btn primary" onclick="panel.close()">${t('Done', 'تم')}</button>`,
      );
      return;
    }
    const button = form.querySelector('.primary');
    button.disabled = true;
    error.replaceChildren();
    try {
      const { email, phone, ...idea } = draft;
      const result = await participant('register', {
        email,
        phone,
        password: form.elements.password.value,
        form: { ...idea, agreed: true },
      });
      if (result?.error === 'duplicate') {
        error.innerHTML =
          t(
            'This email, mobile, Instagram handle or team has already entered.',
            'سبق تسجيل البريد أو الهاتف أو حساب إنستغرام أو الفريق.',
          ) +
          ` <button class="link" type="button" onclick="account()">${t('Sign in', 'تسجيل الدخول')}</button>`;
        return;
      }
      if (!result?.entry?.number || !result.token) throw Error('missing receipt');
      connectEntry(result);
    } catch (err) {
      if (err.message === 'staff cannot enter' && (await hasStaffSession().catch(() => false))) {
        staffBlock(error, () => {
          error.textContent = t(
            'Staff signed out. Review your details and press Submit idea again.',
            'تم تسجيل خروج الفريق. راجع بياناتك واضغط إرسال الفكرة مجدداً.',
          );
        });
      } else error.textContent = submissionMessage(err);
    } finally {
      button.disabled = false;
    }
  };
}
