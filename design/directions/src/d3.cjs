// Direction 3 "Card index": tabbed index cards, ruled registers, monospace labels. Copy: English.
const { icon, qr, art } = require('./lib.cjs');

const LONG = 'Alexandra-Victoria Montgomery';

const tabbar = (on) => `<nav class="tabbar">${[['folder', 'Cards'], ['clock', 'Due'], ['users', 'Family'], ['settings', 'Settings']].map(([i, l], n) => `<span class="${n === on ? 'on' : ''}">${icon(i, 20)}${l}</span>`).join('')}</nav>`;
const top = (code, title) => `<header class="top"><div class="tap back">${icon('chevron-left', 24)}</div><div class="col grow"><span class="t-meta muted">${code}</span><h1 class="t-title">${title}</h1></div></header>`;
const card = (tab, body, cls = '') => `<section class="card ${cls}"><div class="tabs"><span class="tabname">${tab}</span></div><div class="body">${body}</div></section>`;
const kv = (k, v, i) => `<div class="kv"><span class="k t-meta">${k}</span><span class="v">${v}</span>${i ? icon(i, 18, 'muted') : ''}</div>`;
const rec = (date, title, sub, status = '') => `<div class="rec"><span class="d">${date}</span><span class="col grow"><b class="t-body-strong">${title}</b>${sub ? `<span class="t-caption muted">${sub}</span>` : ''}</span>${status}</div>`;
const flag = (text, tone) => `<span class="flag ${tone}">${text}</span>`;

const phone = {};

phone.onboarding = () => `<div class="screen">
  <header class="row between"><div class="tap back">${icon('chevron-left', 24)}</div><span class="t-meta muted">CARD 2 OF 4</span><span class="tap"></span></header>
  <div class="index">${['1 Family', '2 Child', '3 Health', '4 Invite'].map((s, i) => `<span class="${i === 1 ? 'on' : ''}">${s}</span>`).join('')}</div>
  <section class="card joined"><div class="body"><h1 class="t-display">Add a child</h1>
    <div class="row"><div class="slot">${icon('camera', 22)}</div><span class="t-caption muted">Photo is optional</span></div>
    ${kv('FULL NAME', LONG)}
    ${kv('BORN', '12 April 2020', 'calendar')}
    ${kv('SCHEDULE', 'Poland', 'chevron-right')}
    ${kv('BLOOD GROUP', '<span class="muted">Optional</span>', 'chevron-right')}
    <div class="consent"><span class="box"></span><span class="t-caption">I consent to storing my child’s health data. Without it, allergies and vaccinations are not saved. You can withdraw this in Settings.</span></div>
  </div></section>
  <div class="grow"></div>
  <div class="btn primary">Save card and continue</div></div>`;

phone.home = () => `<div class="screen">
  <header class="row between"><div class="col"><span class="t-meta muted">WED 23 DEC</span><h1 class="t-title">The Montgomerys</h1></div><div class="tap sqbtn">${icon('search', 20)}</div></header>
  <div class="drawer">
    ${card('Alexandra-Victoria · 6', `<div class="row"><div class="slot">${art('blocks')}</div><div class="col grow"><h2 class="t-heading">${LONG}</h2>${flag(`${icon('triangle-alert', 14)}Peanuts`, 'warn')}</div></div>
      <div class="quick"><span>${icon('shield-alert', 18)}Emergency</span><span>${icon('syringe', 18)}Vaccines</span><span>${icon('file-text', 18)}Docs</span></div>`, 'c1')}
    ${card('Theo · 2', `<div class="row between"><h2 class="t-heading">Theodore Montgomery</h2>${icon('chevron-right', 20, 'muted')}</div>`, 'c2')}
  </div>
  <section class="register"><header class="t-meta">DUE NEXT</header>
    ${rec('14 JAN', 'MMR, dose 2', 'Planned in the national schedule. Check with your doctor.')}
    ${rec('21 JAN', 'Theo: paediatrician', '10:30 · Dr Helen Marsh')}
    ${rec('02 FEB', 'Swimming', 'Mondays, 17:00')}
  </section></div>${tabbar(0)}`;

