(() => {
  const N8N_WEBHOOK_URL = 'https://n8n.dotincbr.com.br/webhook/leads-site';

  const ACT_RANGES = [
    [0.0, 0.24],
    [0.24, 0.52],
    [0.52, 0.78],
    [0.78, 1.01]
  ];
  const ACT_TARGETS = [0.02, 0.36, 0.65, 0.92];
  const CODE_STAGE_LABELS = {
    1: 'Etapa 01 · Captura ativa',
    2: 'Etapa 02 · Orquestração em paralelo',
    3: 'Etapa 03 · Confirmação WhatsApp'
  };

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = document.getElementById('cinema-canvas');
  const ctx = canvas ? canvas.getContext('2d', { alpha: false }) : null;
  const stage = document.getElementById('cinema-stage');
  const mainEl = document.querySelector('main');
  const header = document.getElementById('site-header');
  const scrollCue = document.getElementById('scroll-cue');
  const sceneIndexEl = document.getElementById('scene-index');
  const waFloat = document.getElementById('wa-float');
  const acts = Array.from(document.querySelectorAll('.act'));
  const railSteps = Array.from(document.querySelectorAll('.rail-step'));

  // ==========================================
  // 1. FULL-PAGE VERTICAL TRANSITION CANVAS ENGINE
  //    Reads assets/media-manifest.json (with built-in fallback for 207 Desktop / 148 Mobile WebP frames)
  // ==========================================
  const DEFAULT_MANIFEST = {
    mode: 'frames',
    poster: './assets/poster.webp',
    bgColor: '#201E1A',
    desktop: { pathPattern: './assets/frames/desktop/frame_{index}.webp', count: 207, pad: 4 },
    mobile: { pathPattern: './assets/frames/mobile/frame_{index}.webp', count: 148, pad: 4 }
  };

  let frameUrls = [];
  let frames = [];
  let posterImg = null;
  let bgFill = '#201E1A';

  let currentProgress = 0;
  let targetProgress = 0;
  let lastDrawnIdx = -1;
  let lastViewportW = 0;
  let lastViewportH = 0;
  let activeAct = 0;
  let rafId = null;
  let lenis = null;

  function resizeCanvas(force = false) {
    if (!canvas || !ctx) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Ignore mobile URL-bar height micro-resizes during scroll to prevent canvas flicker
    if (!force && lastViewportW && Math.abs(vw - lastViewportW) <= 1 && Math.abs(vh - lastViewportH) < 150) {
      return;
    }
    lastViewportW = vw;
    lastViewportH = vh;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(vw * dpr);
    canvas.height = Math.floor(vh * dpr);
    lastDrawnIdx = -1;
    renderFrame(currentProgress, true);
  }

  function findNearestLoadedImage(idx) {
    const direct = frames[idx];
    if (direct && direct.complete && direct.naturalWidth) return direct;

    for (let offset = 1; offset < frames.length; offset++) {
      const prev = frames[idx - offset];
      if (prev && prev.complete && prev.naturalWidth) return prev;
      const next = frames[idx + offset];
      if (next && next.complete && next.naturalWidth) return next;
    }

    if (posterImg && posterImg.complete && posterImg.naturalWidth) return posterImg;
    return null;
  }

  function renderFrame(progress, force = false) {
    if (!canvas || !ctx) return;
    const p = Math.max(0, Math.min(1, progress));
    const total = Math.max(1, frameUrls.length);
    const idx = Math.min(total - 1, Math.round(p * (total - 1)));

    if (!force && idx === lastDrawnIdx) return;

    const img = findNearestLoadedImage(idx);
    ctx.fillStyle = bgFill;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!img) return;

    const cw = canvas.width;
    const ch = canvas.height;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;

    // Portrait mobile frames are native 540x960 (center at 0.5); landscape poster in portrait shifts focal right (0.64)
    const isPortraitViewport = ch > cw;
    const isLandscapeImg = iw > ih;
    const scale = Math.max(cw / iw, ch / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const focalX = isPortraitViewport && isLandscapeImg ? 0.64 : 0.5;
    const dx = (cw - dw) * focalX;
    const dy = (ch - dh) * 0.5;

    ctx.drawImage(img, dx, dy, dw, dh);
    lastDrawnIdx = idx;
  }

  function scheduleRender() {
    if (prefersReducedMotion) {
      currentProgress = targetProgress;
      renderFrame(currentProgress);
      return;
    }
    if (rafId !== null) return;
    rafId = requestAnimationFrame(tick);
  }

  function tick() {
    rafId = null;
    const diff = targetProgress - currentProgress;
    if (Math.abs(diff) > 0.0003) {
      currentProgress += diff * 0.16;
      renderFrame(currentProgress);
      scheduleRender();
    } else if (currentProgress !== targetProgress) {
      currentProgress = targetProgress;
      renderFrame(currentProgress);
    }
  }

  function loadImage(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(img);
      img.src = src;
    });
  }

  function buildFrameUrlsFromSet(set) {
    if (Array.isArray(set.frames) && set.frames.length > 0) {
      return set.frames;
    }
    const count = Number(set.count || 0);
    const pad = Number(set.pad || 4);
    const pattern = String(set.pathPattern || '');
    if (!count || !pattern) return [];

    return Array.from({ length: count }, (_, i) => {
      const num = String(i + 1).padStart(pad, '0');
      return pattern.replace('{index}', num);
    });
  }

  async function initFrames() {
    let manifest = DEFAULT_MANIFEST;

    try {
      const res = await fetch('./assets/media-manifest.json');
      if (res.ok) {
        const remote = await res.json();
        if (remote && remote.mode === 'frames' && remote.desktop && remote.mobile) {
          manifest = remote;
        }
      }
    } catch {
      // Uses DEFAULT_MANIFEST seamlessly (works on file:// too)
    }

    const posterUrl = manifest.poster || './assets/poster.webp';
    if (manifest.bgColor) bgFill = manifest.bgColor;

    const isMobile = window.innerWidth <= 768;
    const set = isMobile ? manifest.mobile : manifest.desktop;
    frameUrls = buildFrameUrlsFromSet(set);
    frames = new Array(frameUrls.length);

    // 1. Instant poster first paint
    posterImg = await loadImage(posterUrl);
    renderFrame(currentProgress, true);

    // 2. Priority preload first 18 frames (hero opening)
    const priority = Math.min(18, frameUrls.length);
    await Promise.all(
      frameUrls.slice(0, priority).map(async (u, idx) => {
        frames[idx] = await loadImage(u);
      })
    );
    renderFrame(currentProgress, true);

    // 3. Keyframe stride across the full page (every 10th frame) for instant scrubbing anywhere
    const strideIndices = [];
    for (let i = priority; i < frameUrls.length; i += 10) {
      strideIndices.push(i);
    }
    await Promise.all(
      strideIndices.map(async (idx) => {
        frames[idx] = await loadImage(frameUrls[idx]);
      })
    );
    renderFrame(currentProgress, true);

    // 4. Background batch preload remaining frames
    const remaining = [];
    for (let i = priority; i < frameUrls.length; i++) {
      if (!frames[i]) remaining.push(i);
    }

    for (let i = 0; i < remaining.length; i += 12) {
      const batch = remaining.slice(i, i + 12);
      await Promise.all(
        batch.map(async (idx) => {
          frames[idx] = await loadImage(frameUrls[idx]);
        })
      );
      renderFrame(currentProgress, true);
    }
  }

  // ==========================================
  // 2. HERO ACTS, FULL-PAGE PROGRESS & PIPELINE SYNC
  // ==========================================
  function updateActs(heroProgress) {
    let nextAct = 0;
    for (let i = 0; i < ACT_RANGES.length; i++) {
      if (heroProgress >= ACT_RANGES[i][0] && heroProgress < ACT_RANGES[i][1]) {
        nextAct = i;
        break;
      }
    }

    if (nextAct !== activeAct) {
      activeAct = nextAct;
      acts.forEach((el, idx) => el.classList.toggle('is-active', idx === activeAct));
      railSteps.forEach((btn, idx) => btn.classList.toggle('is-active', idx === activeAct));
      if (sceneIndexEl) {
        sceneIndexEl.textContent = String(activeAct + 1).padStart(2, '0');
      }
    }

    if (scrollCue) {
      scrollCue.classList.toggle('is-hidden', heroProgress > 0.05);
    }
  }

  function computeScrollMetrics() {
    const scrollY = window.scrollY || window.pageYOffset || 0;
    const vh = window.innerHeight || 1;

    // Full-page progress (from top of page to bottom of <main>)
    const mainEnd = mainEl ? mainEl.offsetTop + mainEl.offsetHeight - vh : document.documentElement.scrollHeight - vh;
    const totalScrollable = Math.max(1, mainEnd);
    const fullProgress = Math.max(0, Math.min(1, scrollY / totalScrollable));

    // Hero stage progress (drives the 4 hero text acts)
    let heroProgress = 0;
    if (stage) {
      const heroScrollable = Math.max(1, stage.offsetHeight - vh);
      heroProgress = Math.max(0, Math.min(1, (scrollY - stage.offsetTop) / heroScrollable));
    }

    targetProgress = fullProgress;
    updateActs(heroProgress);
    scheduleRender();

    // Switch vignette scrim smoothly when entering lower sections
    const pastHero = stage ? stage.getBoundingClientRect().bottom <= vh * 0.55 : scrollY > vh;
    document.body.dataset.scrollZone = pastHero ? 'sections' : 'hero';
    header?.classList.toggle('is-scrolled', pastHero);
    waFloat?.classList.toggle('is-visible', pastHero);
  }

  // Synchronized Pipeline Steps <-> Sticky Code Blocks
  const pipeSteps = Array.from(document.querySelectorAll('.pipe-step'));
  const codeBlocks = Array.from(document.querySelectorAll('.code-block'));
  const codeStageLabel = document.getElementById('code-stage-label');

  function setActiveCodeBlock(blockNum) {
    pipeSteps.forEach((step) => {
      step.classList.toggle('is-lit', Number(step.dataset.codeBlock) <= blockNum);
    });
    codeBlocks.forEach((block) => {
      block.classList.toggle('is-active', Number(block.dataset.block) === blockNum);
    });
    if (codeStageLabel && CODE_STAGE_LABELS[blockNum]) {
      codeStageLabel.innerHTML = `<i class="fa-solid fa-circle-check" aria-hidden="true"></i> ${CODE_STAGE_LABELS[blockNum]}`;
    }
  }

  pipeSteps.forEach((step) => {
    step.addEventListener('click', () => {
      setActiveCodeBlock(Number(step.dataset.codeBlock || 1));
    });
  });

  function initScrollAndAnimations() {
    const hasGSAP = typeof window.gsap !== 'undefined' && typeof window.ScrollTrigger !== 'undefined';
    if (hasGSAP) {
      window.gsap.registerPlugin(window.ScrollTrigger);
    }

    if (!prefersReducedMotion && typeof window.Lenis !== 'undefined') {
      lenis = new window.Lenis({
        duration: 1.05,
        smoothWheel: true,
        touchMultiplier: 1.3
      });

      lenis.on('scroll', () => {
        computeScrollMetrics();
        if (hasGSAP) window.ScrollTrigger.update();
      });

      if (hasGSAP) {
        window.gsap.ticker.add((time) => lenis.raf(time * 1000));
        window.gsap.ticker.lagSmoothing(0);
      } else {
        const raf = (t) => {
          lenis.raf(t);
          requestAnimationFrame(raf);
        };
        requestAnimationFrame(raf);
      }
    }

    window.addEventListener('scroll', computeScrollMetrics, { passive: true });
    computeScrollMetrics();

    const railFill = document.getElementById('timeline-rail-fill');

    if (hasGSAP && !prefersReducedMotion) {
      // Compositor-only scaleY rail fill
      if (railFill) {
        window.gsap.to(railFill, {
          scaleY: 1,
          ease: 'none',
          scrollTrigger: {
            trigger: '#como-funciona',
            start: 'top 45%',
            end: 'bottom 65%',
            scrub: 0.4
          }
        });
      }

      pipeSteps.forEach((step) => {
        const num = Number(step.dataset.codeBlock || 1);
        window.ScrollTrigger.create({
          trigger: step,
          start: 'top 58%',
          end: 'bottom 42%',
          onEnter: () => setActiveCodeBlock(num),
          onEnterBack: () => setActiveCodeBlock(num)
        });
      });
    } else {
      if (railFill) railFill.style.transform = 'scaleY(1)';
      setActiveCodeBlock(1);
    }

    // Progress rail jump
    railSteps.forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.goto || 0);
        const scrollable = Math.max(1, stage.offsetHeight - window.innerHeight);
        const destY = stage.offsetTop + scrollable * ACT_TARGETS[idx];
        if (lenis) {
          lenis.scrollTo(destY, { duration: 0.95 });
        } else {
          window.scrollTo({ top: destY, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
        }
      });
    });

    // Smooth anchor navigation
    document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
      anchor.addEventListener('click', (e) => {
        const href = anchor.getAttribute('href');
        if (!href || href === '#') return;
        const target = document.querySelector(href);
        if (!target) return;
        e.preventDefault();
        if (lenis) {
          lenis.scrollTo(target, { offset: -88, duration: 0.95 });
        } else {
          target.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });
        }
      });
    });
  }

  // ==========================================
  // 3. MOBILE MENU DRAWER
  // ==========================================
  const mobileBtn = document.getElementById('mobile-menu-btn');
  const mobileClose = document.getElementById('mobile-menu-close');
  const mobileDrawer = document.getElementById('mobile-drawer');

  const closeDrawer = () => {
    if (!mobileDrawer) return;
    mobileDrawer.classList.remove('is-open');
    mobileDrawer.setAttribute('aria-hidden', 'true');
    mobileBtn?.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('modal-open');
  };

  if (mobileBtn && mobileDrawer) {
    mobileBtn.addEventListener('click', () => {
      mobileDrawer.classList.add('is-open');
      mobileDrawer.setAttribute('aria-hidden', 'false');
      mobileBtn.setAttribute('aria-expanded', 'true');
      document.body.classList.add('modal-open');
    });
    mobileClose?.addEventListener('click', closeDrawer);
    mobileDrawer.querySelectorAll('a, button[data-open-sdr]').forEach((el) => {
      el.addEventListener('click', closeDrawer);
    });
  }

  // ==========================================
  // 4. MODAL SDR 4-STEP + N8N WEBHOOK (100% PRESERVED)
  // ==========================================
  const sdrModal = document.getElementById('sdr-modal');
  const sdrForm = document.getElementById('sdr-form');
  const sdrSteps = Array.from(document.querySelectorAll('.sdr-step'));
  const sdrProgress = document.getElementById('sdr-progress-fill');
  const sdrPrev = document.getElementById('sdr-prev-btn');
  const sdrNext = document.getElementById('sdr-next-btn');
  const sdrSubmit = document.getElementById('sdr-submit-btn');
  const sdrSuccess = document.getElementById('sdr-success-screen');
  const sdrWaBtn = document.getElementById('sdr-whatsapp-redirect-btn');

  let currentStep = 1;
  let lastTriggerEl = null;

  function showStep(step, direction = 'none') {
    sdrSteps.forEach((el) => {
      const active = Number(el.dataset.step) === step;
      el.classList.toggle('is-active', active);
      if (active) {
        if (direction === 'forward' || direction === 'back') {
          el.dataset.dir = direction;
        } else {
          delete el.dataset.dir;
        }
      }
    });

    if (sdrProgress) {
      sdrProgress.style.transform = `scaleX(${step / 4})`;
    }
    if (sdrPrev) sdrPrev.style.visibility = step === 1 ? 'hidden' : 'visible';
    if (sdrNext) sdrNext.style.display = step === 4 ? 'none' : 'inline-flex';
    if (sdrSubmit) sdrSubmit.style.display = step === 4 ? 'inline-flex' : 'none';

    if (step === 4) {
      document.getElementById('review-name').textContent = document.getElementById('sdr-name').value || '-';
      document.getElementById('review-whatsapp').textContent = document.getElementById('sdr-whatsapp').value || '-';
      document.getElementById('review-email').textContent = document.getElementById('sdr-email').value || '-';
      document.getElementById('review-company').textContent = document.getElementById('sdr-company').value || '-';
      document.getElementById('review-firmographics').textContent =
        `${document.getElementById('sdr-segment').value} • ${document.getElementById('sdr-team-size').value}`;
      document.getElementById('review-pain').textContent = document.getElementById('sdr-pain').value || '-';
    }
  }

  function validateStep(step) {
    const container = document.querySelector(`.sdr-step[data-step="${step}"]`);
    if (!container) return true;
    let ok = true;
    let firstInvalid = null;
    container.querySelectorAll('[required]').forEach((input) => {
      const value = input.value.trim();
      const validEmail = input.type !== 'email' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
      if (!value || !validEmail) {
        ok = false;
        if (!firstInvalid) firstInvalid = input;
        input.classList.add('is-error');
        const clear = () => {
          input.classList.remove('is-error');
          input.removeEventListener('input', clear);
          input.removeEventListener('change', clear);
        };
        input.addEventListener('input', clear);
        input.addEventListener('change', clear);
      }
    });
    if (firstInvalid) firstInvalid.focus();
    return ok;
  }

  function openSdrModal(trigger = null) {
    lastTriggerEl = trigger instanceof HTMLElement ? trigger : document.activeElement;
    currentStep = 1;
    sdrForm?.reset();
    sdrSuccess?.classList.remove('is-open');
    sdrSuccess?.setAttribute('aria-hidden', 'true');
    showStep(1, 'none');
    sdrModal?.classList.add('is-open');
    sdrModal?.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    if (lenis) lenis.stop();
    const firstInput = document.getElementById('sdr-name');
    if (firstInput) setTimeout(() => firstInput.focus({ preventScroll: true }), 60);
  }

  function closeSdrModal() {
    sdrModal?.classList.remove('is-open');
    sdrModal?.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    if (lenis) lenis.start();
    if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
      lastTriggerEl.focus({ preventScroll: true });
    }
  }

  document.querySelectorAll('[data-open-sdr]').forEach((btn) => {
    btn.addEventListener('click', () => openSdrModal(btn));
  });

  document.getElementById('close-sdr-modal-btn')?.addEventListener('click', closeSdrModal);
  document.getElementById('sdr-success-close-btn')?.addEventListener('click', closeSdrModal);
  sdrModal?.addEventListener('click', (e) => {
    if (e.target === sdrModal) closeSdrModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (sdrModal?.classList.contains('is-open')) {
      closeSdrModal();
    } else if (mobileDrawer?.classList.contains('is-open')) {
      closeDrawer();
    }
  });

  sdrNext?.addEventListener('click', () => {
    if (validateStep(currentStep)) {
      currentStep++;
      showStep(currentStep, 'forward');
    }
  });

  sdrPrev?.addEventListener('click', () => {
    if (currentStep > 1) {
      currentStep--;
      showStep(currentStep, 'back');
    }
  });

  sdrForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const checkedTools = Array.from(document.querySelectorAll('input[name="sdr-tools"]:checked')).map((el) => el.value);
    const formData = {
      name: document.getElementById('sdr-name').value,
      whatsapp: document.getElementById('sdr-whatsapp').value,
      email: document.getElementById('sdr-email').value,
      company: document.getElementById('sdr-company').value,
      segment: document.getElementById('sdr-segment').value,
      teamSize: document.getElementById('sdr-team-size').value,
      pain: document.getElementById('sdr-pain').value,
      painDetails: document.getElementById('sdr-pain-details').value,
      currentTools: checkedTools.join(', ') || 'Nenhuma/Não especificado',
      submittedAt: new Date().toISOString(),
      source: 'Diagnóstico Gratuito Modal LP'
    };

    sdrSubmit.disabled = true;
    const prevHtml = sdrSubmit.innerHTML;
    sdrSubmit.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> <span>Enviando...</span>';

    try {
      await fetch(N8N_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });
    } catch (err) {
      console.error('Erro ao enviar para o webhook n8n:', err);
    }

    const msg = `Olá Bruno, acabei de solicitar um diagnóstico de automação!\n\n*Dados do Lead:*\n• Nome: ${formData.name}\n• WhatsApp: ${formData.whatsapp}\n• E-mail: ${formData.email}\n• Empresa: ${formData.company}\n• Segmento: ${formData.segment}\n• Equipe: ${formData.teamSize}\n\n*Gargalo Operacional Mapeado:*\n• Dor principal: ${formData.pain}\n• Detalhes: ${formData.painDetails || 'Nenhum'}\n• Ferramentas atuais: ${formData.currentTools}`;
    if (sdrWaBtn) {
      sdrWaBtn.href = `https://wa.me/5511970797269?text=${encodeURIComponent(msg)}`;
    }

    sdrSubmit.disabled = false;
    sdrSubmit.innerHTML = prevHtml;
    sdrSuccess?.classList.add('is-open');
    sdrSuccess?.setAttribute('aria-hidden', 'false');
  });

  if (new URLSearchParams(window.location.search).get('openSdr') === 'true') {
    openSdrModal();
  }

  window.addEventListener('resize', () => resizeCanvas(false));
  window.addEventListener('orientationchange', () => setTimeout(() => resizeCanvas(true), 120));
  resizeCanvas(true);
  initFrames();
  initScrollAndAnimations();
})();
