/**
 * Reading Enhancements for xie'blog
 * - Scroll progress bar
 * - ScrollSpy for Table of Contents (TOC)
 * - One-click code copy button
 * - Mobile TOC drawer toggle
 */

(function () {
  function initReadingEnhancements() {
    // 1. Reading Progress Bar
    const progressBar = document.getElementById('reading-progress');
    const article = document.querySelector('article.content-surface');
    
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
    updateProgress();

    // 2. ScrollSpy for TOC
    const headings = Array.from(document.querySelectorAll('.letter-body h2, .letter-body h3'));
    const tocLinks = Array.from(document.querySelectorAll('.toc-link'));
    
    if (headings.length > 0 && tocLinks.length > 0) {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute('id');
            if (!id) return;
            tocLinks.forEach(link => {
              if (link.getAttribute('href') === `#${id}`) {
                link.classList.add('active');
              } else {
                link.classList.remove('active');
              }
            });
          }
        });
      }, {
        rootMargin: '-80px 0px -70% 0px'
      });

      headings.forEach(h => observer.observe(h));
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

      // Detect language from class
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
        try {
          const text = code ? code.innerText : pre.innerText;
          await navigator.clipboard.writeText(text);
          const copySpan = copyBtn.querySelector('.copy-text');
          copySpan.innerText = '[ COPIED! ]';
          copySpan.style.color = '#38a169';
          setTimeout(() => {
            copySpan.innerText = '[ COPY ✶ ]';
            copySpan.style.color = '';
          }, 2000);
        } catch (e) {
          console.error('Copy failed:', e);
        }
      });
    });

    // 4. Mobile TOC Drawer
    const mobileTocToggle = document.getElementById('mobile-toc-toggle');
    const mobileTocDrawer = document.getElementById('mobile-toc-drawer');
    const mobileTocClose = document.getElementById('mobile-toc-close');
    const mobileTocLinks = document.querySelectorAll('.mobile-toc-link');

    if (mobileTocToggle && mobileTocDrawer) {
      mobileTocToggle.addEventListener('click', () => {
        mobileTocDrawer.classList.toggle('open');
      });

      if (mobileTocClose) {
        mobileTocClose.addEventListener('click', () => {
          mobileTocDrawer.classList.remove('open');
        });
      }

      mobileTocLinks.forEach(link => {
        link.addEventListener('click', () => {
          mobileTocDrawer.classList.remove('open');
        });
      });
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
