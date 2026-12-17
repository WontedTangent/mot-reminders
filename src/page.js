// MOT Reminders: the garage's page. One self-contained HTML document.
// The script inside builds everything with textContent, never innerHTML with data.
// (No backticks or dollar-brace inside, so it can live in this template string.)
export const PAGE = String.raw`<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>MOT Reminders</title>
<link rel="icon" href="data:,">
<link rel="preconnect" href="https://fonts.bunny.net">
<link href="https://fonts.bunny.net/css?family=barlow:400,500,600|barlow-condensed:600,700" rel="stylesheet">
<style>
:root {
  --paper: #f3efe6; --card: #fbf9f4; --ink: #17181a; --muted: #6a665c; --line: #d8d2c4;
  --green: #0b6e4f; --green-soft: #dcebe4; --plate: #f6d32d; --amber: #b86a00; --amber-soft: #f7e6c8;
  --red: #b3301a; --red-soft: #f5dcd5; --blue-soft: #e1e7f0;
  --body: "Barlow", "Segoe UI", system-ui, sans-serif; --cond: "Barlow Condensed", "Arial Narrow", sans-serif;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 400 16px/1.45 var(--body); }
[hidden] { display: none !important; }
button, input, textarea { font: inherit; color: inherit; }
button { cursor: pointer; }
:focus-visible { outline: 3px solid var(--ink); outline-offset: 2px; }

.top { background: var(--ink); color: var(--paper); }
.top-in { max-width: 1040px; margin: 0 auto; padding: 14px 16px 12px; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 16px; }
.brand { font: 700 26px/1 var(--cond); letter-spacing: .04em; text-transform: uppercase; }
.brand b { color: var(--plate); font-weight: 700; }
.garage { font-weight: 500; opacity: .85; }
.dry { background: repeating-linear-gradient(-45deg, var(--plate) 0 12px, var(--ink) 12px 24px); padding: 4px 0; }
.dry span { display: block; max-width: 1040px; margin: 0 auto; }
.dry b { display: inline-block; margin-left: 16px; background: var(--plate); color: var(--ink); padding: 3px 10px; font: 700 15px/1.2 var(--cond); letter-spacing: .06em; text-transform: uppercase; }

main { max-width: 1040px; margin: 0 auto; padding: 18px 16px 60px; }

.tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
.tile { background: var(--card); border: 1px solid var(--line); border-top: 5px solid var(--ink); padding: 10px 12px 12px; }
.tile .n { font: 700 44px/1 var(--cond); }
.tile .l { font-size: 14px; color: var(--muted); margin-top: 2px; }
.tile.now { border-top-color: var(--red); } .tile.now .n { color: var(--red); }
.tile.soon { border-top-color: var(--amber); } .tile.soon .n { color: var(--amber); }
.tile.ring { border-top-color: var(--green); } .tile.ring .n { color: var(--green); }

.clock { margin-top: 14px; background: var(--card); border: 1px solid var(--line); padding: 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.clock .when { font: 700 22px/1.1 var(--cond); letter-spacing: .02em; margin-right: auto; }
.clock .when small { display: block; font: 400 13px/1.3 var(--body); color: var(--muted); letter-spacing: 0; }
.clock input[type=date] { padding: 8px 10px; border: 1px solid var(--ink); background: #fff; border-radius: 3px; }

.btn { border: 1px solid var(--ink); background: #fff; padding: 9px 14px; border-radius: 3px; font-weight: 600; }
.btn:hover { background: var(--paper); }
.btn.go { background: var(--green); border-color: var(--green); color: #fff; }
.btn.go:hover { background: #095a41; }
.btn.small { padding: 5px 10px; font-size: 14px; font-weight: 500; }
.btn.danger { border-color: var(--red); color: var(--red); }
.btn:disabled { opacity: .5; cursor: default; }

.notice { margin-top: 10px; padding: 9px 12px; border-left: 5px solid var(--green); background: var(--green-soft); font-weight: 500; }
.notice.bad { border-left-color: var(--red); background: var(--red-soft); }

.tabs { display: flex; gap: 4px; margin-top: 22px; border-bottom: 3px solid var(--ink); overflow-x: auto; }
.tab { border: 0; background: transparent; white-space: nowrap; padding: 9px 16px 7px; font: 700 20px/1 var(--cond); letter-spacing: .04em; text-transform: uppercase; color: var(--muted); border-radius: 3px 3px 0 0; }
.tab[aria-selected=true] { background: var(--ink); color: var(--paper); }
.tab .count { font: 600 14px/1 var(--body); margin-left: 4px; opacity: .8; }

.panel { padding-top: 14px; }
h2 { font: 700 20px/1.1 var(--cond); letter-spacing: .04em; text-transform: uppercase; margin: 22px 0 8px; }
p.help { color: var(--muted); font-size: 14px; margin: 4px 0 10px; }

.rows { border: 1px solid var(--line); background: var(--card); }
.row { display: grid; grid-template-columns: 124px 1fr 150px auto; gap: 10px 14px; align-items: center; padding: 10px 12px; border-bottom: 1px solid var(--line); }
.row:last-child { border-bottom: 0; }
.row.off { opacity: .6; }
.plate { display: inline-block; background: var(--plate); border: 1px solid #1c1c1c; border-radius: 4px; padding: 3px 8px 2px; font: 700 21px/1.1 var(--cond); letter-spacing: .06em; white-space: nowrap; text-align: center; }
.who b { display: block; font-weight: 600; }
.who span { color: var(--muted); font-size: 14px; }
.due b { display: block; font-weight: 500; }
.chip { display: inline-block; padding: 1px 8px; border-radius: 99px; font-size: 13px; font-weight: 600; background: var(--blue-soft); }
.chip.due-now { background: var(--red-soft); color: var(--red); }
.chip.due-soon { background: var(--amber-soft); color: var(--amber); }
.chip.overdue { background: var(--ink); color: var(--paper); }
.chip.ok { background: var(--green-soft); color: var(--green); }
.acts { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap; }
.empty { padding: 22px 12px; color: var(--muted); text-align: center; }

.form { display: grid; grid-template-columns: 1.2fr 1fr 1.3fr .9fr .9fr auto; gap: 8px; align-items: end; }
select { font: inherit; padding: 8px 10px; border: 1px solid var(--ink); border-radius: 3px; background: #fff; width: 100%; margin-top: 3px; }
.reach { display: inline-block; margin-left: 6px; padding: 0 7px; border: 1px solid var(--line); border-radius: 99px; font-size: 12px; font-weight: 600; color: var(--muted); background: #fff; }
.reach.call { border-color: var(--amber); color: var(--amber); }
.row.done { opacity: .55; }
.row.done .who b { text-decoration: line-through; }
.subject { margin-top: 10px; font-weight: 600; }
.bubble.email { background: #fff; border-color: var(--line); border-radius: 4px; white-space: pre-wrap; margin-top: 6px; }
label.f { display: block; font-size: 13px; font-weight: 600; }
label.f input, label.f textarea { display: block; width: 100%; margin-top: 3px; padding: 8px 10px; border: 1px solid var(--ink); border-radius: 3px; background: #fff; font-weight: 400; font-size: 16px; }
textarea { min-height: 110px; resize: vertical; }
details { margin-top: 14px; background: var(--card); border: 1px solid var(--line); padding: 10px 12px; }
summary { cursor: pointer; font-weight: 600; }
ul.errs { margin: 8px 0 0; padding-left: 20px; color: var(--red); font-size: 14px; }

.texts { display: grid; gap: 12px; }
.text { background: var(--card); border: 1px solid var(--line); padding: 12px; }
.text .to { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; font-size: 14px; color: var(--muted); }
.text .to b { color: var(--ink); font-size: 16px; }
.bubble { margin: 10px 0 8px; max-width: 520px; background: var(--green-soft); border: 1px solid #b9d6c9; border-radius: 14px 14px 14px 3px; padding: 10px 14px; font-size: 16px; }
.text .meta { font-size: 13px; color: var(--muted); }
.text .meta b { color: var(--red); font-weight: 600; }

.settings { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 16px; max-width: 760px; }
.settings .wide { grid-column: 1 / -1; }
.preview { max-width: 520px; }
.foot { margin-top: 36px; padding-top: 12px; border-top: 1px solid var(--line); color: var(--muted); font-size: 13px; }

.gate { max-width: 380px; margin: 60px auto; background: var(--card); border: 1px solid var(--line); border-top: 5px solid var(--ink); padding: 20px; }
.gate h1 { font: 700 26px/1.1 var(--cond); letter-spacing: .04em; text-transform: uppercase; margin: 0 0 6px; }
.gate .btn { margin-top: 12px; width: 100%; }

@media (max-width: 760px) {
  .tiles { grid-template-columns: repeat(2, 1fr); }
  .tile .n { font-size: 38px; }
  .row { grid-template-columns: auto 1fr; }
  .row .due, .row .acts { grid-column: 1 / -1; }
  .row .acts { justify-content: flex-start; }
  .row .due { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .form, .settings { grid-template-columns: 1fr; }
  .clock .when { flex-basis: 100%; }
  .tab { flex: 1; padding: 8px 2px 6px; font-size: 16px; letter-spacing: .02em; text-align: center; }
  .tab .count { display: block; font-size: 12px; margin: 3px 0 0; }
}
@media (prefers-reduced-motion: no-preference) { .btn, .tab { transition: background-color .12s; } }
</style>
</head>
<body>
<header class="top"><div class="top-in"><span class="brand">MOT <b>Reminders</b></span><span class="garage" id="garageName"></span></div></header>
<div class="dry"><span><b>Dry run: no texts are sent</b></span></div>

<section class="gate" id="gate" hidden>
  <h1>Demo passcode</h1>
  <p class="help">Enter the passcode you were given to open the demo.</p>
  <form id="gateForm">
    <label class="f">Passcode<input id="passcode" type="password" autocomplete="off" required></label>
    <button class="btn go" type="submit">Open the demo</button>
  </form>
  <div class="notice bad" id="gateError" hidden></div>
</section>

<main id="app" hidden>
  <div class="tiles">
    <div class="tile now"><div class="n" id="nNow">0</div><div class="l" id="lNow">due within 7 days</div></div>
    <div class="tile soon"><div class="n" id="nSoon">0</div><div class="l" id="lSoon">due within 30 days</div></div>
    <div class="tile"><div class="n" id="nOver">0</div><div class="l">overdue</div></div>
    <div class="tile ring"><div class="n" id="nCalls">0</div><div class="l">to ring</div></div>
  </div>

  <div class="clock">
    <div class="when"><span id="todayShown"></span><small id="todayNote"></small></div>
    <label class="f" style="font-weight:500">Pretend today is<input type="date" id="pretend"></label>
    <button class="btn small" id="plusWeek" type="button">+1 week</button>
    <button class="btn small" id="realToday" type="button">Real today</button>
    <button class="btn go" id="run" type="button">Run tonight's check</button>
  </div>
  <div class="notice" id="notice" role="status" aria-live="polite" hidden></div>

  <div class="tabs" role="tablist">
    <button class="tab" role="tab" id="tab-customers" aria-selected="true" aria-controls="panel-customers">Customers<span class="count" id="cCustomers"></span></button>
    <button class="tab" role="tab" id="tab-texts" aria-selected="false" aria-controls="panel-texts">Messages<span class="count" id="cTexts"></span></button>
    <button class="tab" role="tab" id="tab-calls" aria-selected="false" aria-controls="panel-calls">To ring<span class="count" id="cCalls"></span></button>
    <button class="tab" role="tab" id="tab-settings" aria-selected="false" aria-controls="panel-settings">Settings</button>
  </div>

  <section class="panel" id="panel-customers" role="tabpanel" aria-labelledby="tab-customers">
    <div class="rows" id="customerRows"></div>

    <h2>Add a customer</h2>
    <form class="form" id="addForm">
      <label class="f">Name<input id="aName" required maxlength="80" autocomplete="off"></label>
      <label class="f">Phone (if known)<input id="aPhone" inputmode="tel" placeholder="07… or landline" autocomplete="off"></label>
      <label class="f">Email (if known)<input id="aEmail" type="email" placeholder="name@example.com" autocomplete="off"></label>
      <label class="f">Registration<input id="aReg" required maxlength="8" placeholder="AB12 CDE" autocomplete="off" style="text-transform:uppercase"></label>
      <label class="f">MOT due<input id="aDue" type="date" required></label>
      <button class="btn go" type="submit">Add</button>
    </form>

    <details>
      <summary>Paste a list from a spreadsheet</summary>
      <p class="help">One customer per line: name, phone, email, registration, MOT due date (DD/MM/YYYY). Leave phone or email empty if you don't have it. Commas or tabs both work. A car already on the list is updated.</p>
      <label class="f">Customer list<textarea id="importText" placeholder="Ann Bell, 07700 900999, ann@example.com, AB12 CDE, 01/06/2027"></textarea></label>
      <button class="btn" id="importBtn" type="button" style="margin-top:8px">Import</button>
      <ul class="errs" id="importErrors" hidden></ul>
    </details>
  </section>

  <section class="panel" id="panel-texts" role="tabpanel" aria-labelledby="tab-texts" hidden>
    <p class="help">Every text and email the service has queued. In dry run they are written here and not sent.</p>
    <div class="texts" id="textRows"></div>
  </section>

  <section class="panel" id="panel-calls" role="tabpanel" aria-labelledby="tab-calls" hidden>
    <p class="help">Customers with no mobile or email can't be sent a reminder, so they are listed here to ring when their MOT is coming up.</p>
    <div class="rows" id="callRows"></div>
  </section>

  <section class="panel" id="panel-settings" role="tabpanel" aria-labelledby="tab-settings" hidden>
    <form class="settings" id="settingsForm">
      <label class="f">Garage name<input id="sName" required maxlength="60"></label>
      <label class="f">Phone number for bookings<input id="sPhone" required maxlength="20" inputmode="tel"></label>
      <label class="f wide">Send a reminder this many days before the MOT is due<input id="sDays" required placeholder="30, 7" inputmode="numeric"></label>
      <label class="f wide">If a customer has both a mobile and an email
        <select id="sBoth">
          <option value="both">Send a text and an email</option>
          <option value="sms">Send a text only</option>
          <option value="email">Send an email only (saves the cost of the text)</option>
        </select>
      </label>
      <label class="f wide">Text wording<textarea id="sTemplate" required maxlength="300"></textarea></label>
      <label class="f wide">Email wording<textarea id="sEmailTemplate" required maxlength="1000" style="min-height:170px"></textarea></label>
      <p class="help wide">These are filled in for each customer: {name} {reg} {date} {garage} {phone} {days}. A text always includes "Reply STOP to opt out." and an email always says how to stop the reminders.</p>
      <div class="wide"><button class="btn go" type="submit">Save settings</button></div>
    </form>
    <h2>What a customer would receive</h2>
    <p class="help">As a text:</p>
    <div class="bubble preview" id="preview"></div>
    <p class="help" id="previewNote"></p>
    <p class="help">As an email:</p>
    <div class="subject" id="previewSubject"></div>
    <div class="bubble email preview" id="previewEmail"></div>
    <h2>Demo data</h2>
    <p class="help">Puts the invented customers and the original settings back, and clears the queued texts.</p>
    <button class="btn danger" id="resetBtn" type="button">Reset demo data</button>
  </section>

  <p class="foot">Demonstration only. The customers are invented, and their phone numbers and email addresses cannot reach anyone. MOT Reminders by PurePC.</p>
</main>

<script>
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var pretend = '';   // '' means the real date
  var state = null;
  var resetArmed = false;

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function say(text, bad) {
    var box = $('notice');
    box.textContent = text;
    box.className = bad ? 'notice bad' : 'notice';
    box.hidden = !text;
  }

  function api(method, path, body) {
    var init = { method: method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
    return fetch(path, init).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.status === 401) { showGate(); throw new Error('signin'); }
        if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
        return data;
      });
    });
  }

  function showGate() { $('app').hidden = true; $('gate').hidden = false; $('passcode').focus(); }

  function daysText(c) {
    if (c.days < 0) return (-c.days) + (c.days === -1 ? ' day' : ' days') + ' overdue';
    if (c.days === 0) return 'due today';
    return 'in ' + c.days + (c.days === 1 ? ' day' : ' days');
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  function renderCustomers() {
    var box = $('customerRows');
    box.textContent = '';
    if (!state.customers.length) { box.appendChild(el('div', 'empty', 'No customers yet. Add one below, or paste a list.')); return; }
    state.customers.forEach(function (c) {
      var row = el('div', 'row' + (c.opted_out ? ' off' : ''));
      var plateCell = el('div');
      plateCell.appendChild(el('span', 'plate', c.regShown));
      var who = el('div', 'who');
      var reachText = { sms: 'Text', email: 'Email', both: 'Text + email', call: 'Ring' }[c.reach];
      var nameLine = el('b', '', c.name);
      nameLine.appendChild(el('span', 'reach' + (c.reach === 'call' ? ' call' : ''), c.opted_out ? 'Opted out' : reachText));
      who.appendChild(nameLine);
      who.appendChild(el('span', '', c.contact));
      var due = el('div', 'due');
      due.appendChild(el('b', '', c.dueShown));
      due.appendChild(el('span', 'chip ' + c.status, daysText(c)));
      var acts = el('div', 'acts');
      var opt = el('button', 'btn small', c.opted_out ? 'Opt back in' : 'Mark as opted out');
      opt.type = 'button';
      opt.title = c.opted_out ? 'Start sending reminders to this customer again' : 'What happens when the customer replies STOP';
      opt.addEventListener('click', function () {
        api('POST', '/api/customers/' + c.id, { optedOut: !c.opted_out }).then(load).catch(showError);
      });
      var remove = el('button', 'btn small danger', 'Remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove ' + c.name);
      remove.addEventListener('click', function () {
        api('DELETE', '/api/customers/' + c.id).then(function () { say(c.name + ' removed.'); return load(); }).catch(showError);
      });
      acts.appendChild(opt);
      acts.appendChild(remove);
      row.appendChild(plateCell); row.appendChild(who); row.appendChild(due); row.appendChild(acts);
      box.appendChild(row);
    });
  }

  function renderTexts() {
    var box = $('textRows');
    box.textContent = '';
    if (!state.messages.length) { box.appendChild(el('div', 'empty', 'Nothing queued yet. Press "Run tonight\'s check".')); return; }
    var isEmail = function (m) { return m.channel === 'email'; };
    state.messages.forEach(function (m) {
      var card = el('div', 'text');
      var to = el('div', 'to');
      to.appendChild(el('b', '', 'To ' + m.to_name));
      to.appendChild(el('span', '', m.toShown));
      to.appendChild(el('span', 'plate', m.regShown)).style.fontSize = '15px';
      to.appendChild(el('span', 'chip', (isEmail(m) ? 'Email · ' : 'Text · ') + m.stage + '-day reminder'));
      card.appendChild(to);
      if (isEmail(m)) card.appendChild(el('div', 'subject', 'Subject: ' + m.subject));
      card.appendChild(el('div', isEmail(m) ? 'bubble email' : 'bubble', m.body));
      var meta = el('div', 'meta');
      meta.appendChild(document.createTextNode('Queued ' + m.runShown + ' · ' + (isEmail(m) ? '1 email' : plural(m.parts, 'text', 'texts')) + ' · '));
      meta.appendChild(el('b', '', 'not sent (dry run)'));
      card.appendChild(meta);
      box.appendChild(card);
    });
  }

  function renderCalls() {
    var box = $('callRows');
    box.textContent = '';
    if (!state.calls.length) { box.appendChild(el('div', 'empty', 'Nobody to ring. Customers without a mobile or email appear here when their MOT is coming up.')); return; }
    state.calls.forEach(function (c) {
      var done = c.status === 'called';
      var row = el('div', 'row' + (done ? ' done' : ''));
      var plateCell = el('div');
      plateCell.appendChild(el('span', 'plate', c.regShown));
      var who = el('div', 'who');
      who.appendChild(el('b', '', c.to_name));
      who.appendChild(el('span', '', c.phoneShown ? 'Ring ' + c.phoneShown : 'No number on file'));
      var due = el('div', 'due');
      due.appendChild(el('b', '', 'MOT due ' + c.dueShown));
      due.appendChild(el('span', 'chip ' + (c.days < 0 ? 'overdue' : c.days <= 7 ? 'due-now' : 'due-soon'), daysText(c)));
      var acts = el('div', 'acts');
      var tick = el('button', done ? 'btn small' : 'btn small go', done ? 'Called. Undo' : 'Mark as called');
      tick.type = 'button';
      tick.addEventListener('click', function () {
        api('POST', '/api/calls/' + c.id, { done: !done }).then(load).catch(showError);
      });
      acts.appendChild(tick);
      row.appendChild(plateCell); row.appendChild(who); row.appendChild(due); row.appendChild(acts);
      box.appendChild(row);
    });
  }

  function render() {
    var g = state.garage;
    var days = g.reminderDays.slice().sort(function (a, b) { return a - b; });
    $('garageName').textContent = g.name;
    $('nNow').textContent = state.counts.dueNow;
    $('nSoon').textContent = state.counts.dueSoon;
    $('nOver').textContent = state.counts.overdue;
    $('nCalls').textContent = state.counts.toCall;
    $('lNow').textContent = 'due within ' + plural(days[0], 'day', 'days');
    $('lSoon').textContent = days.length > 1 ? 'due within ' + days[days.length - 1] + ' days' : 'coming up';
    $('todayShown').textContent = 'Today is ' + state.todayShown;
    $('todayNote').textContent = state.today === state.realToday ? 'The real date.' : 'A pretend date, to show what happens over time.';
    $('pretend').value = state.today;
    $('cCustomers').textContent = '(' + state.counts.customers + ')';
    $('cTexts').textContent = '(' + state.counts.messages + ')';
    $('cCalls').textContent = '(' + state.counts.toCall + ')';
    if (document.activeElement !== $('sName')) $('sName').value = g.name;
    if (document.activeElement !== $('sPhone')) $('sPhone').value = g.phone;
    if (document.activeElement !== $('sDays')) $('sDays').value = g.reminderDays.join(', ');
    if (document.activeElement !== $('sTemplate')) $('sTemplate').value = g.template;
    if (document.activeElement !== $('sEmailTemplate')) $('sEmailTemplate').value = g.emailTemplate;
    $('sBoth').value = g.bothRule;
    $('preview').textContent = state.preview.sms;
    $('previewNote').textContent = state.preview.sms.length + ' characters.';
    $('previewSubject').textContent = 'Subject: ' + state.preview.emailSubject;
    $('previewEmail').textContent = state.preview.emailBody;
    renderCustomers();
    renderTexts();
    renderCalls();
  }

  function load() {
    var path = '/api/state' + (pretend ? '?today=' + encodeURIComponent(pretend) : '');
    return api('GET', path).then(function (data) {
      state = data;
      $('gate').hidden = true;
      $('app').hidden = false;
      render();
    });
  }

  function showError(error) { if (error.message !== 'signin') say(error.message, true); }

  function addDays(iso, n) {
    var p = iso.split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]) + n * 86400000);
    return d.toISOString().slice(0, 10);
  }

  // ----- tabs -----
  ['customers', 'texts', 'calls', 'settings'].forEach(function (name) {
    $('tab-' + name).addEventListener('click', function () {
      ['customers', 'texts', 'calls', 'settings'].forEach(function (other) {
        $('tab-' + other).setAttribute('aria-selected', other === name ? 'true' : 'false');
        $('panel-' + other).hidden = other !== name;
      });
    });
  });

  // ----- the clock -----
  $('pretend').addEventListener('change', function () {
    if (!$('pretend').value) return;
    pretend = $('pretend').value;
    say('');
    load().catch(showError);
  });
  $('plusWeek').addEventListener('click', function () {
    pretend = addDays(state.today, 7);
    say('');
    load().catch(showError);
  });
  $('realToday').addEventListener('click', function () {
    pretend = '';
    say('');
    load().catch(showError);
  });
  $('run').addEventListener('click', function () {
    $('run').disabled = true;
    api('POST', '/api/run', pretend ? { today: pretend } : {}).then(function (out) {
      var bits = [];
      if (out.created) bits.push(plural(out.created, 'message', 'messages') + ' queued');
      if (out.calls) bits.push(plural(out.calls, 'customer', 'customers') + ' added to the To ring list');
      say(bits.length ? 'Checked. ' + bits.join(', ') + '.' : 'Checked. Nobody new is due a reminder.');
      return load();
    }).catch(showError).then(function () { $('run').disabled = false; });
  });

  // ----- customers -----
  $('addForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var body = { name: $('aName').value, phone: $('aPhone').value, email: $('aEmail').value, reg: $('aReg').value, motDue: $('aDue').value };
    api('POST', '/api/customers', body).then(function () {
      say(body.name.trim() + ' added.');
      $('addForm').reset();
      return load();
    }).catch(showError);
  });
  $('importBtn').addEventListener('click', function () {
    api('POST', '/api/customers/import', { text: $('importText').value }).then(function (out) {
      var list = $('importErrors');
      list.textContent = '';
      out.errors.forEach(function (e) { list.appendChild(el('li', '', (e.line ? 'Line ' + e.line + ': ' : '') + e.problem)); });
      list.hidden = out.errors.length === 0;
      say(plural(out.imported, 'customer', 'customers') + ' imported' + (out.errors.length ? ', ' + plural(out.errors.length, 'line', 'lines') + ' skipped.' : '.'), out.imported === 0 && out.errors.length > 0);
      if (out.errors.length === 0) $('importText').value = '';
      return load();
    }).catch(showError);
  });

  // ----- settings -----
  $('settingsForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var days = $('sDays').value.split(/[\s,]+/).filter(Boolean).map(Number);
    api('POST', '/api/settings', { name: $('sName').value, phone: $('sPhone').value, reminderDays: days, template: $('sTemplate').value, emailTemplate: $('sEmailTemplate').value, bothRule: $('sBoth').value })
      .then(function () { say('Settings saved.'); return load(); }).catch(showError);
  });
  $('resetBtn').addEventListener('click', function () {
    if (!resetArmed) {
      resetArmed = true;
      $('resetBtn').textContent = 'Press again to reset';
      setTimeout(function () { resetArmed = false; $('resetBtn').textContent = 'Reset demo data'; }, 4000);
      return;
    }
    resetArmed = false;
    $('resetBtn').textContent = 'Reset demo data';
    pretend = '';
    api('POST', '/api/reset', {}).then(function () { say('Demo data reset.'); return load(); }).catch(showError);
  });

  // ----- passcode -----
  $('gateForm').addEventListener('submit', function (event) {
    event.preventDefault();
    fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ passcode: $('passcode').value }) })
      .then(function (res) {
        if (!res.ok) { $('gateError').textContent = 'That passcode is not right.'; $('gateError').hidden = false; return; }
        $('gateError').hidden = true;
        $('passcode').value = '';
        return load();
      }).catch(function () { $('gateError').textContent = 'Could not reach the demo. Please try again.'; $('gateError').hidden = false; });
  });

  load().catch(showError);
})();
</script>
</body>
</html>`;
