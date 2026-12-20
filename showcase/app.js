/* Ayojak showcase. Vanilla JS, no dependencies. */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- theme: Auto -> Light -> Dark ---------- */
  const root = document.documentElement;
  const themeBtn = $('#themeBtn');
  const themeNames = { auto: 'Auto', light: 'Light', dark: 'Dark' };
  const applyTheme = (t, save) => {
    root.dataset.theme = t;
    if (themeBtn) themeBtn.textContent = 'Theme: ' + themeNames[t];
    if (save) { try { localStorage.setItem('ayojak-theme', t); } catch (e) {} }
  };
  applyTheme(themeNames[root.dataset.theme] ? root.dataset.theme : 'auto', false);
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const order = ['auto', 'light', 'dark'];
      const next = order[(order.indexOf(root.dataset.theme || 'auto') + 1) % order.length];
      applyTheme(next, true);
    });
  }

  /* ---------- mobile menu ---------- */
  const menuBtn = $('#menuBtn');
  const navLinks = $('#navLinks');
  const closeMenu = () => {
    if (!navLinks) return;
    navLinks.classList.remove('open');
    if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
  };
  if (menuBtn && navLinks) {
    menuBtn.addEventListener('click', () => {
      const open = navLinks.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', String(open));
    });
    navLinks.addEventListener('click', e => { if (e.target.closest('a')) closeMenu(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
  }

  /* ---------- active nav link ---------- */
  const navMap = new Map();
  $$('.navlinks a').forEach(a => {
    const id = a.getAttribute('href');
    if (id && id.startsWith('#')) {
      const sec = $(id);
      if (sec) navMap.set(sec, a);
    }
  });
  if (navMap.size && 'IntersectionObserver' in window) {
    const navIO = new IntersectionObserver(entries => {
      entries.forEach(en => {
        if (en.isIntersecting) {
          navMap.forEach(a => a.classList.remove('on'));
          navMap.get(en.target)?.classList.add('on');
        }
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    navMap.forEach((a, sec) => navIO.observe(sec));
  }

  /* ---------- slideshow ---------- */
  const tabs = $$('.tab');
  const panels = $$('.slide');
  const progress = $('#progressBar');
  const tabCount = $('#tabCount');
  const shot = $('#shot');
  let cur = 0;
  let timer = null;
  let paused = false;

  const pad = n => String(n).padStart(2, '0');
  const paint = i => {
    cur = (i + panels.length) % panels.length;
    tabs.forEach((t, j) => {
      const on = j === cur;
      t.classList.toggle('on', on);
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    });
    panels.forEach((p, j) => p.classList.toggle('on', j === cur));
    if (progress) progress.style.width = ((cur + 1) / panels.length) * 100 + '%';
    if (tabCount) tabCount.textContent = pad(cur + 1) + ' / ' + pad(panels.length);
  };
  const stopAuto = () => { paused = true; clearInterval(timer); };
  const startAuto = () => {
    clearInterval(timer);
    if (reduced || paused || !panels.length) return;
    timer = setInterval(() => paint(cur + 1), 5200);
  };
  const go = (i, user) => { paint(i); if (user) stopAuto(); startAuto(); };

  tabs.forEach((t, i) => {
    t.addEventListener('click', () => go(i, true));
    t.addEventListener('keydown', e => {
      const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      let n = i;
      if (e.key === 'ArrowRight') n = (i + 1) % tabs.length;
      if (e.key === 'ArrowLeft') n = (i - 1 + tabs.length) % tabs.length;
      if (e.key === 'Home') n = 0;
      if (e.key === 'End') n = tabs.length - 1;
      go(n, true);
      tabs[n].focus();
    });
  });
  if (shot) {
    shot.addEventListener('mouseenter', () => clearInterval(timer));
    shot.addEventListener('mouseleave', () => { if (!paused) startAuto(); });
    shot.addEventListener('focusin', () => clearInterval(timer));
    shot.addEventListener('focusout', () => { if (!paused) startAuto(); });
    if ('IntersectionObserver' in window) {
      const visibleIO = new IntersectionObserver(entries => {
        entries.forEach(en => {
          if (en.isIntersecting) { if (!paused) startAuto(); }
          else clearInterval(timer);
        });
      }, { threshold: 0.25 });
      visibleIO.observe(shot);
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearInterval(timer); else startAuto(); });
  paint(0);
  startAuto();

  /* ---------- reveal on scroll ---------- */
  const reveals = $$('.reveal');
  if ('IntersectionObserver' in window && !reduced) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(en => {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px' });
    reveals.forEach(el => io.observe(el));
  } else {
    reveals.forEach(el => el.classList.add('in'));
  }

  /* ---------- scroll-drawn journey line ---------- */
  const journey = $('#journeyPath');
  if (journey) {
    const len = journey.getTotalLength();
    journey.style.strokeDasharray = String(len);
    journey.style.strokeDashoffset = String(len);
    const draw = () => {
      const r = journey.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (window.innerHeight - r.top) / (window.innerHeight * 0.85)));
      journey.style.strokeDashoffset = String(len * (1 - p));
    };
    window.addEventListener('scroll', draw, { passive: true });
    window.addEventListener('resize', draw, { passive: true });
    draw();
  }

  /* ---------- screenshot scale on scroll ---------- */
  if (shot && !reduced) {
    let raf = 0;
    const scale = () => {
      raf = 0;
      if (window.innerWidth < 900) { shot.style.transform = ''; return; }
      const r = shot.getBoundingClientRect();
      const s = 0.94 + 0.06 * Math.min(1, Math.max(0, (window.innerHeight * 0.9 - r.top) / 650));
      shot.style.transform = 'scale(' + s.toFixed(3) + ')';
    };
    window.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(scale); }, { passive: true });
    window.addEventListener('resize', scale, { passive: true });
    scale();
  }

  /* ---------- counters ---------- */
  const stats = $('.stats');
  const runCounters = () => {
    $$('[data-count]').forEach(el => {
      const end = Number(el.dataset.count) || 0;
      if (reduced) { el.textContent = String(end); return; }
      const t0 = performance.now();
      const tick = t => {
        const k = Math.min(1, (t - t0) / 1100);
        el.textContent = String(Math.round(end * (1 - Math.pow(1 - k, 3))));
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  };
  if (stats && 'IntersectionObserver' in window) {
    const statIO = new IntersectionObserver(entries => {
      if (entries.some(en => en.isIntersecting)) { runCounters(); statIO.disconnect(); }
    }, { threshold: 0.3 });
    statIO.observe(stats);
  } else {
    runCounters();
  }

  /* ---------- Allow / Deny demo ---------- */
  document.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const card = btn.closest('.need, .guardcard');
    if (!card) return;

    if (btn.classList.contains('js-allow') || btn.classList.contains('js-deny')) {
      const allow = btn.classList.contains('js-allow');
      card.querySelectorAll('.js-allow, .js-deny').forEach(b => {
        b.disabled = true;
        if (b === btn) b.textContent = allow ? '✓ Allowed' : '✕ Denied';
      });
      const status = card.querySelector('.gc-status, .aw-status');
      if (status) {
        status.textContent = allow
          ? 'Allowed. The command runs, and the agent gets the result.'
          : 'Denied. The command does not run, and the agent is told why.';
        status.classList.remove('ok', 'no');
        status.classList.add(allow ? 'ok' : 'no');
      }
      const reset = card.querySelector('.js-reset');
      if (reset) reset.hidden = false;
    }

    if (btn.classList.contains('js-reset')) {
      card.querySelectorAll('.js-allow, .js-deny').forEach(b => {
        b.disabled = false;
        b.textContent = b.classList.contains('js-allow') ? 'Allow' : 'Deny';
      });
      const status = card.querySelector('.gc-status, .aw-status');
      if (status) {
        status.textContent = 'Needs You → your answer is sent back to the agent.';
        status.classList.remove('ok', 'no');
      }
      btn.hidden = true;
    }
  });

  /* ---------- copy buttons ---------- */
  $$('.copy').forEach(btn => {
    btn.addEventListener('click', async () => {
      const code = btn.parentElement?.querySelector('code');
      if (!code) return;
      const text = code.innerText;
      let ok = false;
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch (err) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { ok = document.execCommand('copy'); } catch (e2) {}
        ta.remove();
      }
      if (!ok) {
        const range = document.createRange();
        range.selectNodeContents(code);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
      btn.textContent = ok ? 'Copied' : 'Press Ctrl+C';
      setTimeout(() => { btn.textContent = 'Copy'; }, 2200);
    });
  });

  /* ---------- draggable app previews, with wires that follow ---------- */
  const canvases = $$('.aw-cv');

  const updateWires = canvas => {
    const cr = canvas.getBoundingClientRect();
    if (!cr.width || !canvas.clientWidth) return;
    const k = cr.width / canvas.clientWidth; // the shot scales on scroll
    const nodes = [...canvas.querySelectorAll('.anode')];
    const box = el => {
      const r = el.getBoundingClientRect();
      return {
        left: (r.left - cr.left) / k, right: (r.right - cr.left) / k,
        top: (r.top - cr.top) / k, bottom: (r.bottom - cr.top) / k,
        cx: ((r.left + r.right) / 2 - cr.left) / k,
        cy: ((r.top + r.bottom) / 2 - cr.top) / k,
      };
    };
    canvas.querySelectorAll('.aww').forEach(path => {
      const a = nodes[Number(path.dataset.a)];
      const b = nodes[Number(path.dataset.b)];
      if (!a || !b || !a.getBoundingClientRect().width || !b.getBoundingClientRect().width) {
        path.style.display = 'none';
        return;
      }
      path.style.display = '';
      const A = box(a);
      const B = box(b);
      let d;
      if (B.cx > A.right + 10) {
        const dx = Math.max(30, (B.left - A.right) * 0.5);
        d = `M${A.right} ${A.cy} C${A.right + dx} ${A.cy}, ${B.left - dx} ${B.cy}, ${B.left} ${B.cy}`;
      } else if (B.cy >= A.cy) {
        const dy = Math.max(30, (B.top - A.bottom) * 0.5);
        d = `M${A.cx} ${A.bottom} C${A.cx} ${A.bottom + dy}, ${B.cx} ${B.top - dy}, ${B.cx} ${B.top}`;
      } else {
        const dy = Math.max(30, (A.top - B.bottom) * 0.5);
        d = `M${A.cx} ${A.top} C${A.cx} ${A.top - dy}, ${B.cx} ${B.bottom + dy}, ${B.cx} ${B.bottom}`;
      }
      path.setAttribute('d', d);
    });
  };

  let zTop = 6;
  canvases.forEach(canvas => {
    updateWires(canvas);
    if ('ResizeObserver' in window) new ResizeObserver(() => updateWires(canvas)).observe(canvas);

    canvas.querySelectorAll('.anode').forEach(node => {
      const handle = node.querySelector('.nhd');
      if (!handle) return;
      handle.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        const cr = canvas.getBoundingClientRect();
        const nr = node.getBoundingClientRect();
        if (!cr.width) return;
        e.preventDefault();
        stopAuto();
        const k = cr.width / canvas.clientWidth;
        const startL = (nr.left - cr.left) / k;
        const startT = (nr.top - cr.top) / k;
        const sx = e.clientX;
        const sy = e.clientY;
        node.style.left = startL + 'px';
        node.style.top = startT + 'px';
        node.style.right = 'auto';
        node.style.bottom = 'auto';
        node.style.zIndex = String(++zTop);
        node.classList.add('dragging');
        try { handle.setPointerCapture(e.pointerId); } catch (err) {}

        const move = ev => {
          const maxL = Math.max(0, canvas.clientWidth - node.offsetWidth);
          const maxT = Math.max(0, canvas.clientHeight - node.offsetHeight);
          node.style.left = Math.max(0, Math.min(maxL, startL + (ev.clientX - sx) / k)) + 'px';
          node.style.top = Math.max(0, Math.min(maxT, startT + (ev.clientY - sy) / k)) + 'px';
          updateWires(canvas);
        };
        const end = () => {
          node.classList.remove('dragging');
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', end);
          handle.removeEventListener('pointercancel', end);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
      });
    });
  });
  window.addEventListener('resize', () => canvases.forEach(updateWires), { passive: true });
})();
