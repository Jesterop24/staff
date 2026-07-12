/* ============================================================================
   StaffBook — Landing Animations (js/landing.js)
   GSAP + ScrollTrigger. prefers-reduced-motion fully respected.
   ========================================================================== */
(function () {
  'use strict';

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* --------------------------------------------------- Navbar behaviour --- */
  var nav = document.getElementById('nav');
  var burger = document.getElementById('nav-burger');
  var mobile = document.getElementById('nav-mobile');

  function onScroll() {
    if (window.scrollY > 16) nav.classList.add('is-scrolled');
    else nav.classList.remove('is-scrolled');
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  if (burger && mobile) {
    burger.addEventListener('click', function () {
      var open = mobile.classList.toggle('is-open');
      burger.classList.toggle('is-open', open);
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    mobile.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () {
        mobile.classList.remove('is-open');
        burger.classList.remove('is-open');
        burger.setAttribute('aria-expanded', 'false');
      });
    });
  }

  /* --------------------------------------------------- FAQ accordion ------ */
  document.querySelectorAll('.acc__item').forEach(function (item) {
    var q = item.querySelector('.acc__q');
    var a = item.querySelector('.acc__a');
    q.addEventListener('click', function () {
      var open = item.classList.toggle('is-open');
      q.setAttribute('aria-expanded', open ? 'true' : 'false');
      a.style.maxHeight = open ? a.scrollHeight + 'px' : '0px';
    });
  });

  /* --------------------------------------------------- Reveal fallback ---- */
  // If GSAP is unavailable (offline CDN), use IntersectionObserver so content
  // never stays hidden.
  function fallbackReveal() {
    var els = document.querySelectorAll('.reveal');
    if (reduced || !('IntersectionObserver' in window)) {
      els.forEach(function (e) { e.classList.add('is-in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
      });
    }, { threshold: 0, rootMargin: '0px 0px 5% 0px' });
    els.forEach(function (e) { io.observe(e); });
    // Safety net: in this degraded (no-GSAP) path, guarantee nothing stays
    // permanently invisible — reveal anything still hidden shortly after load
    // and again if the tab was backgrounded during initial paint.
    var sweep = function () {
      document.querySelectorAll('.reveal:not(.is-in)').forEach(function (e) {
        e.classList.add('is-in');
      });
    };
    window.addEventListener('load', function () { setTimeout(sweep, 1200); });
  }

  var hasGSAP = typeof window.gsap !== 'undefined';

  if (!hasGSAP) {
    fallbackReveal();
    return; // nothing else to animate without GSAP
  }

  var gsap = window.gsap;
  if (window.ScrollTrigger) gsap.registerPlugin(window.ScrollTrigger);

  if (reduced) {
    // Respect reduced motion: reveal everything, skip motion.
    document.querySelectorAll('.reveal').forEach(function (e) { e.classList.add('is-in'); });
    return;
  }

  /* --------------------------------------------------- Hero split reveal -- */
  var heroLines = document.querySelectorAll('.hero__title .line');
  gsap.set(heroLines, { yPercent: 115, opacity: 0 });
  var tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
  tl.to(heroLines, { yPercent: 0, opacity: 1, duration: 0.85, stagger: 0.09 }, 0.1)
    .from('.hero__eyebrow', { y: 16, opacity: 0, duration: 0.6 }, 0.1)
    .from('.hero__sub', { y: 18, opacity: 0, duration: 0.7 }, 0.5)
    .from('.hero__cta > *', { y: 18, opacity: 0, duration: 0.6, stagger: 0.1 }, 0.7)
    .from('.hero__trust', { y: 14, opacity: 0, duration: 0.6 }, 0.85)
    .from('.phone', { y: 40, opacity: 0, duration: 0.9 }, 0.4)
    .from('.mini-slip', { y: 30, opacity: 0, scale: 0.92, duration: 0.7 }, 0.85);

  /* --------------------------------------------------- Gentle float ------- */
  gsap.to('#phone', { y: -16, duration: 3.2, ease: 'sine.inOut', yoyo: true, repeat: -1 });
  gsap.to('#mini-slip', { y: 14, duration: 2.6, ease: 'sine.inOut', yoyo: true, repeat: -1, delay: 0.4 });

  /* --------------------------------------------------- Parallax on scroll - */
  if (window.ScrollTrigger) {
    gsap.to('.hero__visual', {
      y: -60, ease: 'none',
      scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: 0.6 }
    });

    /* Reveal fade-ups */
    gsap.utils.toArray('.reveal').forEach(function (el) {
      gsap.fromTo(el, { y: 30, opacity: 0 }, {
        y: 0, opacity: 1, duration: 0.7, ease: 'power2.out',
        scrollTrigger: { trigger: el, start: 'top 88%', toggleActions: 'play none none none' }
      });
      // ensure class present so reduced-motion CSS never re-hides
      el.classList.add('is-in');
    });

    /* Steps connecting line fill */
    var fill = document.getElementById('steps-fill');
    if (fill) {
      gsap.to(fill, {
        width: '100%', ease: 'none',
        scrollTrigger: { trigger: '#steps', start: 'top 70%', end: 'bottom 60%', scrub: 0.5 }
      });
    }
  } else {
    fallbackReveal();
  }
})();
