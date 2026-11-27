(() => {
  const N8N_WEBHOOK_URL = 'https://n8n.dotincbr.com.br/webhook/leads-site';
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ==========================================
  // 0. FULL-PAGE VERTICAL TRANSITION CANVAS (Mode C for Subpages)
  // ==========================================
  const pageCanvas = document.getElementById('page-cinema-canvas');
  if (pageCanvas) {
    const pCtx = pageCanvas.getContext('2d', { alpha: false });
    const mainEl = document.querySelector('main');
    const pageHero = document.getElementById('page-hero') || document.querySelector('.page-hero');

    const defaultManifest = {
      mode: 'frames',
      poster: pageCanvas.dataset.poster || '',
      bgColor: pageCanvas.dataset.bg || '#08090C',
      desktop: {
        pathPattern: pageCanvas.dataset.desktopPattern || '',
        count: Number(pageCanvas.dataset.desktopCount || 0),
        pad: Number(pageCanvas.dataset.pad || 4)
      },
      mobile: {
        pathPattern: pageCanvas.dataset.mobilePattern || '',
        count: Number(pageCanvas.dataset.mobileCount || 0),
        pad: Number(pageCanvas.dataset.pad || 4)
      }
    };

    let frameUrls = [];
    let frames = [];
    let posterImg = null;
    let bgFill = defaultManifest.bgColor;
    let currentProgress = 0;
    let targetProgress = 0;
    let lastDrawnIdx = -1;
    let lastViewportW = 0;
    let lastViewportH = 0;
    let rafId = null;

    const buildUrls = (set) => {
      if (Array.isArray(set.frames) && set.frames.length) return set.frames;
      const count = Number(set.count || 0);
      const pad = Number(set.pad || 4);
      const pattern = String(set.pathPattern || '');
      if (!count || !pattern) return [];
      return Array.from({ length: count }, (_, i) =>
        pattern.replace('{index}', String(i + 1).padStart(pad, '0'))
      );
    };

    const loadImg = (src) => new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(img);
      img.src = src;
    });

    const findNearest = (idx) => {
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
    };

    const renderFrame = (progress, force = false) => {
      if (!pCtx) return;
      const p = Math.max(0, Math.min(1, progress));
      const total = Math.max(1, frameUrls.length);
      const idx = Math.min(total - 1, Math.round(p * (total - 1)));
      if (!force && idx === lastDrawnIdx) return;

      const img = findNearest(idx);
      pCtx.fillStyle = bgFill;
      pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      if (!img) return;

      const cw = pageCanvas.width;
      const ch = pageCanvas.height;
      const isPortraitViewport = ch > cw;
      const isLandscapeImg = img.naturalWidth > img.naturalHeight;
      const scale = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const focalX = isPortraitViewport && isLandscapeImg ? 0.64 : 0.5;
      pCtx.drawImage(img, (cw - dw) * focalX, (ch - dh) * 0.5, dw, dh);
      lastDrawnIdx = idx;
    };

    const tick = () => {
      rafId = null;
      const diff = targetProgress - currentProgress;
      if (Math.abs(diff) > 0.0003) {
        currentProgress += diff * 0.16;
        renderFrame(currentProgress);
        rafId = requestAnimationFrame(tick);
      } else if (currentProgress !== targetProgress) {
        currentProgress = targetProgress;
        renderFrame(currentProgress);
      }
    };

    const scheduleRender = () => {
      if (prefersReducedMotion) {
        currentProgress = targetProgress;
        renderFrame(currentProgress);
        return;
      }
      if (rafId === null) rafId = requestAnimationFrame(tick);
    };

    const syncScroll = () => {
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const vh = window.innerHeight || 1;
      const mainEnd = mainEl ? mainEl.offsetTop + mainEl.offsetHeight - vh : document.documentElement.scrollHeight - vh;
      targetProgress = Math.max(0, Math.min(1, scrollY / Math.max(1, mainEnd)));
      scheduleRender();

      const pastHero = pageHero ? pageHero.getBoundingClientRect().bottom <= vh * 0.52 : scrollY > vh * 0.45;
      document.body.dataset.scrollZone = pastHero ? 'sections' : 'hero';
    };

    const resize = (force = false) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (!force && lastViewportW && Math.abs(vw - lastViewportW) <= 1 && Math.abs(vh - lastViewportH) < 150) {
        return;
      }
      lastViewportW = vw;
      lastViewportH = vh;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      pageCanvas.width = Math.floor(vw * dpr);
      pageCanvas.height = Math.floor(vh * dpr);
      lastDrawnIdx = -1;
      renderFrame(currentProgress, true);
    };

    const initPageFrames = async () => {
      let manifest = defaultManifest;
      const manifestUrl = pageCanvas.dataset.manifest;
      if (manifestUrl) {
        try {
          const res = await fetch(manifestUrl);
          if (res.ok) {
            const remote = await res.json();
            if (remote && remote.mode === 'frames' && remote.desktop && remote.mobile) {
              manifest = remote;
            }
          }
        } catch {
          // Uses built-in defaultManifest (works on file:// too)
        }
      }

      if (manifest.bgColor) bgFill = manifest.bgColor;
      const isMobile = window.innerWidth <= 768;
      frameUrls = buildUrls(isMobile ? manifest.mobile : manifest.desktop);
      frames = new Array(frameUrls.length);

      posterImg = await loadImg(manifest.poster);
      renderFrame(currentProgress, true);

      const priority = Math.min(18, frameUrls.length);
      await Promise.all(
        frameUrls.slice(0, priority).map(async (u, idx) => {
          frames[idx] = await loadImg(u);
        })
      );
      renderFrame(currentProgress, true);

      const stride = [];
      for (let i = priority; i < frameUrls.length; i += 10) stride.push(i);
      await Promise.all(
        stride.map(async (idx) => {
          frames[idx] = await loadImg(frameUrls[idx]);
        })
      );
      renderFrame(currentProgress, true);

      const remaining = [];
      for (let i = priority; i < frameUrls.length; i++) {
        if (!frames[i]) remaining.push(i);
      }
      for (let i = 0; i < remaining.length; i += 12) {
        const batch = remaining.slice(i, i + 12);
        await Promise.all(
          batch.map(async (idx) => {
            frames[idx] = await loadImg(frameUrls[idx]);
          })
        );
        renderFrame(currentProgress, true);
      }
    };

    window.addEventListener('resize', () => resize(false));
    window.addEventListener('orientationchange', () => setTimeout(() => resize(true), 120));
    window.addEventListener('scroll', syncScroll, { passive: true });
    resize(true);
    syncScroll();
    initPageFrames();
  }

  // ==========================================
  // 1. FLOATING HEADER SCROLL STATE
  // ==========================================
  const header = document.getElementById('site-header');
  if (header) {
    const syncHeader = () => {
      header.classList.toggle('is-scrolled', window.scrollY > 24);
    };
    window.addEventListener('scroll', syncHeader, { passive: true });
    syncHeader();
  }

  // ==========================================
  // 2. MOBILE MENU DRAWER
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
    mobileDrawer.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', closeDrawer);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && mobileDrawer.classList.contains('is-open')) {
        closeDrawer();
      }
    });
  }

  // ==========================================
  // 3. PORTFOLIO CATEGORY FILTERS (portifolio.html)
  // ==========================================
  const filterButtons = Array.from(document.querySelectorAll('.filter-btn'));
  const portfolioItems = Array.from(document.querySelectorAll('.portfolio-item'));

  if (filterButtons.length && portfolioItems.length) {
    filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const filter = btn.dataset.filter || 'all';
        filterButtons.forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        portfolioItems.forEach((item) => {
          const match = filter === 'all' || item.dataset.category === filter;
          item.classList.toggle('is-hidden', !match);
        });
      });
    });
  }

  // ==========================================
  // 4. CAREER TIMELINE RAIL (sobre.html, compositor-only scaleY)
  // ==========================================
  const careerTimeline = document.getElementById('career-timeline');
  const careerRailFill = document.getElementById('career-rail-fill');
  const careerItems = Array.from(document.querySelectorAll('.career-item'));

  if (careerTimeline && careerRailFill) {
    if (prefersReducedMotion) {
      careerRailFill.style.transform = 'scaleY(1)';
      careerItems.forEach((item) => item.classList.add('is-lit'));
    } else {
      const updateTimeline = () => {
        const rect = careerTimeline.getBoundingClientRect();
        const vh = window.innerHeight || 1;
        const start = vh * 0.72;
        const progress = Math.max(0, Math.min(1, (start - rect.top) / Math.max(1, rect.height)));
        careerRailFill.style.transform = `scaleY(${progress.toFixed(4)})`;

        careerItems.forEach((item) => {
          const ir = item.getBoundingClientRect();
          item.classList.toggle('is-lit', ir.top <= vh * 0.68);
        });
      };
      window.addEventListener('scroll', updateTimeline, { passive: true });
      window.addEventListener('resize', updateTimeline, { passive: true });
      updateTimeline();
    }
  }

  // ==========================================
  // 5. COPY EMAIL & WEB SHARE (cartao.html & contato.html)
  // ==========================================
  const copyEmailBtn = document.getElementById('copy-email-btn');
  const emailText = document.getElementById('email-text');
  const copyIcon = document.getElementById('copy-icon');

  if (copyEmailBtn && emailText) {
    const rawEmail = emailText.textContent.trim();
    let copyTimer = null;

    copyEmailBtn.addEventListener('click', () => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(rawEmail).then(() => {
          emailText.textContent = 'E-mail copiado!';
          if (copyIcon) copyIcon.className = 'fa-solid fa-check vcard-chevron';
          clearTimeout(copyTimer);
          copyTimer = setTimeout(() => {
            emailText.textContent = rawEmail;
            if (copyIcon) copyIcon.className = 'fa-regular fa-copy vcard-chevron';
          }, 2000);
        }).catch(() => {
          window.location.href = `mailto:${rawEmail}`;
        });
      } else {
        window.location.href = `mailto:${rawEmail}`;
      }
    });
  }

  const shareBtn = document.getElementById('share-card-btn');
  if (shareBtn) {
    const defaultLabel = shareBtn.innerHTML;
    let shareTimer = null;

    shareBtn.addEventListener('click', async () => {
      const shareData = {
        title: 'Bruno Yukio Mimura — DotIncBR',
        text: 'Cartão digital de Bruno Yukio Mimura, Desenvolvedor de Software na DotIncBR.',
        url: window.location.href
      };

      if (navigator.share) {
        try {
          await navigator.share(shareData);
          return;
        } catch {
          // User cancelled or share failed; fall through
        }
      }

      if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
          await navigator.clipboard.writeText(window.location.href);
          shareBtn.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i> Link copiado!';
          clearTimeout(shareTimer);
          shareTimer = setTimeout(() => {
            shareBtn.innerHTML = defaultLabel;
          }, 2000);
        } catch {
          // Ignore clipboard denial
        }
      }
    });
  }

  // ==========================================
  // 6. DOTNET CONTACT FORM + N8N WEBHOOK (dotnet.html — 100% PRESERVED)
  // ==========================================
  const dotnetForm = document.getElementById('contact-form');
  if (dotnetForm) {
    const feedbackEl = document.getElementById('form-feedback');

    dotnetForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      const name = document.getElementById('name').value.trim();
      const whatsapp = document.getElementById('whatsapp').value.trim();
      const email = document.getElementById('email').value.trim();
      const type = document.getElementById('project-type').value;
      const details = document.getElementById('details').value.trim();

      const formData = {
        nome: name,
        whatsapp,
        email,
        segmento: type,
        detalhes: details,
        origem: 'Formulário .NET'
      };

      const textMessage = `Olá Bruno, acabei de enviar uma mensagem a partir da página de sistemas .NET!\n\n*Dados do Projeto:*\n• Nome: ${name}\n• WhatsApp: ${whatsapp}\n• E-mail: ${email}\n• Tipo: ${type}\n\n*Detalhes:*\n${details}`;
      const encodedText = encodeURIComponent(textMessage);

      const submitBtn = dotnetForm.querySelector('button[type="submit"]');
      const originalHtml = submitBtn.innerHTML;
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> <span>Enviando...</span>';

      try {
        await fetch(N8N_WEBHOOK_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(formData)
        });
      } catch (err) {
        console.error('Erro ao enviar para o webhook n8n:', err);
      }

      submitBtn.innerHTML = '<i class="fa-solid fa-circle-check" aria-hidden="true"></i> <span>Mensagem Gerada!</span>';
      if (feedbackEl) {
        feedbackEl.textContent = 'Dados registrados. Abrindo conversa no WhatsApp...';
      }

      window.open(`https://wa.me/5511970797269?text=${encodedText}`, '_blank', 'noopener,noreferrer');
      dotnetForm.reset();

      setTimeout(() => {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalHtml;
        if (feedbackEl) feedbackEl.textContent = '';
      }, 4500);
    });
  }
})();
