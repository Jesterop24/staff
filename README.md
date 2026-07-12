# StaffBook 🧾

**Attendance. Advances. Salary slips. Sorted.**

A SaaS concept for Indian small businesses — workshops, factories, shops,
contractors and restaurants — to manage worker **attendance**, **advances (udhaar)**,
and auto-generate **monthly salary slips sent on WhatsApp**.

A portfolio project by **Henil Parekh**.

## What's inside

| Part | File | Description |
|------|------|-------------|
| Landing page | `index.html` | Product marketing site (hero, features, pricing, FAQ) |
| Demo app | `app.html` | Fully working front-end demo with seeded data |
| Landing styles | `css/landing.css` | |
| App styles | `css/app.css` | Mobile-first, big tap targets |
| Landing animations | `js/landing.js` | GSAP + ScrollTrigger |
| App logic | `js/app.js` | State object + `localStorage` persistence |
| Seed data | `js/data.js` | A fictional workshop, generated **relative to today** |

## The demo app

Open `app.html` — it loads a fictional workshop, **Shakti Engineering Works
(Ahmedabad)**, with 15 workers and ~45 days of realistic attendance history.

- **Today** — one-tap attendance (Present / Half-day / Absent) + per-worker overtime
- **Workers** — roster, add/edit, per-worker calendar & projected salary
- **Advances** — log udhaar, running balance per worker
- **Salary** — auto-computes every worker's pay, opens a rendered slip, and
  **sends it on WhatsApp** (the demo's magic moment)
- **Reports** — attendance-trend and payout charts (Chart.js)
- **Settings** — business preferences + reset demo

Everything persists to your browser's `localStorage`. **Reset demo** reseeds it.

## Tech

Plain HTML/CSS/JS — **zero build step**. CDN-only dependencies:
GSAP + ScrollTrigger (landing), Chart.js (app), Google Fonts.

## Deploy

Static and zero-config. Drop the folder on **Vercel** or **Netlify**, or:

```bash
npx serve .        # or: python3 -m http.server
```

Then open `http://localhost:3000`.