phone.child = () => `<div class="screen">
  <header class="row between"><div class="tap back">${icon('chevron-left', 24)}</div><span class="t-meta muted">CHILD CARD</span><div class="tap">${icon('pencil', 20)}</div></header>
  <div class="row"><div class="slot big">${art('blocks')}</div><h1 class="t-title grow">Alexandra-Victoria Montgomery</h1></div>
  <div class="btn sos">${icon('shield-alert', 20)}Emergency card</div>
  <section class="card joined"><div class="index in"><span class="on">Overview</span><span>Health</span><span>Docs</span><span>Sizes</span></div><div class="body">
    ${kv('BORN', '12 April 2020 · 6 years')}
    ${kv('BLOOD', 'A Rh+')}
    ${kv('ALLERGIES', 'Peanuts, birch pollen', 'chevron-right')}
    ${kv('MEDICINES', 'Vitamin D', 'chevron-right')}
    ${kv('VACCINES', 'Next planned 14 Jan', 'chevron-right')}
    ${kv('DOCTORS', '3 contacts', 'chevron-right')}
    ${kv('DOCUMENTS', '7 files', 'chevron-right')}
    ${kv('SIZES', 'Clothes 122 · shoes 31', 'chevron-right')}
    ${kv('ACTIVITIES', 'Swimming, Mondays', 'chevron-right')}
  </div></section></div>${tabbar(0)}`;

phone.vaccinations = () => `<div class="screen">
  ${top('ALEXANDRA-VICTORIA', 'Vaccinations')}
  ${card('Planned · 14 Jan 2027', `<p class="t-body">The national schedule lists <b>MMR, dose 2</b>. Check with your doctor.</p><div class="row"><div class="btn primary grow">Mark as done</div><div class="btn secondary sq" aria-label="Reminder">${icon('bell', 20)}</div></div>`, 'due')}
  <section class="register"><header class="t-meta"><span>DONE</span><span>6 RECORDS</span></header>
    ${[['09 06 26', 'DTaP booster', 'Note attached'], ['09 06 26', 'Polio (IPV)', ''], ['12 11 25', 'Influenza', 'Added by you, outside schedule'], ['07 09 21', 'Pneumococcal, dose 3', ''], ['18 06 21', 'MMR, dose 1', 'Certificate attached'], ['15 10 20', 'Hepatitis B, dose 3', '']]
    .map(([d, t, s]) => rec(d.replace(/ /g, '.'), t, s, icon('check', 20, 'ok'))).join('')}
  </section>
  <div class="btn secondary">${icon('plus', 20)}Add a vaccination</div>
  <p class="t-caption muted">Schedule: Poland. The app keeps your records and does not replace a doctor.</p></div>`;

phone.document = () => `<div class="screen">
  ${top('VISIT NOTE · JPG', 'Check the draft')}
  <div class="strip"><div class="scanline"><span>VISIT NOTE  04.12.2026</span><span>Dr H. Marsh, paediatrics</span><span>Vitamin D once daily. Review in 6 weeks.</span></div><span class="t-meta">ORIGINAL SAVED · TAP TO ENLARGE</span></div>
  ${card('Draft, not saved yet', `
    ${kv('DATE', '04 December 2026', 'pencil')}
    ${kv('DOCTOR', 'Dr Helen Marsh, paediatrician', 'pencil')}
    ${kv('PRESCRIBED', 'Vitamin D once daily. Review in 6 weeks.', 'pencil')}
    ${kv('NEXT VISIT', '15 January 2027', 'calendar')}`, 'draft')}
  <p class="t-caption muted">These fields were read from the photo. Compare them with the original. Nothing is added to the card until you confirm.</p>
  <div class="grow"></div>
  <div class="btn primary">Confirm and save</div>
  <div class="btn ghost">Keep the file only</div></div>`;

