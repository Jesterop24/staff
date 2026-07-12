/* ============================================================================
   StaffBook — Demo App Logic (js/app.js)
   ----------------------------------------------------------------------------
   Front-end only. State object + localStorage persistence. No backend.
   Views: Today · Workers · Advances · Salary · Reports · Settings
   ========================================================================== */
(function () {
  'use strict';

  var STORAGE_KEY = 'staffbook.state.v3';

  /* ---------------------------------------------------------------- State --- */
  var state = null;
  var ui = {
    route: 'today',
    todayDate: null,      // 'YYYY-MM-DD' currently viewed on attendance
    salaryMonth: null,    // 'YYYY-MM' selected in Salary tab
    workerDetailId: null
  };
  var charts = {};        // Chart.js instances, so we can destroy on re-render

  /* ----------------------------------------------------------- Utilities --- */
  function pad(n) { return String(n).padStart(2, '0'); }
  function todayISO() {
    var d = new Date(); d.setHours(0, 0, 0, 0);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function parseISO(s) {
    var p = s.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function monthKeyOf(iso) { return iso.slice(0, 7); }

  var MONTHS = ['January','February','March','April','May','June','July',
    'August','September','October','November','December'];
  var DOW = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

  function monthLabel(mk) {
    var p = mk.split('-');
    return MONTHS[+p[1] - 1] + ' ' + p[0];
  }
  function prettyDate(iso) {
    var d = parseISO(iso);
    return DOW[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3) + ' ' + d.getFullYear();
  }

  // Indian-style grouping: 1,24,500
  function groupINR(n) {
    n = Math.round(n);
    var neg = n < 0;
    n = Math.abs(n);
    var s = String(n);
    if (s.length <= 3) return (neg ? '-' : '') + s;
    var last3 = s.slice(-3);
    var rest = s.slice(0, -3);
    rest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    return (neg ? '-' : '') + rest + ',' + last3;
  }
  function formatINR(n) { return '₹' + groupINR(n); }

  function initials(name) {
    var parts = name.trim().split(/\s+/);
    var a = parts[0] ? parts[0][0] : '';
    var b = parts[1] ? parts[1][0] : '';
    return (a + b).toUpperCase();
  }
  // Deterministic accent per worker for avatar tint.
  function avatarHue(id) {
    var h = 0;
    for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
    return h;
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------------------------------------------------- Persistence layer --- */
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch (e) { /* private mode / quota — demo still works in-memory */ }
  }
  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.version === 3) return parsed;
      }
    } catch (e) { /* ignore */ }
    return null;
  }
  function reseed() {
    state = window.StaffBookSeed.generate();
    save();
  }

  /* --------------------------------------------------- Domain: workers ------ */
  function workerById(id) {
    for (var i = 0; i < state.workers.length; i++) {
      if (state.workers[i].id === id) return state.workers[i];
    }
    return null;
  }
  function activeWorkers() {
    return state.workers.filter(function (w) { return w.active !== false; });
  }
  function nextWorkerId() {
    var max = 0;
    state.workers.forEach(function (w) {
      var n = parseInt(w.id.replace('WK-', ''), 10);
      if (n > max) max = n;
    });
    return 'WK-' + pad(max + 1);
  }
  function nextAdvanceId() {
    var max = 0;
    state.advances.forEach(function (a) {
      var n = parseInt(a.id.replace('ADV-', ''), 10);
      if (n > max) max = n;
    });
    return 'ADV-' + pad(max + 1);
  }

  /* --------------------------------------------------- Domain: attendance --- */
  function getMark(dateISO, workerId) {
    var day = state.attendance[dateISO];
    if (!day) return null;
    return day[workerId] || null;
  }
  function setMark(dateISO, workerId, status) {
    if (!state.attendance[dateISO]) state.attendance[dateISO] = {};
    var day = state.attendance[dateISO];
    if (day[workerId] && day[workerId].status === status) {
      // toggle off if same tapped twice
      delete day[workerId];
    } else {
      var ot = day[workerId] ? day[workerId].ot : undefined;
      day[workerId] = { status: status };
      if (ot && status !== 'A') day[workerId].ot = ot;
    }
    save();
  }
  function setOT(dateISO, workerId, hours) {
    if (!state.attendance[dateISO]) state.attendance[dateISO] = {};
    var day = state.attendance[dateISO];
    if (!day[workerId]) day[workerId] = { status: 'P' };
    if (hours > 0) day[workerId].ot = hours;
    else delete day[workerId].ot;
    save();
  }

  /* ----------------------------------------------------- Domain: salary ----- */
  // Compute one worker's salary for a month key ('YYYY-MM').
  function computeSalary(workerId, mk) {
    var w = workerById(workerId);
    var present = 0, half = 0, absent = 0, otHours = 0;
    Object.keys(state.attendance).forEach(function (dateISO) {
      if (monthKeyOf(dateISO) !== mk) return;
      var rec = state.attendance[dateISO][workerId];
      if (!rec) return;
      if (rec.status === 'P') present++;
      else if (rec.status === 'H') half++;
      else if (rec.status === 'A') absent++;
      if (rec.ot) otHours += rec.ot;
    });
    var wageDays = present + half * 0.5;
    var wageAmt = w.wage * wageDays;
    var otAmt = otHours * state.settings.otRate;
    var gross = wageAmt + otAmt;
    var advTaken = 0;
    state.advances.forEach(function (a) {
      if (a.workerId === workerId && monthKeyOf(a.date) === mk) advTaken += a.amount;
    });
    var net = gross - advTaken;
    return {
      worker: w, monthKey: mk, present: present, half: half, absent: absent,
      otHours: otHours, wageDays: wageDays, wageAmt: wageAmt, otAmt: otAmt,
      gross: gross, advTaken: advTaken, net: net,
      paid: !!(state.paid[mk] && state.paid[mk][workerId])
    };
  }
  function isPaid(workerId, mk) {
    return !!(state.paid[mk] && state.paid[mk][workerId]);
  }
  function togglePaid(workerId, mk) {
    if (!state.paid[mk]) state.paid[mk] = {};
    if (state.paid[mk][workerId]) delete state.paid[mk][workerId];
    else state.paid[mk][workerId] = true;
    save();
  }

  // Total outstanding advance balance per worker (all-time, simple running sum).
  function advanceBalance(workerId) {
    var bal = 0;
    state.advances.forEach(function (a) {
      if (a.workerId === workerId) bal += a.amount;
    });
    return bal;
  }

  /* ================================================================= DOM === */
  function el(tag, attrs, html) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'html') e.innerHTML = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    if (html != null) e.innerHTML = html;
    return e;
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  var root; // #view-root

  /* -------------------------------------------------------- Avatar markup --- */
  function avatarHTML(w, size) {
    var hue = avatarHue(w.id);
    var cls = size === 'lg' ? 'avatar avatar--lg' : 'avatar';
    return '<span class="' + cls + '" style="--h:' + hue + '">' + esc(initials(w.name)) + '</span>';
  }

  /* ======================================================= VIEW: TODAY ===== */
  function renderToday() {
    var dateISO = ui.todayDate;
    var mk = monthKeyOf(dateISO);
    var workers = activeWorkers();
    var day = state.attendance[dateISO] || {};

    var marked = 0, cP = 0, cA = 0, cH = 0;
    workers.forEach(function (w) {
      var rec = day[w.id];
      if (rec) {
        marked++;
        if (rec.status === 'P') cP++;
        else if (rec.status === 'A') cA++;
        else if (rec.status === 'H') cH++;
      }
    });

    var isToday = dateISO === todayISO();
    var wrap = el('section', { class: 'view view-today' });

    wrap.appendChild(el('div', { class: 'view-head' },
      '<div><h1 class="view-title">Today</h1>' +
      '<p class="view-sub">Tap once per worker to mark attendance.</p></div>'
    ));

    // Date navigator
    var nav = el('div', { class: 'date-nav' });
    nav.innerHTML =
      '<button class="icon-btn" id="day-prev" aria-label="Previous day">&#8592;</button>' +
      '<div class="date-nav__label"><span class="date-nav__date">' + prettyDate(dateISO) + '</span>' +
      (isToday ? '<span class="date-nav__today">Today</span>' : '') + '</div>' +
      '<button class="icon-btn" id="day-next" aria-label="Next day">&#8594;</button>';
    wrap.appendChild(nav);

    // Stat strip
    var stats = el('div', { class: 'today-stats' });
    stats.innerHTML =
      '<div class="tstat"><span class="tstat__num mono">' + marked + '/' + workers.length + '</span><span class="tstat__lbl">Marked</span></div>' +
      '<div class="tstat tstat--p"><span class="tstat__num mono">' + cP + '</span><span class="tstat__lbl">Present</span></div>' +
      '<div class="tstat tstat--a"><span class="tstat__num mono">' + cA + '</span><span class="tstat__lbl">Absent</span></div>' +
      '<div class="tstat tstat--h"><span class="tstat__num mono">' + cH + '</span><span class="tstat__lbl">Half-day</span></div>';
    wrap.appendChild(stats);

    // "Mark all present" quick action
    var quick = el('div', { class: 'today-quick' });
    quick.innerHTML = '<button class="btn btn--ghost btn--sm" id="mark-all-p">Mark all Present</button>' +
      '<span class="today-quick__hint">or tap each row</span>';
    wrap.appendChild(quick);

    if (workers.length === 0) {
      wrap.appendChild(emptyState('No workers yet', 'Add your first worker to start marking attendance.',
        'Add worker', function () { location.hash = '#workers'; setTimeout(openWorkerDrawer, 60); }));
      root.innerHTML = '';
      root.appendChild(wrap);
      return;
    }

    // Attendance rows
    var list = el('div', { class: 'att-list' });
    workers.forEach(function (w) {
      var rec = day[w.id];
      var status = rec ? rec.status : null;
      var ot = rec && rec.ot ? rec.ot : 0;
      var row = el('div', { class: 'att-row', 'data-id': w.id });
      row.innerHTML =
        '<div class="att-row__who">' + avatarHTML(w) +
          '<div class="att-row__meta"><span class="att-row__name">' + esc(w.name) + '</span>' +
          '<span class="att-row__sub"><span class="mono wkid">' + w.id + '</span> · ' + esc(w.role) +
          ' · <span class="mono">' + formatINR(w.wage) + '</span>/day</span></div></div>' +
        '<div class="att-row__actions">' +
          '<div class="chip-group" role="group" aria-label="Attendance for ' + esc(w.name) + '">' +
            chipBtn('P', 'Present', status === 'P') +
            chipBtn('H', 'Half', status === 'H') +
            chipBtn('A', 'Absent', status === 'A') +
          '</div>' +
          '<button class="ot-btn' + (ot ? ' ot-btn--on' : '') + '" data-ot="' + w.id + '" aria-label="Overtime for ' + esc(w.name) + '">' +
            'OT' + (ot ? ' <span class="mono">' + ot + 'h</span>' : '') + '</button>' +
        '</div>';
      list.appendChild(row);
    });
    wrap.appendChild(list);

    root.innerHTML = '';
    root.appendChild(wrap);

    // Wire events
    $('#day-prev').addEventListener('click', function () {
      ui.todayDate = shiftDate(dateISO, -1); renderToday();
    });
    $('#day-next').addEventListener('click', function () {
      ui.todayDate = shiftDate(dateISO, 1); renderToday();
    });
    $('#mark-all-p').addEventListener('click', function () {
      workers.forEach(function (w) {
        if (!state.attendance[dateISO]) state.attendance[dateISO] = {};
        var d = state.attendance[dateISO];
        var prevOt = d[w.id] && d[w.id].ot;
        d[w.id] = { status: 'P' };
        if (prevOt) d[w.id].ot = prevOt;
      });
      save(); renderToday(); toast('All ' + workers.length + ' marked Present');
    });

    $$('.att-row .chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var row = chip.closest('.att-row');
        var id = row.getAttribute('data-id');
        var s = chip.getAttribute('data-status');
        setMark(dateISO, id, s);
        renderToday();
      });
    });
    $$('.ot-btn').forEach(function (b) {
      b.addEventListener('click', function (e) {
        openOTPopover(b, dateISO, b.getAttribute('data-ot'));
      });
    });
  }

  function chipBtn(status, label, active) {
    var mod = status === 'P' ? 'chip--p' : status === 'A' ? 'chip--a' : 'chip--h';
    return '<button class="chip ' + mod + (active ? ' is-active' : '') + '" data-status="' + status + '"' +
      ' aria-pressed="' + (active ? 'true' : 'false') + '" title="' + label + '">' +
      '<span class="chip__k">' + status + '</span></button>';
  }

  function shiftDate(iso, n) {
    var d = parseISO(iso); d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function openOTPopover(anchor, dateISO, workerId) {
    closePopover();
    var rec = getMark(dateISO, workerId);
    var cur = rec && rec.ot ? rec.ot : 0;
    var pop = el('div', { class: 'popover', id: 'ot-pop' });
    var opts = [0, 1, 2, 3, 4].map(function (h) {
      return '<button class="ot-opt' + (h === cur ? ' is-active' : '') + '" data-h="' + h + '">' +
        (h === 0 ? 'None' : h + 'h') + '</button>';
    }).join('');
    pop.innerHTML = '<div class="popover__title">Overtime hours</div><div class="ot-opts">' + opts + '</div>';
    document.body.appendChild(pop);
    var r = anchor.getBoundingClientRect();
    var top = r.bottom + window.scrollY + 8;
    var left = Math.min(r.left + window.scrollX, window.innerWidth - pop.offsetWidth - 12);
    pop.style.top = top + 'px';
    pop.style.left = Math.max(12, left) + 'px';
    $$('.ot-opt', pop).forEach(function (o) {
      o.addEventListener('click', function () {
        setOT(dateISO, workerId, +o.getAttribute('data-h'));
        closePopover(); renderToday();
      });
    });
    setTimeout(function () {
      document.addEventListener('click', outsidePopover, true);
    }, 0);
  }
  function outsidePopover(e) {
    var pop = $('#ot-pop');
    if (pop && !pop.contains(e.target) && !e.target.closest('.ot-btn')) closePopover();
  }
  function closePopover() {
    var pop = $('#ot-pop');
    if (pop) pop.remove();
    document.removeEventListener('click', outsidePopover, true);
  }

  /* ====================================================== VIEW: WORKERS ==== */
  function renderWorkers() {
    if (ui.workerDetailId) return renderWorkerDetail(ui.workerDetailId);
    var wrap = el('section', { class: 'view view-workers' });
    wrap.appendChild(el('div', { class: 'view-head' },
      '<div><h1 class="view-title">Workers</h1>' +
      '<p class="view-sub">' + activeWorkers().length + ' active on the roll</p></div>' +
      '<button class="btn btn--primary" id="add-worker">+ Add worker</button>'
    ));

    var workers = activeWorkers();
    if (workers.length === 0) {
      wrap.appendChild(emptyState('No workers yet', 'Add your first worker — name, phone and daily wage.',
        'Add worker', openWorkerDrawer));
    } else {
      var table = el('div', { class: 'card table-card' });
      var rows = workers.map(function (w) {
        var bal = advanceBalance(w.id);
        return '<tr data-id="' + w.id + '" class="wk-row">' +
          '<td class="wk-cell-who">' + avatarHTML(w) +
            '<div><div class="wk-name">' + esc(w.name) + '</div>' +
            '<div class="wk-id mono">' + w.id + '</div></div></td>' +
          '<td>' + esc(w.role) + '</td>' +
          '<td class="mono amt">' + formatINR(w.wage) + '</td>' +
          '<td class="mono">' + esc(w.phone) + '</td>' +
          '<td class="mono amt' + (bal > 0 ? ' amt--due' : '') + '">' + (bal > 0 ? formatINR(bal) : '—') + '</td>' +
          '<td class="wk-go">&#8594;</td></tr>';
      }).join('');
      table.innerHTML =
        '<div class="table-scroll"><table class="tbl"><thead><tr>' +
        '<th>Worker</th><th>Role</th><th class="amt">Wage/day</th><th>Phone</th><th class="amt">Advance bal.</th><th></th>' +
        '</tr></thead><tbody>' + rows + '</tbody></table></div>';
      wrap.appendChild(table);
    }

    root.innerHTML = '';
    root.appendChild(wrap);

    var add = $('#add-worker');
    if (add) add.addEventListener('click', function () { openWorkerDrawer(); });
    $$('.wk-row').forEach(function (tr) {
      tr.addEventListener('click', function () {
        ui.workerDetailId = tr.getAttribute('data-id');
        renderWorkers();
      });
    });
  }

  function renderWorkerDetail(id) {
    var w = workerById(id);
    if (!w) { ui.workerDetailId = null; return renderWorkers(); }
    var mk = monthKeyOf(todayISO());
    var sal = computeSalary(id, mk);
    var bal = advanceBalance(id);
    var wAdv = state.advances.filter(function (a) { return a.workerId === id; });

    var wrap = el('section', { class: 'view view-worker-detail' });
    wrap.appendChild(el('div', { class: 'view-head' },
      '<button class="btn btn--ghost btn--sm" id="wk-back">&#8592; Workers</button>' +
      '<button class="btn btn--ghost btn--sm" id="wk-edit">Edit</button>'
    ));

    wrap.appendChild(el('div', { class: 'card worker-hero' }, null)).innerHTML =
      avatarHTML(w, 'lg') +
      '<div class="worker-hero__meta"><h1 class="worker-hero__name">' + esc(w.name) + '</h1>' +
      '<div class="worker-hero__sub"><span class="mono wkid">' + w.id + '</span> · ' + esc(w.role) +
      ' · joined ' + prettyDate(w.joiningDate) + '</div>' +
      '<div class="worker-hero__tags"><span class="tag mono">' + formatINR(w.wage) + '/day</span>' +
      '<span class="tag mono">' + esc(w.phone) + '</span></div></div>';

    // Stat cards
    var statsRow = el('div', { class: 'mini-stats' });
    statsRow.innerHTML =
      miniStat(sal.present, 'Present (' + monthLabel(mk).split(' ')[0] + ')', 'good') +
      miniStat(sal.absent, 'Absent', sal.absent > 3 ? 'bad' : '') +
      miniStat(formatINR(bal), 'Advance bal.', bal > 0 ? 'bad' : '') +
      miniStat(formatINR(sal.net), 'Salary so far', 'accent');
    wrap.appendChild(statsRow);

    // Mini calendar for current month
    wrap.appendChild(el('h2', { class: 'sec-h' }, 'This month’s attendance'));
    wrap.appendChild(buildMiniCalendar(id, mk));

    // Advances history
    wrap.appendChild(el('h2', { class: 'sec-h' }, 'Advances'));
    if (wAdv.length === 0) {
      wrap.appendChild(el('div', { class: 'card muted-card' }, 'No advances taken. Clean slate. ✅'));
    } else {
      var advTable = el('div', { class: 'card table-card' });
      advTable.innerHTML = '<div class="table-scroll"><table class="tbl"><thead><tr><th>Date</th><th>Note</th><th class="amt">Amount</th></tr></thead><tbody>' +
        wAdv.map(function (a) {
          return '<tr><td class="mono">' + prettyDate(a.date) + '</td><td>' + esc(a.note) + '</td><td class="amt mono amt--due">' + formatINR(a.amount) + '</td></tr>';
        }).join('') +
        '<tr class="tbl-total"><td colspan="2">Outstanding balance</td><td class="amt mono amt--due">' + formatINR(bal) + '</td></tr>' +
        '</tbody></table></div>';
      wrap.appendChild(advTable);
    }

    root.innerHTML = '';
    root.appendChild(wrap);
    $('#wk-back').addEventListener('click', function () { ui.workerDetailId = null; renderWorkers(); });
    $('#wk-edit').addEventListener('click', function () { openWorkerDrawer(w); });
  }

  function miniStat(val, label, tone) {
    return '<div class="mini-stat ' + (tone ? 'mini-stat--' + tone : '') + '">' +
      '<span class="mini-stat__val mono">' + val + '</span>' +
      '<span class="mini-stat__lbl">' + label + '</span></div>';
  }

  function buildMiniCalendar(id, mk) {
    var p = mk.split('-');
    var year = +p[0], month = +p[1] - 1;
    var first = new Date(year, month, 1);
    var startDow = first.getDay();
    var daysInMonth = new Date(year, month + 1, 0).getDate();
    var card = el('div', { class: 'card calendar-card' });
    var head = DOW.map(function (d) { return '<span class="cal-dow">' + d[0] + '</span>'; }).join('');
    var cells = '';
    for (var i = 0; i < startDow; i++) cells += '<span class="cal-cell cal-cell--empty"></span>';
    for (var day = 1; day <= daysInMonth; day++) {
      var iso = year + '-' + pad(month + 1) + '-' + pad(day);
      var rec = getMark(iso, id);
      var cls = 'cal-cell';
      var dot = '';
      if (rec) {
        if (rec.status === 'P') dot = 'cal-dot--p';
        else if (rec.status === 'A') dot = 'cal-dot--a';
        else if (rec.status === 'H') dot = 'cal-dot--h';
      }
      cells += '<span class="' + cls + '"><span class="cal-num">' + day + '</span>' +
        (dot ? '<span class="cal-dot ' + dot + '"></span>' : '') + '</span>';
    }
    card.innerHTML = '<div class="cal-grid cal-grid--head">' + head + '</div>' +
      '<div class="cal-grid">' + cells + '</div>' +
      '<div class="cal-legend"><span><i class="cal-dot cal-dot--p"></i>Present</span>' +
      '<span><i class="cal-dot cal-dot--h"></i>Half</span>' +
      '<span><i class="cal-dot cal-dot--a"></i>Absent</span></div>';
    return card;
  }

  /* ------------------------------------------------- Worker add/edit drawer - */
  function openWorkerDrawer(worker) {
    var editing = !!worker;
    var w = worker || { name: '', phone: '', wage: '', role: 'Helper', joiningDate: todayISO() };
    var roles = ['Welder', 'Helper', 'Machinist', 'Fitter', 'Driver', 'Painter', 'Supervisor', 'Other'];
    var roleOpts = roles.map(function (r) {
      return '<option value="' + r + '"' + (r === w.role ? ' selected' : '') + '>' + r + '</option>';
    }).join('');
    openDrawer(editing ? 'Edit worker' : 'Add worker',
      '<form id="worker-form" class="form">' +
        field('Name', '<input class="inp" name="name" required value="' + esc(w.name) + '" placeholder="e.g. Rajesh Patel">') +
        field('Phone', '<input class="inp mono" name="phone" inputmode="numeric" pattern="[0-9]{10}" required value="' + esc(w.phone) + '" placeholder="10-digit number">') +
        '<div class="form-row">' +
          field('Daily wage (₹)', '<input class="inp mono" name="wage" type="number" min="0" required value="' + esc(w.wage) + '" placeholder="600">') +
          field('Role', '<select class="inp" name="role">' + roleOpts + '</select>') +
        '</div>' +
        field('Joining date', '<input class="inp mono" name="joiningDate" type="date" value="' + esc(w.joiningDate) + '">') +
        '<div class="drawer-actions">' +
          (editing ? '<button type="button" class="btn btn--danger-ghost" id="wk-remove">Remove</button>' : '<span></span>') +
          '<button type="submit" class="btn btn--primary">' + (editing ? 'Save changes' : 'Add worker') + '</button>' +
        '</div>' +
      '</form>'
    );
    var form = $('#worker-form');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      var name = fd.get('name').trim();
      var phone = fd.get('phone').trim();
      var wage = parseInt(fd.get('wage'), 10) || 0;
      var role = fd.get('role');
      var jd = fd.get('joiningDate') || todayISO();
      if (editing) {
        w.name = name; w.phone = phone; w.wage = wage; w.role = role; w.joiningDate = jd;
        toast('Worker updated');
      } else {
        state.workers.push({ id: nextWorkerId(), name: name, phone: phone, wage: wage, role: role, joiningDate: jd, active: true });
        toast('Worker added');
      }
      save(); closeDrawer(); ui.workerDetailId = null; render();
    });
    var rm = $('#wk-remove');
    if (rm) rm.addEventListener('click', function () {
      if (confirm('Remove ' + w.name + ' from the roll? Their history stays for past salary.')) {
        w.active = false; save(); closeDrawer(); ui.workerDetailId = null; render();
        toast('Worker removed');
      }
    });
  }

  /* ===================================================== VIEW: ADVANCES ===== */
  function renderAdvances() {
    var wrap = el('section', { class: 'view view-advances' });
    var totalOut = 0;
    activeWorkers().forEach(function (w) { totalOut += advanceBalance(w.id); });

    wrap.appendChild(el('div', { class: 'view-head' },
      '<div><h1 class="view-title">Advances</h1>' +
      '<p class="view-sub">Udhaar given to workers · outstanding <span class="mono amt--due">' + formatINR(totalOut) + '</span></p></div>' +
      '<button class="btn btn--primary" id="add-advance">+ Log advance</button>'
    ));

    // Balance-per-worker chips
    var balances = activeWorkers()
      .map(function (w) { return { w: w, bal: advanceBalance(w.id) }; })
      .filter(function (x) { return x.bal > 0; })
      .sort(function (a, b) { return b.bal - a.bal; });
    if (balances.length) {
      var bwrap = el('div', { class: 'bal-strip' });
      bwrap.innerHTML = balances.map(function (x) {
        return '<div class="bal-pill' + (x.bal >= 3000 ? ' bal-pill--high' : '') + '">' +
          avatarHTML(x.w) + '<span class="bal-pill__name">' + esc(x.w.name.split(' ')[0]) + '</span>' +
          '<span class="bal-pill__amt mono">' + formatINR(x.bal) + '</span></div>';
      }).join('');
      wrap.appendChild(bwrap);
    }

    wrap.appendChild(el('h2', { class: 'sec-h' }, 'History'));
    if (state.advances.length === 0) {
      wrap.appendChild(emptyState('No advances yet', 'When you give a worker udhaar, log it here to track balances.',
        'Log advance', openAdvanceDrawer));
    } else {
      var table = el('div', { class: 'card table-card' });
      table.innerHTML = '<div class="table-scroll"><table class="tbl"><thead><tr>' +
        '<th>Date</th><th>Worker</th><th>Note</th><th class="amt">Amount</th></tr></thead><tbody>' +
        state.advances.map(function (a) {
          var w = workerById(a.workerId);
          return '<tr><td class="mono">' + prettyDate(a.date) + '</td>' +
            '<td class="wk-cell-who">' + (w ? avatarHTML(w) + '<span>' + esc(w.name) + '</span>' : '?') + '</td>' +
            '<td>' + esc(a.note) + '</td>' +
            '<td class="amt mono amt--due">' + formatINR(a.amount) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      wrap.appendChild(table);
    }

    root.innerHTML = '';
    root.appendChild(wrap);
    $('#add-advance').addEventListener('click', function () { openAdvanceDrawer(); });
    var em = $('.empty-state .btn'); // handled by emptyState wiring already
  }

  function openAdvanceDrawer() {
    var workers = activeWorkers();
    if (workers.length === 0) { toast('Add a worker first'); location.hash = '#workers'; return; }
    var opts = workers.map(function (w) {
      return '<option value="' + w.id + '">' + esc(w.name) + ' (' + w.id + ')</option>';
    }).join('');
    openDrawer('Log advance',
      '<form id="adv-form" class="form">' +
        field('Worker', '<select class="inp" name="workerId" required>' + opts + '</select>') +
        '<div class="form-row">' +
          field('Amount (₹)', '<input class="inp mono" name="amount" type="number" min="1" required placeholder="1000">') +
          field('Date', '<input class="inp mono" name="date" type="date" value="' + todayISO() + '" required>') +
        '</div>' +
        field('Note', '<input class="inp" name="note" placeholder="e.g. Festival advance">') +
        '<div class="drawer-actions"><span></span><button type="submit" class="btn btn--primary">Log advance</button></div>' +
      '</form>'
    );
    var form = $('#adv-form');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      state.advances.unshift({
        id: nextAdvanceId(),
        workerId: fd.get('workerId'),
        amount: parseInt(fd.get('amount'), 10) || 0,
        date: fd.get('date') || todayISO(),
        note: (fd.get('note') || '').trim() || 'Advance'
      });
      save(); closeDrawer(); toast('Advance logged'); render();
    });
  }

  /* ======================================================= VIEW: SALARY ===== */
  function availableMonths() {
    var set = {};
    Object.keys(state.attendance).forEach(function (d) { set[monthKeyOf(d)] = true; });
    Object.keys(state.paid).forEach(function (m) { set[m] = true; });
    set[monthKeyOf(todayISO())] = true;
    return Object.keys(set).sort().reverse();
  }

  function renderSalary() {
    var mk = ui.salaryMonth;
    var months = availableMonths();
    var wrap = el('section', { class: 'view view-salary' });

    var monthOpts = months.map(function (m) {
      return '<option value="' + m + '"' + (m === mk ? ' selected' : '') + '>' + monthLabel(m) + '</option>';
    }).join('');

    wrap.appendChild(el('div', { class: 'view-head' },
      '<div><h1 class="view-title">Salary</h1>' +
      '<p class="view-sub">Auto-computed: wage × days + OT − advances</p></div>' +
      '<div class="month-pick"><label class="month-pick__lbl">Month</label>' +
      '<select class="inp inp--month" id="salary-month">' + monthOpts + '</select></div>'
    ));

    var workers = activeWorkers();
    var rows = workers.map(function (w) { return computeSalary(w.id, mk); });
    var totNet = 0, totGross = 0, totAdv = 0, paidCount = 0;
    rows.forEach(function (r) { totNet += r.net; totGross += r.gross; totAdv += r.advTaken; if (r.paid) paidCount++; });

    // Summary cards
    var sum = el('div', { class: 'salary-summary' });
    sum.innerHTML =
      miniStat(formatINR(totGross), 'Total gross', '') +
      miniStat(formatINR(totAdv), 'Advances deducted', totAdv > 0 ? 'bad' : '') +
      miniStat(formatINR(totNet), 'Net payout', 'accent') +
      miniStat(paidCount + '/' + rows.length, 'Paid', paidCount === rows.length && rows.length ? 'good' : '');
    wrap.appendChild(sum);

    if (workers.length === 0) {
      wrap.appendChild(emptyState('No workers to pay', 'Add workers and mark attendance, then salary computes here.',
        'Add worker', function () { location.hash = '#workers'; setTimeout(openWorkerDrawer, 60); }));
    } else {
      var table = el('div', { class: 'card table-card' });
      table.innerHTML = '<div class="table-scroll"><table class="tbl tbl--salary"><thead><tr>' +
        '<th>Worker</th><th class="amt">Days</th><th class="amt">OT</th>' +
        '<th class="amt">Gross</th><th class="amt">Advances</th><th class="amt">Net pay</th><th>Status</th><th></th>' +
        '</tr></thead><tbody>' +
        rows.map(function (r) {
          var days = r.present + (r.half ? ' + ' + r.half + '½' : '');
          return '<tr class="sal-row' + (r.paid ? ' sal-row--paid' : '') + '" data-id="' + r.worker.id + '">' +
            '<td class="wk-cell-who">' + avatarHTML(r.worker) + '<div><div class="wk-name">' + esc(r.worker.name) + '</div><div class="wk-id mono">' + r.worker.id + '</div></div></td>' +
            '<td class="amt mono">' + days + '</td>' +
            '<td class="amt mono">' + (r.otHours ? r.otHours + 'h' : '—') + '</td>' +
            '<td class="amt mono">' + formatINR(r.gross) + '</td>' +
            '<td class="amt mono' + (r.advTaken ? ' amt--due' : '') + '">' + (r.advTaken ? '−' + formatINR(r.advTaken) : '—') + '</td>' +
            '<td class="amt mono amt--net">' + formatINR(r.net) + '</td>' +
            '<td>' + (r.paid ? '<span class="pill-status pill-status--paid">Paid</span>' : '<span class="pill-status pill-status--due">Due</span>') + '</td>' +
            '<td class="wk-go">Slip &#8594;</td></tr>';
        }).join('') +
        '<tr class="tbl-total"><td>Total (' + rows.length + ' workers)</td><td></td><td></td>' +
        '<td class="amt mono">' + formatINR(totGross) + '</td>' +
        '<td class="amt mono amt--due">' + (totAdv ? '−' + formatINR(totAdv) : '—') + '</td>' +
        '<td class="amt mono amt--net">' + formatINR(totNet) + '</td><td></td><td></td></tr>' +
        '</tbody></table></div>';
      wrap.appendChild(table);
    }

    root.innerHTML = '';
    root.appendChild(wrap);
    $('#salary-month').addEventListener('change', function () {
      ui.salaryMonth = this.value; renderSalary();
    });
    $$('.sal-row').forEach(function (tr) {
      tr.addEventListener('click', function () { openSlip(tr.getAttribute('data-id'), mk); });
    });
  }

  /* ------------------------------------------------- Salary slip modal ------ */
  function slipText(r) {
    var s = state.settings;
    var lines = [
      '*' + s.businessName + '*',
      'Salary Slip — ' + monthLabel(r.monthKey),
      '',
      'Worker: ' + r.worker.name + ' (' + r.worker.id + ')',
      'Role: ' + r.worker.role,
      '--------------------------------',
      'Days present : ' + r.present + (r.half ? '  + ' + r.half + ' half' : ''),
      'Absent       : ' + r.absent,
      'Wage rate    : ₹' + groupINR(r.worker.wage) + '/day',
      'OT hours     : ' + r.otHours + ' (₹' + groupINR(r.otAmt) + ')',
      '--------------------------------',
      'Gross        : ₹' + groupINR(r.gross),
      'Advances     : − ₹' + groupINR(r.advTaken),
      '================================',
      '*NET PAY     : ₹' + groupINR(r.net) + '*',
      '================================',
      '',
      'Generated by StaffBook'
    ];
    return lines.join('\n');
  }

  function whatsappLink(r) {
    var num = state.settings.whatsappNumber || '919999999999';
    return 'https://wa.me/' + num + '?text=' + encodeURIComponent(slipText(r));
  }

  function slipHTML(r) {
    var s = state.settings;
    return '<div class="slip" id="slip-render">' +
      '<div class="slip__top">' +
        '<div class="slip__brand"><span class="slip__logo">🧾</span><div>' +
        '<div class="slip__biz">' + esc(s.businessName) + '</div>' +
        '<div class="slip__loc">' + esc(s.location || '') + '</div></div></div>' +
        '<div class="slip__month">' + monthLabel(r.monthKey) + '</div>' +
      '</div>' +
      '<div class="slip__worker">' + avatarHTML(r.worker) +
        '<div><div class="slip__wname">' + esc(r.worker.name) + '</div>' +
        '<div class="slip__wsub"><span class="mono">' + r.worker.id + '</span> · ' + esc(r.worker.role) + '</div></div></div>' +
      '<div class="slip__grid">' +
        slipCell('Days present', r.present + (r.half ? ' + ' + r.half + '½' : ''), 'good') +
        slipCell('Days absent', r.absent, r.absent ? 'bad' : '') +
        slipCell('Wage rate', formatINR(r.worker.wage) + '/day', '') +
        slipCell('Overtime', r.otHours + 'h · ' + formatINR(r.otAmt), '') +
      '</div>' +
      '<div class="slip__lines">' +
        slipLine('Gross earnings', formatINR(r.gross)) +
        slipLine('Advances deducted', (r.advTaken ? '− ' : '') + formatINR(r.advTaken), r.advTaken ? 'due' : '') +
      '</div>' +
      '<div class="slip__net"><span class="slip__net-lbl">NET PAY</span>' +
        '<span class="slip__net-amt mono">' + formatINR(r.net) + '</span></div>' +
      '<div class="slip__foot">Generated by StaffBook · ' + prettyDate(todayISO()) + '</div>' +
    '</div>';
  }
  function slipCell(lbl, val, tone) {
    return '<div class="slip-cell"><span class="slip-cell__lbl">' + lbl + '</span>' +
      '<span class="slip-cell__val mono ' + (tone ? 'is-' + tone : '') + '">' + val + '</span></div>';
  }
  function slipLine(lbl, val, tone) {
    return '<div class="slip-line"><span>' + lbl + '</span><span class="mono ' + (tone ? 'is-' + tone : '') + '">' + val + '</span></div>';
  }

  function openSlip(workerId, mk) {
    var r = computeSalary(workerId, mk);
    openModal(
      slipHTML(r) +
      '<div class="slip-actions">' +
        '<button class="btn btn--paid' + (r.paid ? ' is-paid' : '') + '" id="slip-paid">' +
          (r.paid ? '✓ Paid' : 'Mark as Paid') + '</button>' +
        '<a class="btn btn--whatsapp" id="slip-wa" href="' + whatsappLink(r) + '" target="_blank" rel="noopener">' +
          '<span class="wa-ico">📲</span> Send on WhatsApp</a>' +
      '</div>'
    );
    $('#slip-paid').addEventListener('click', function () {
      togglePaid(workerId, mk);
      var nowPaid = isPaid(workerId, mk);
      this.classList.toggle('is-paid', nowPaid);
      this.innerHTML = nowPaid ? '✓ Paid' : 'Mark as Paid';
      toast(nowPaid ? 'Marked as paid' : 'Marked as due');
      // keep the underlying salary table in sync when modal closes
      pendingSalaryRefresh = true;
    });
    $('#slip-wa').addEventListener('click', function () {
      toast('Opening WhatsApp with the slip…');
    });
  }
  var pendingSalaryRefresh = false;

  /* ====================================================== VIEW: REPORTS ===== */
  function renderReports() {
    var wrap = el('section', { class: 'view view-reports' });
    wrap.appendChild(el('div', { class: 'view-head' },
      '<div><h1 class="view-title">Reports</h1><p class="view-sub">Attendance trends &amp; payout history</p></div>'
    ));

    // Compute last 6 months of data
    var months = last6Months();
    var attPct = months.map(function (mk) { return attendancePct(mk); });
    var payout = months.map(function (mk) {
      var sum = 0;
      activeWorkers().forEach(function (w) { sum += computeSalary(w.id, mk).net; });
      return sum;
    });

    // Stat cards: top absentee + total advances outstanding (current month)
    var curMk = monthKeyOf(todayISO());
    var topAbs = topAbsentee(curMk);
    var totalOut = 0;
    activeWorkers().forEach(function (w) { totalOut += advanceBalance(w.id); });

    var statRow = el('div', { class: 'report-stats' });
    statRow.innerHTML =
      '<div class="card stat-card stat-card--warn"><div class="stat-card__lbl">Top absentee this month</div>' +
        (topAbs ? '<div class="stat-card__who">' + avatarHTML(topAbs.w) + '<div><div class="stat-card__name">' + esc(topAbs.w.name) + '</div>' +
        '<div class="stat-card__meta"><span class="mono">' + topAbs.count + '</span> days absent</div></div></div>'
          : '<div class="stat-card__name">No absences 🎉</div>') +
      '</div>' +
      '<div class="card stat-card stat-card--due"><div class="stat-card__lbl">Total advances outstanding</div>' +
        '<div class="stat-card__big mono">' + formatINR(totalOut) + '</div>' +
        '<div class="stat-card__meta">across ' + activeWorkers().filter(function (w) { return advanceBalance(w.id) > 0; }).length + ' workers</div>' +
      '</div>';
    wrap.appendChild(statRow);

    wrap.appendChild(el('div', { class: 'card chart-card' },
      '<h2 class="sec-h sec-h--flush">Attendance % trend</h2><div class="chart-wrap"><canvas id="chart-att"></canvas></div>'));
    wrap.appendChild(el('div', { class: 'card chart-card' },
      '<h2 class="sec-h sec-h--flush">Salary payout by month</h2><div class="chart-wrap"><canvas id="chart-pay"></canvas></div>'));

    root.innerHTML = '';
    root.appendChild(wrap);

    drawCharts(months.map(monthShort), attPct, payout);
  }

  function monthShort(mk) {
    var p = mk.split('-');
    return MONTHS[+p[1] - 1].slice(0, 3) + ' ’' + p[0].slice(2);
  }
  function last6Months() {
    var out = [];
    var d = parseISO(todayISO()); d.setDate(1);
    for (var i = 5; i >= 0; i--) {
      var c = new Date(d.getFullYear(), d.getMonth() - i, 1);
      out.push(c.getFullYear() + '-' + pad(c.getMonth() + 1));
    }
    return out;
  }
  function attendancePct(mk) {
    var present = 0, total = 0;
    Object.keys(state.attendance).forEach(function (iso) {
      if (monthKeyOf(iso) !== mk) return;
      var day = state.attendance[iso];
      Object.keys(day).forEach(function (wid) {
        var st = day[wid].status;
        total++;
        if (st === 'P') present++;
        else if (st === 'H') present += 0.5;
      });
    });
    if (total === 0) return 0;
    return Math.round((present / total) * 100);
  }
  function topAbsentee(mk) {
    var best = null;
    activeWorkers().forEach(function (w) {
      var s = computeSalary(w.id, mk);
      if (!best || s.absent > best.count) best = { w: w, count: s.absent };
    });
    if (best && best.count === 0) return null;
    return best;
  }

  function drawCharts(labels, attPct, payout) {
    if (typeof Chart === 'undefined') return;
    var css = getComputedStyle(document.documentElement);
    var amber = (css.getPropertyValue('--gold') || '#F5A623').trim();
    var blue = (css.getPropertyValue('--steel') || '#3E6DCC').trim();
    var ink = (css.getPropertyValue('--ink') || '#232B38').trim();
    var grid = 'rgba(35,43,56,0.08)';
    Chart.defaults.font.family = "'Inter', system-ui, sans-serif";
    Chart.defaults.color = ink;

    if (charts.att) charts.att.destroy();
    if (charts.pay) charts.pay.destroy();

    charts.att = new Chart($('#chart-att'), {
      type: 'line',
      data: {
        labels: labels,
        datasets: [{
          label: 'Attendance %', data: attPct,
          borderColor: blue, backgroundColor: 'rgba(62,109,204,0.12)',
          fill: true, tension: 0.35, borderWidth: 3,
          pointBackgroundColor: blue, pointRadius: 4, pointHoverRadius: 6
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false },
          tooltip: { callbacks: { label: function (c) { return c.parsed.y + '% present'; } } } },
        scales: {
          y: { min: 0, max: 100, ticks: { callback: function (v) { return v + '%'; } }, grid: { color: grid } },
          x: { grid: { display: false } }
        }
      }
    });

    charts.pay = new Chart($('#chart-pay'), {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: 'Net payout', data: payout,
          backgroundColor: amber, borderRadius: 8, maxBarThickness: 46
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false },
          tooltip: { callbacks: { label: function (c) { return formatINR(c.parsed.y); } } } },
        scales: {
          y: { ticks: { callback: function (v) { return '₹' + (v >= 1000 ? (v / 1000) + 'k' : v); } }, grid: { color: grid } },
          x: { grid: { display: false } }
        }
      }
    });
  }

  /* ===================================================== VIEW: SETTINGS ===== */
  function renderSettings() {
    var s = state.settings;
    var wrap = el('section', { class: 'view view-settings' });
    wrap.appendChild(el('div', { class: 'view-head' },
      '<div><h1 class="view-title">Settings</h1><p class="view-sub">Business preferences (demo)</p></div>'));

    wrap.appendChild(el('div', { class: 'card' }, null)).innerHTML =
      '<form id="settings-form" class="form">' +
        field('Business name', '<input class="inp" name="businessName" value="' + esc(s.businessName) + '">') +
        field('Location', '<input class="inp" name="location" value="' + esc(s.location || '') + '">') +
        '<div class="form-row">' +
          field('Working days / month', '<input class="inp mono" name="workingDays" type="number" min="1" max="31" value="' + s.workingDays + '">') +
          field('Default OT rate (₹/hr)', '<input class="inp mono" name="otRate" type="number" min="0" value="' + s.otRate + '">') +
        '</div>' +
        field('WhatsApp send number', '<input class="inp mono" name="whatsappNumber" value="' + esc(s.whatsappNumber) + '">') +
        '<div class="lang-toggle-wrap"><span class="field-lbl">Language</span>' +
          '<div class="lang-toggle" id="lang-toggle">' +
            '<button type="button" class="lang-opt' + (s.language === 'en' ? ' is-active' : '') + '" data-lang="en">English</button>' +
            '<button type="button" class="lang-opt' + (s.language === 'hi' ? ' is-active' : '') + '" data-lang="hi">हिन्दी</button>' +
          '</div><span class="field-hint">Language switch is a demo stub.</span></div>' +
        '<div class="drawer-actions"><span></span><button type="submit" class="btn btn--primary">Save settings</button></div>' +
      '</form>';

    wrap.appendChild(el('div', { class: 'card danger-card' },
      '<div><div class="danger-card__title">Reset demo</div>' +
      '<div class="danger-card__sub">Wipe your changes and reload the original sample workshop data.</div></div>' +
      '<button class="btn btn--danger-ghost" id="reset-demo-2">Reset demo</button>'));

    root.innerHTML = '';
    root.appendChild(wrap);

    $$('#lang-toggle .lang-opt').forEach(function (b) {
      b.addEventListener('click', function () {
        $$('#lang-toggle .lang-opt').forEach(function (x) { x.classList.remove('is-active'); });
        b.classList.add('is-active');
        b.setAttribute('data-picked', '1');
      });
    });
    $('#settings-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var fd = new FormData($('#settings-form'));
      s.businessName = fd.get('businessName').trim() || s.businessName;
      s.location = fd.get('location').trim();
      s.workingDays = parseInt(fd.get('workingDays'), 10) || s.workingDays;
      s.otRate = parseInt(fd.get('otRate'), 10) || 0;
      s.whatsappNumber = fd.get('whatsappNumber').trim() || s.whatsappNumber;
      var picked = $('#lang-toggle .lang-opt.is-active');
      if (picked) s.language = picked.getAttribute('data-lang');
      save(); toast('Settings saved'); renderSettings();
    });
    $('#reset-demo-2').addEventListener('click', doReset);
  }

  /* ==================================================== Shared UI bits ====== */
  function field(label, control) {
    return '<label class="field"><span class="field-lbl">' + label + '</span>' + control + '</label>';
  }
  function emptyState(title, msg, btnLabel, onClick) {
    var e = el('div', { class: 'empty-state card' });
    e.innerHTML = '<div class="empty-state__ico">📋</div>' +
      '<div class="empty-state__title">' + title + '</div>' +
      '<div class="empty-state__msg">' + msg + '</div>' +
      '<button class="btn btn--primary empty-state__btn">' + btnLabel + '</button>';
    e.querySelector('.empty-state__btn').addEventListener('click', onClick);
    return e;
  }

  /* --- Drawer (slides from right / bottom on mobile) --- */
  function openDrawer(title, bodyHTML) {
    closeDrawer();
    var back = el('div', { class: 'scrim', id: 'drawer-scrim' });
    var drawer = el('div', { class: 'drawer', id: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    drawer.innerHTML = '<div class="drawer__head"><h2 class="drawer__title">' + title + '</h2>' +
      '<button class="icon-btn" id="drawer-close" aria-label="Close">&times;</button></div>' +
      '<div class="drawer__body">' + bodyHTML + '</div>';
    document.body.appendChild(back);
    document.body.appendChild(drawer);
    document.body.classList.add('no-scroll');
    requestAnimationFrame(function () { drawer.classList.add('is-open'); back.classList.add('is-open'); });
    back.addEventListener('click', closeDrawer);
    $('#drawer-close').addEventListener('click', closeDrawer);
    var firstInput = drawer.querySelector('input, select, textarea, button');
    if (firstInput) setTimeout(function () { firstInput.focus(); }, 120);
  }
  function closeDrawer() {
    var d = $('#drawer'), b = $('#drawer-scrim');
    if (d) d.remove();
    if (b) b.remove();
    document.body.classList.remove('no-scroll');
  }

  /* --- Modal (centered, for slip) --- */
  function openModal(bodyHTML) {
    closeModal();
    var back = el('div', { class: 'scrim scrim--modal', id: 'modal-scrim' });
    var modal = el('div', { class: 'modal', id: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Salary slip' });
    modal.innerHTML = '<button class="icon-btn modal__close" id="modal-close" aria-label="Close">&times;</button>' +
      '<div class="modal__body">' + bodyHTML + '</div>';
    document.body.appendChild(back);
    document.body.appendChild(modal);
    document.body.classList.add('no-scroll');
    requestAnimationFrame(function () { modal.classList.add('is-open'); back.classList.add('is-open'); });
    back.addEventListener('click', closeModal);
    $('#modal-close').addEventListener('click', closeModal);
  }
  function closeModal() {
    var m = $('#modal'), b = $('#modal-scrim');
    if (m) m.remove();
    if (b) b.remove();
    document.body.classList.remove('no-scroll');
    if (pendingSalaryRefresh && ui.route === 'salary') { pendingSalaryRefresh = false; renderSalary(); }
  }

  /* --- Toast --- */
  var toastTimer;
  function toast(msg) {
    var t = $('#toast');
    if (!t) { t = el('div', { class: 'toast', id: 'toast' }); document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('is-show'); }, 2200);
  }

  /* --- Reset flow --- */
  function doReset() {
    if (confirm('Reset the demo? This reloads the original Shakti Engineering sample data.')) {
      reseed();
      ui.workerDetailId = null;
      ui.todayDate = todayISO();
      ui.salaryMonth = monthKeyOf(todayISO());
      render();
      toast('Demo reset to sample data');
    }
  }

  /* ============================================================ Router ====== */
  var ROUTES = ['today', 'workers', 'advances', 'salary', 'reports', 'settings'];
  function render() {
    closePopover();
    switch (ui.route) {
      case 'today': renderToday(); break;
      case 'workers': renderWorkers(); break;
      case 'advances': renderAdvances(); break;
      case 'salary': renderSalary(); break;
      case 'reports': renderReports(); break;
      case 'settings': renderSettings(); break;
      default: renderToday();
    }
    syncNav();
    // scroll main content to top on route change
    var main = $('.app-main');
    if (main) main.scrollTop = 0;
  }
  function syncNav() {
    $$('[data-route]').forEach(function (a) {
      var on = a.getAttribute('data-route') === ui.route;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }
  function onHashChange() {
    var h = (location.hash || '#today').replace('#', '');
    if (ROUTES.indexOf(h) === -1) h = 'today';
    if (h !== ui.route) { ui.route = h; ui.workerDetailId = null; }
    else ui.route = h;
    render();
  }

  /* ============================================================ Boot ======== */
  function boot() {
    root = $('#view-root');
    state = load();
    if (!state) reseed();

    ui.todayDate = todayISO();
    ui.salaryMonth = monthKeyOf(todayISO());

    // Business name in banner/sidebar
    var bn = $('#biz-name');
    if (bn) bn.textContent = state.settings.businessName;

    window.addEventListener('hashchange', onHashChange);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeModal(); closeDrawer(); closePopover(); }
    });

    var reset1 = $('#reset-demo');
    if (reset1) reset1.addEventListener('click', doReset);

    onHashChange();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else { boot(); }
})();
