/**
 * Reading Enhancements for xie'blog
 * Inspired by Apple Human Interface Guidelines & Safari Reader
 * - Smooth Reading Progress Bar
 * - Apple-style Table of Contents (TOC) with Smooth Tracking Indicator Rail
 * - Scroll-direction Aware Distraction-free Reading Immersion
 * - Native Click-to-Zoom Lightbox for Technical Diagrams & Images
 * - Code Block Enhancements (Copy & Horizontal Scroll Hint)
 * - Mobile TOC Drawer & Pill Controls
 * - Full HTMX Page Transition & Lifecycle Cleanups
 */

(function () {
  let activeCleanups = [];

  // Clipboard copy with fallback support
  async function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (err) {
        // Fallback below
      }
    }

    try {
      const textArea = document.createElement('textarea');
      textArea.value = text;
      textArea.style.position = 'fixed';
      textArea.style.left = '-9999px';
      textArea.style.top = '0';
      textArea.setAttribute('readonly', '');
      document.body.appendChild(textArea);
      textArea.select();
      const success = document.execCommand('copy');
      document.body.removeChild(textArea);
      return success;
    } catch (e) {
      return false;
    }
  }

  function initReadingEnhancements() {
    // Run cleanup from previous HTMX page swaps
    while (activeCleanups.length > 0) {
      const clean = activeCleanups.pop();
      try { clean(); } catch (_) {}
    }

    const article = document.querySelector('article.content-surface');
    if (!article) return;

    // 1. Reading Progress Bar
    const progressBar = document.getElementById('reading-progress');
    function updateProgress() {
      if (!progressBar || !article) return;
      const rect = article.getBoundingClientRect();
      const windowHeight = window.innerHeight;
      const totalHeight = rect.height - windowHeight;
      if (totalHeight <= 0) {
        progressBar.style.width = '0%';
        return;
      }
      const current = -rect.top;
      const progress = Math.min(100, Math.max(0, (current / totalHeight) * 100));
      progressBar.style.width = `${progress}%`;
    }

    window.addEventListener('scroll', updateProgress, { passive: true });
    activeCleanups.push(() => window.removeEventListener('scroll', updateProgress));
    updateProgress();

    // 2. ScrollSpy & Apple-style Smooth Indicator Rail for TOC
    const headings = Array.from(document.querySelectorAll('.letter-body h2, .letter-body h3'));
    const tocLinks = Array.from(document.querySelectorAll('.toc-link'));
    const tocAside = document.querySelector('.reading-aside');
    const tocIndicator = document.querySelector('.toc-indicator');
    const tocContainer = document.querySelector('.toc-container');

    if (headings.length > 0 && tocLinks.length > 0) {
      let scrollSpyTicking = false;

      function updateScrollSpy() {
        scrollSpyTicking = false;
        const scrollOffset = 130;
        let currentHeading = headings[0];

        for (let i = 0; i < headings.length; i++) {
          const top = headings[i].getBoundingClientRect().top;
          if (top <= scrollOffset) {
            currentHeading = headings[i];
          } else {
            break;
          }
        }

        if (currentHeading) {
          const id = currentHeading.getAttribute('id');
          let activeDesktopLink = null;

          tocLinks.forEach(link => {
            const href = link.getAttribute('href');
            const isActive = href === `#${id}`;
            link.classList.toggle('active', isActive);

            if (isActive && !link.classList.contains('mobile-toc-link')) {
              activeDesktopLink = link;
              // Auto-scroll within aside if TOC is long
              if (tocAside) {
                const asideRect = tocAside.getBoundingClientRect();
                const linkRect = link.getBoundingClientRect();
                if (linkRect.top < asideRect.top || linkRect.bottom > asideRect.bottom) {
                  link.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                }
              }
            }
          });

          // Update Apple-style Indicator Rail position
          if (tocIndicator && tocContainer && activeDesktopLink) {
            const containerRect = tocContainer.getBoundingClientRect();
            const linkRect = activeDesktopLink.getBoundingClientRect();
            const relativeTop = linkRect.top - containerRect.top;
            const height = linkRect.height;

            tocIndicator.style.transform = `translateY(${relativeTop}px)`;
            tocIndicator.style.height = `${height}px`;
            tocIndicator.style.opacity = '1';
          }
        }
      }

      function onScrollSpy() {
        if (!scrollSpyTicking) {
          requestAnimationFrame(updateScrollSpy);
          scrollSpyTicking = true;
        }
      }

      window.addEventListener('scroll', onScrollSpy, { passive: true });
      activeCleanups.push(() => window.removeEventListener('scroll', onScrollSpy));
      updateScrollSpy();
    }

    // 3. Scroll-direction Aware Distraction-free Reading Immersion
    let lastScrollY = window.scrollY;
    let immersionTicking = false;

    function handleImmersionScroll() {
      immersionTicking = false;
      const currentY = window.scrollY;
      const delta = currentY - lastScrollY;

      // Downward reading scroll in prose -> softly fade non-reading chrome
      if (currentY > 160 && delta > 6) {
        document.body.classList.add('reading-focus-active');
      } else if (delta < -8 || currentY < 100) {
        // Upward scroll or return to top -> restore chrome immediately
        document.body.classList.remove('reading-focus-active');
      }
      lastScrollY = currentY;
    }

    function onScrollImmersion() {
      if (!immersionTicking) {
        requestAnimationFrame(handleImmersionScroll);
        immersionTicking = true;
      }
    }

    window.addEventListener('scroll', onScrollImmersion, { passive: true });
    activeCleanups.push(() => {
      window.removeEventListener('scroll', onScrollImmersion);
      document.body.classList.remove('reading-focus-active');
    });

    // 4. Code Blocks (Copy & Horizontal Scroll Gradient Hint)
    const preBlocks = document.querySelectorAll('.letter-body pre');
    preBlocks.forEach((pre) => {
      if (pre.dataset.hasCopyBtn) return;
      pre.dataset.hasCopyBtn = 'true';

      const wrapper = document.createElement('div');
      wrapper.className = 'code-block-wrapper';
      pre.parentNode.insertBefore(wrapper, pre);
      wrapper.appendChild(pre);

      // Header Bar
      const header = document.createElement('div');
      header.className = 'code-block-header';

      const code = pre.querySelector('code');
      let lang = 'CODE';
      if (code && code.className) {
        const match = code.className.match(/language-([a-zA-Z0-9_-]+)/);
        if (match) lang = match[1].toUpperCase();
      }

      header.innerHTML = `
        <span class="code-lang">// [${lang}]</span>
        <button type="button" class="code-copy-btn" aria-label="复制代码">
          <span class="copy-text">[ COPY ✶ ]</span>
        </button>
      `;

      wrapper.insertBefore(header, pre);

      // Copy Action
      const copyBtn = header.querySelector('.code-copy-btn');
      copyBtn.addEventListener('click', async () => {
        const text = code ? code.innerText : pre.innerText;
        const copySpan = copyBtn.querySelector('.copy-text');
        const success = await copyTextToClipboard(text);

        if (success) {
          copySpan.innerText = '[ COPIED! ]';
          copySpan.style.color = '#38a169';
          setTimeout(() => {
            copySpan.innerText = '[ COPY ✶ ]';
            copySpan.style.color = '';
          }, 2000);
        } else {
          copySpan.innerText = '[ FAILED ]';
          copySpan.style.color = '#e53e3e';
          setTimeout(() => {
            copySpan.innerText = '[ COPY ✶ ]';
            copySpan.style.color = '';
          }, 2000);
        }
      });

      // Horizontal Scroll Hint
      function checkOverflow() {
        const hasOverflow = pre.scrollWidth > pre.clientWidth + 4;
        wrapper.classList.toggle('has-overflow', hasOverflow);
      }
      checkOverflow();
      window.addEventListener('resize', checkOverflow, { passive: true });
      activeCleanups.push(() => window.removeEventListener('resize', checkOverflow));

      pre.addEventListener('scroll', () => {
        const atEnd = pre.scrollLeft + pre.clientWidth >= pre.scrollWidth - 6;
        wrapper.classList.toggle('scrolled-end', atEnd);
      }, { passive: true });
    });

    // 5. Native Click-to-Zoom Lightbox for Prose Images
    const zoomOverlay = document.getElementById('image-zoom-overlay');
    const proseImages = document.querySelectorAll('.letter-body img');

    if (zoomOverlay && proseImages.length > 0) {
      function closeZoom() {
        zoomOverlay.classList.remove('active');
        setTimeout(() => {
          zoomOverlay.innerHTML = '';
        }, 260);
      }

      proseImages.forEach((img) => {
        img.addEventListener('click', (e) => {
          e.stopPropagation();
          zoomOverlay.innerHTML = `<img src="${img.src}" alt="${img.alt || '放大图示'}" />`;
          requestAnimationFrame(() => {
            zoomOverlay.classList.add('active');
          });
        });
      });

      zoomOverlay.addEventListener('click', closeZoom);
      window.addEventListener('scroll', () => {
        if (zoomOverlay.classList.contains('active')) closeZoom();
      }, { passive: true });

      function onZoomKeyDown(e) {
        if (e.key === 'Escape' && zoomOverlay.classList.contains('active')) {
          closeZoom();
        }
      }
      document.addEventListener('keydown', onZoomKeyDown);
      activeCleanups.push(() => document.removeEventListener('keydown', onZoomKeyDown));
    }

    // 6. Mobile TOC Drawer & Scroll Auto-Fade
    const mobileTocToggle = document.getElementById('mobile-toc-toggle');
    const mobileTocDrawer = document.getElementById('mobile-toc-drawer');
    const mobileTocClose = document.getElementById('mobile-toc-close');
    const mobileTocLinks = document.querySelectorAll('.mobile-toc-link');

    if (mobileTocToggle && mobileTocDrawer) {
      const toggleDrawer = () => mobileTocDrawer.classList.toggle('open');
      const closeDrawer = () => mobileTocDrawer.classList.remove('open');

      mobileTocToggle.addEventListener('click', toggleDrawer);
      if (mobileTocClose) mobileTocClose.addEventListener('click', closeDrawer);
      mobileTocLinks.forEach(link => link.addEventListener('click', closeDrawer));

      function onKeyDownDrawer(e) {
        if (e.key === 'Escape' && mobileTocDrawer.classList.contains('open')) {
          closeDrawer();
        }
      }
      document.addEventListener('keydown', onKeyDownDrawer);
      activeCleanups.push(() => document.removeEventListener('keydown', onKeyDownDrawer));

      let scrollFadeTimer = null;
      let lastMobileY = window.scrollY;

      function onScrollMobileToc() {
        const currentY = window.scrollY;
        if (currentY > 150 && currentY > lastMobileY) {
          mobileTocToggle.classList.add('is-scrolling');
        } else {
          mobileTocToggle.classList.remove('is-scrolling');
        }
        lastMobileY = currentY;

        clearTimeout(scrollFadeTimer);
        scrollFadeTimer = setTimeout(() => {
          mobileTocToggle.classList.remove('is-scrolling');
        }, 600);
      }

      window.addEventListener('scroll', onScrollMobileToc, { passive: true });
      activeCleanups.push(() => window.removeEventListener('scroll', onScrollMobileToc));
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initReadingEnhancements);
  } else {
    initReadingEnhancements();
  }

  document.addEventListener('htmx:afterSwap', initReadingEnhancements);
})();