phone.emergency = () => `<div class="screen">
  ${top('ALEXANDRA-VICTORIA', 'Emergency card')}
  ${card('Show this code', `<div class="row qrrow"><div class="qr">${qr()}</div><div class="col"><span class="t-meta muted">EXPIRES</span><b class="t-heading">22 Jan 2027</b><span class="t-meta muted">OPENED</span><b class="t-heading">3 times</b></div></div>`, 'sosc')}
  <div class="seg"><span>24 hours</span><span class="on">30 days</span><span>1 year</span></div>
  <div class="row"><div class="btn primary grow">${icon('share-2', 20)}Share link</div><div class="btn danger grow">Revoke</div></div>
  <section class="register"><header class="t-meta"><span>ON THE CARD</span><span>WORKS OFFLINE</span></header>
    ${kv('ALLERGIES', 'Peanuts: rash, swollen lips. Mum says: give antihistamine, call 112. Birch pollen.')}
    ${kv('MEDICINES', 'Vitamin D')}${kv('BLOOD', 'A Rh+')}${kv('MUM', 'Kate · +44 0000 000001')}${kv('DAD', 'James · +44 0000 000002')}
  </section></div>`;

phone.public = () => `<div class="urlbar">${icon('lock', 14)}passport.example/e/…</div><div class="screen public">
  <div class="sosband"><span class="t-meta">EMERGENCY INFORMATION · CHILD</span><h1>Alexandra-Victoria</h1></div>
  <section class="allergies"><span class="t-meta">ALLERGIES</span><h2 class="t-title">Peanuts</h2><p>Rash, swollen lips. Mum says: give antihistamine and call 112.</p><h2 class="t-heading">Birch pollen</h2><p>Runny nose, watery eyes.</p></section>
  <section class="register">${kv('BLOOD', 'A Rh+')}${kv('MEDICINES', 'Vitamin D')}</section>
  <div class="btn primary">${icon('phone', 20)}Call Mum · Kate</div>
  <div class="btn secondary">${icon('phone', 20)}Call Dad · James</div>
  <div class="grow"></div>
  <p class="t-caption muted">Entered by the family. This is not a medical opinion.</p></div>`;

const perm = (label, on) => `<div class="perm ${on ? '' : 'off'}"><span class="grow">${label}</span><span class="state">${icon(on ? 'eye' : 'eye-off', 18)}${on ? 'Sees' : 'Hidden'}</span></div>`;
phone.invite = () => `<div class="screen">
  ${top('NEW FAMILY MEMBER', 'Invite Grandma')}
  <div class="seg"><span class="on">Relative</span><span>Parent</span><span>Nanny</span></div>
  ${card('Grandma Rose will see', `${perm('Allergies', true)}${perm('Sizes', true)}${perm('Gifts (can reserve)', true)}${perm('Emergency contacts', true)}`)}
  <section class="register locked">${perm('Medicines', false)}${perm('Doctors and visits', false)}${perm('Documents', false)}${perm('Notes', false)}</section>
  <p class="t-caption muted">You can remove her access at any time.</p>
  <div class="grow"></div>
  <div class="btn primary">${icon('link', 20)}Create invite link</div>
  <div class="btn ghost">Use a code instead: 4K7-Q2M</div></div>`;

phone.android = () => `<div class="screen">
  ${top('THEO AND ALEXANDRA-VICTORIA', 'Sizes and gifts')}
  <div class="grow"></div>
  <div class="ghoststack">${card('Sizes and gifts', `${icon('lock', 32)}<h2 class="t-title">Available in the Family plan</h2><p class="t-body">Clothing and shoe sizes, and a gift list relatives can share.</p>`, 'lockedc')}</div>
  <p class="t-caption muted center">The emergency card and data export always work.</p>
  <div class="grow"></div>
  <div class="btn secondary">Back to cards</div></div>`;

const nav = () => `<header class="wnav"><div class="wrap row between"><b class="logo">${icon('folder', 22)}Kid Passport</b><nav><span>Access</span><span>Pricing</span><span>Sign in</span></nav></div></header>`;

