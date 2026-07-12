/* ============================================================================
   StaffBook — Seeded Demo Data (js/data.js)
   ----------------------------------------------------------------------------
   A fictional workshop: "Shakti Engineering Works, Ahmedabad".
   All dates are generated RELATIVE TO TODAY so the demo is never stale.
   Exposes: window.StaffBookSeed.generate()  ->  full seed state object.
   ========================================================================== */
(function () {
  'use strict';

  /* --- Small seeded PRNG so a single generation run is self-consistent ----- */
  function mulberry32(seed) {
    return function () {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* --- Date helpers --------------------------------------------------------- */
  function pad(n) { return String(n).padStart(2, '0'); }
  function ymd(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function addDays(d, n) {
    const c = new Date(d);
    c.setDate(c.getDate() + n);
    return c;
  }
  function monthKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1); }

  /* --- The workforce of Shakti Engineering Works ---------------------------- */
  const WORKER_DEFS = [
    { name: 'Rajesh Patel',      role: 'Welder',    wage: 750, phone: '9825012345' },
    { name: 'Suresh Yadav',      role: 'Helper',    wage: 450, phone: '9825023456' },
    { name: 'Mahesh Prajapati',  role: 'Machinist', wage: 800, phone: '9825034567' },
    { name: 'Dinesh Solanki',    role: 'Driver',    wage: 600, phone: '9825045678' },
    { name: 'Vikram Chauhan',    role: 'Welder',    wage: 700, phone: '9825056789' },
    { name: 'Ramesh Thakor',     role: 'Helper',    wage: 420, phone: '9825067890' },
    { name: 'Kiran Makwana',     role: 'Fitter',    wage: 650, phone: '9825078901' },
    { name: 'Bharat Rathod',     role: 'Machinist', wage: 850, phone: '9825089012' },
    { name: 'Ashok Vaghela',     role: 'Helper',    wage: 450, phone: '9825090123' },
    { name: 'Prakash Parmar',    role: 'Painter',   wage: 550, phone: '9825101234' },
    { name: 'Sanjay Dabhi',      role: 'Welder',    wage: 720, phone: '9825112345' },
    { name: 'Manoj Chavda',      role: 'Helper',    wage: 430, phone: '9825123456' },
    { name: 'Naresh Baraiya',    role: 'Fitter',    wage: 680, phone: '9825134567' },
    { name: 'Jayesh Zala',       role: 'Driver',    wage: 620, phone: '9825145678' },
    { name: 'Amit Damor',        role: 'Machinist', wage: 900, phone: '9825156789' }
  ];

  const ADVANCE_NOTES = [
    'Medical emergency', 'Festival advance', 'School fees', 'House rent',
    'Family function', 'Diwali advance', 'Personal', 'Travel to village',
    'Bike repair', 'Ration'
  ];

  function generate() {
    const rand = mulberry32(20260712);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    /* --- Workers (with staggered joining dates) --- */
    const workers = WORKER_DEFS.map(function (w, i) {
      // Joined between ~14 and ~5 months ago so they all have history.
      const monthsAgo = 5 + Math.floor(rand() * 9);
      const jd = new Date(today);
      jd.setMonth(jd.getMonth() - monthsAgo);
      jd.setDate(1 + Math.floor(rand() * 20));
      return {
        id: 'WK-' + pad(i + 1),
        name: w.name,
        role: w.role,
        wage: w.wage,
        phone: w.phone,
        joiningDate: ymd(jd),
        active: true
      };
    });

    /* --- Per-worker present-rate profile (couple of habitual absentees) --- */
    const profile = {};
    workers.forEach(function (w, i) {
      let rate = 0.86 + rand() * 0.09;          // most: 86%-95%
      if (i === 5) rate = 0.72;                  // Ramesh Thakor — habitual
      if (i === 11) rate = 0.75;                 // Manoj Chavda  — habitual
      profile[w.id] = rate;
    });

    /* --- Attendance for the last ~45 days (Sundays are holidays) --- */
    const attendance = {}; // { 'YYYY-MM-DD': { 'WK-01': {status,ot} } }
    for (let dOff = 45; dOff >= 0; dOff--) {
      const day = addDays(today, -dOff);
      if (day.getDay() === 0) continue;          // Sunday off
      const key = ymd(day);
      // Don't pre-mark today or the future — owner marks "today" live in demo.
      if (dOff === 0) continue;
      const dayRec = {};
      workers.forEach(function (w) {
        // Skip days before this worker joined.
        if (key < w.joiningDate) return;
        const r = rand();
        const p = profile[w.id];
        let status;
        if (r < p) status = 'P';
        else if (r < p + 0.06) status = 'H';
        else status = 'A';
        const rec = { status: status };
        // Overtime happens on ~18% of present days, 1-3 hrs.
        if (status === 'P' && rand() < 0.18) {
          rec.ot = 1 + Math.floor(rand() * 3);
        }
        dayRec[w.id] = rec;
      });
      attendance[key] = dayRec;
    }

    /* --- Advances (udhaar) : 8-10 entries over the last ~40 days --- */
    const advances = [];
    const advCount = 9;
    for (let i = 0; i < advCount; i++) {
      const w = workers[Math.floor(rand() * workers.length)];
      const daysBack = Math.floor(rand() * 40);
      const amt = (1 + Math.floor(rand() * 10)) * 500; // 500-5000
      const adate = addDays(today, -daysBack);
      advances.push({
        id: 'ADV-' + pad(i + 1),
        workerId: w.id,
        amount: Math.min(amt, 5000),
        date: ymd(adate),
        note: ADVANCE_NOTES[i % ADVANCE_NOTES.length]
      });
    }
    advances.sort(function (a, b) { return a.date < b.date ? 1 : -1; });

    /* --- Paid slips: last month, 2 workers already paid --- */
    const lastMonth = new Date(today);
    lastMonth.setDate(1);
    lastMonth.setMonth(lastMonth.getMonth() - 1);
    const lmKey = monthKey(lastMonth);
    const paid = {};
    paid[lmKey] = {};
    paid[lmKey][workers[0].id] = true;
    paid[lmKey][workers[2].id] = true;

    /* --- Settings --- */
    const settings = {
      businessName: 'Shakti Engineering Works',
      location: 'Ahmedabad',
      workingDays: 26,          // paid days per month baseline
      otRate: 80,               // ₹ per overtime hour
      whatsappNumber: '919999999999',
      language: 'en'
    };

    return {
      version: 3,
      seededAt: ymd(today),
      workers: workers,
      attendance: attendance,
      advances: advances,
      paid: paid,
      settings: settings
    };
  }

  window.StaffBookSeed = { generate: generate };
})();
