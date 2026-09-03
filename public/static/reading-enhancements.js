/**
 * Reading Enhancements for xie'blog
 * - Scroll progress bar
 * - Robust ScrollSpy for Table of Contents (TOC)
 * - One-click code copy button with clipboard fallback
 * - Mobile TOC drawer toggle & scroll auto-fade
 * - Lifecycle cleanup on HTMX swaps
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

    // 2. ScrollSpy for TOC (Desktop & Mobile)
    const headings = Array.from(document.querySelectorAll('.letter-body h2, .letter-body h3'));
    const tocLinks = Array.from(document.querySelectorAll('.toc-link'));
    const tocAside = document.querySelector('.reading-aside');

    if (headings.length > 0 && tocLinks.length > 0) {
      let scrollSpyTicking = false;

      function updateScrollSpy() {
        scrollSpyTicking = false;
        const scrollOffset = 130; // Clearance for fixed top navigation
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
          tocLinks.forEach(link => {
            const href = link.getAttribute('href');
            const isActive = href === `#${id}`;
            link.classList.toggle('active', isActive);

            // Auto scroll active TOC item into view inside desktop aside
            if (isActive && tocAside && !link.classList.contains('mobile-toc-link')) {
              const asideRect = tocAside.getBoundingClientRect();
              const linkRect = link.getBoundingClientRect();
              if (linkRect.top < asideRect.top || linkRect.bottom > asideRect.bottom) {
                link.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
              }
            }
          });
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

    // 3. Code Blocks Copy Interaction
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
    });

    // 4. Mobile TOC Drawer & Scroll Auto-Fade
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

      // Close on Escape key
      function onKeyDownDrawer(e) {
        if (e.key === 'Escape' && mobileTocDrawer.classList.contains('open')) {
          closeDrawer();
        }
      }
      document.addEventListener('keydown', onKeyDownDrawer);
      activeCleanups.push(() => document.removeEventListener('keydown', onKeyDownDrawer));

      // Scroll-aware auto-fade for mobile TOC pill
      let scrollFadeTimer = null;
      let lastY = window.scrollY;

      function onScrollMobileToc() {
        const currentY = window.scrollY;
        if (currentY > 150 && currentY > lastY) {
          mobileTocToggle.classList.add('is-scrolling');
        } else {
          mobileTocToggle.classList.remove('is-scrolling');
        }
        lastY = currentY;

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

  // Support HTMX swaps
  document.addEventListener('htmx:afterSwap', initReadingEnhancements);
})();