const landing = () => `<div class="web">${nav()}
  <section class="hero wrap"><div><h1>One card for each child. The right people can read it.</h1>
      <p>Vaccinations, allergies, doctors, documents and sizes, filed where the whole family can find them.</p>
      <div class="row ctas"><div class="btn primary">Get the Family plan</div><div class="btn secondary">See pricing</div></div></div>
    <div class="drawer">
      ${card('Documents', '<div class="row between"><span class="t-mono">7 files · certificates, visit notes</span></div>', 'c3')}
      ${card('Vaccinations', rec('14 JAN', 'MMR, dose 2', 'Planned in the national schedule'), 'c2')}
      ${card('Alexandra-Victoria · 6', `<div class="row"><div class="slot big">${art('blocks')}</div><h2 class="t-title grow">${LONG}</h2></div>${kv('BORN', '12 April 2020')}${kv('ALLERGIES', 'Peanuts, birch pollen')}${kv('BLOOD', 'A Rh+')}`, 'c1')}
    </div></section>
  <section class="access"><div class="wrap"><h2>Who can open which card</h2>
    <table><thead><tr><th>Card</th><th>Parents</th><th>Relatives</th><th>Nanny</th></tr></thead><tbody>
    ${[['Emergency contacts', 1, 1, 1], ['Allergies', 1, 1, 1], ['Medicines', 1, 0, 1], ['Activities', 1, 0, 1], ['Sizes and gifts', 1, 1, 0], ['Doctors and visits', 1, 0, 0], ['Documents and notes', 1, 0, 0]]
    .map(([l, ...r]) => `<tr><td>${l}</td>${r.map((v) => `<td class="${v ? 'y' : 'n'}">${v ? 'Yes' : 'No'}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <p class="t-caption muted">Nanny access ends on the date you choose.</p></div></section>
  <section class="pricing wrap"><h2>Pricing</h2>
    <div class="ledger"><div class="lr head"><span></span><b>Free</b><b>Family</b></div>
    ${[['Price', '$0', '$3.99 a month or $29 a year'], ['Children', '1', 'All'], ['Adults', '2 parents', 'Parents, relatives, nanny'], ['Documents', 'Up to 10', 'Up to 5 GB'], ['Sizes and gifts', 'No', 'Yes'], ['Emergency card and export', 'Yes', 'Yes']]
    .map(([a, b, c]) => `<div class="lr"><span class="t-meta">${a.toUpperCase()}</span><span>${b}</span><span>${c}</span></div>`).join('')}</div>
    <div class="btn primary wide">Get the Family plan</div></section>
  <footer><div class="wrap row between"><span>Kid Passport stores and shows your records. It does not replace a doctor.</span><span>Privacy · Terms</span></div></footer></div>`;

const checkout = () => `<div class="web">${nav()}
  <main class="wrap checkout">
    <div><h1>Family plan</h1><p class="muted">One subscription covers your whole family.</p>
      ${card('1 · Billing period', `<div class="opt on"><i></i><span class="col grow"><b>Yearly</b><span class="t-caption muted">$18.88 less than 12 monthly payments</span></span><b>$29</b></div><div class="opt"><i></i><span class="col grow"><b>Monthly</b><span class="t-caption muted">Cancel from your account page</span></span><b>$3.99</b></div>`)}
      ${card('2 · Account', kv('EMAIL', 'kate@example.com', 'pencil'))}
    </div>
    <aside>${card('Summary', `${kv('PLAN', 'Family, yearly')}${kv('RENEWS', 'Every year until cancelled')}${kv('DUE TODAY', '<b class="t-title">$29.00</b>')}
      <div class="btn primary">Continue to payment</div>
      <p class="t-caption muted">Card details are entered on the payment provider’s page. If the plan ends, nothing is deleted.</p>`)}</aside></main></div>`;

module.exports = { n: 3, lang: 'en', phone, web: { landing, checkout } };
