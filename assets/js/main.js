(function () {
  "use strict";

  /* ---- Mobile navigation toggle ------------------------------------- */
  function initNav() {
    var toggle = document.getElementById("nav-toggle");
    var header = document.getElementById("site-header");
    if (!toggle || !header) return;

    toggle.addEventListener("click", function () {
      var open = header.classList.toggle("nav-open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    });

    // Close the menu when a link is chosen (mobile).
    header.querySelectorAll(".primary-nav a").forEach(function (a) {
      a.addEventListener("click", function () {
        header.classList.remove("nav-open");
        toggle.setAttribute("aria-expanded", "false");
      });
    });

    // Close on Escape.
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && header.classList.contains("nav-open")) {
        header.classList.remove("nav-open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.focus();
      }
    });
  }

  /* ---- Copy-to-clipboard buttons ------------------------------------ */
  function initCopyButtons() {
    document.querySelectorAll(".code-block").forEach(function (block) {
      var btn = block.querySelector(".copy-btn");
      var code = block.querySelector("pre code");
      if (!btn || !code) return;

      btn.addEventListener("click", function () {
        var text = code.innerText;
        var done = function () {
          block.classList.add("is-copied");
          var label = btn.querySelector(".copy-btn__label");
          var prev = label ? label.textContent : null;
          if (label) label.textContent = "Copied";
          setTimeout(function () {
            block.classList.remove("is-copied");
            if (label && prev !== null) label.textContent = prev;
          }, 1800);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(function () {
            fallbackCopy(text, done);
          });
        } else {
          fallbackCopy(text, done);
        }
      });
    });
  }

  function fallbackCopy(text, done) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "absolute";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      done();
    } catch (e) {
      /* no-op */
    }
    document.body.removeChild(ta);
  }

  /* ---- Interactive task-list checkboxes ----------------------------- */
  function initTaskLists() {
    var items = document.querySelectorAll(".article .task-list-item");
    if (!items.length) return;
    var storeKey = "geoqa:tasks:" + location.pathname;
    var saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(storeKey) || "{}");
    } catch (e) {
      saved = {};
    }

    items.forEach(function (li, idx) {
      var box = li.querySelector('input[type="checkbox"]');
      if (!box) return;
      box.disabled = false;
      if (saved[idx] === true) box.checked = true;
      li.classList.toggle("is-checked", box.checked);

      box.addEventListener("change", function () {
        li.classList.toggle("is-checked", box.checked);
        saved[idx] = box.checked;
        try {
          localStorage.setItem(storeKey, JSON.stringify(saved));
        } catch (e) {
          /* storage unavailable */
        }
      });
    });
  }

  /* ---- FAQ accordions ----------------------------------------------- */
  function initFAQ() {
    var root = document.querySelector(".article");
    if (!root) return;
    var heads = Array.prototype.slice.call(root.querySelectorAll("h2, h3"));

    heads.forEach(function (head) {
      var label = head.textContent.trim().toLowerCase();
      var isFaq =
        label === "faq" ||
        label === "frequently asked questions" ||
        label.indexOf("frequently asked question") !== -1;
      if (!isFaq) return;

      var qTag = head.tagName === "H2" ? "H3" : "H4";
      var stop = head.tagName === "H2" ? ["H1", "H2"] : ["H1", "H2", "H3"];
      var wrapper = document.createElement("div");
      wrapper.className = "faq";

      var node = head.nextElementSibling;
      while (node && stop.indexOf(node.tagName) === -1) {
        if (node.tagName === qTag) {
          var details = document.createElement("details");
          details.className = "faq__item";
          var summary = document.createElement("summary");
          summary.className = "faq__q";
          summary.innerHTML = node.innerHTML;
          // A summary is itself interactive, so the heading's anchor link must
          // not travel into it — a link inside a summary is nested interactive
          // content and fails WCAG.
          summary.querySelectorAll("a.header-anchor, a").forEach(function (a) {
            a.replaceWith.apply(a, a.childNodes.length ? Array.prototype.slice.call(a.childNodes) : [a.textContent]);
          });
          details.appendChild(summary);

          var answer = document.createElement("div");
          answer.className = "faq__a";
          var ans = node.nextElementSibling;
          while (
            ans &&
            ans.tagName !== qTag &&
            stop.indexOf(ans.tagName) === -1
          ) {
            var next = ans.nextElementSibling;
            answer.appendChild(ans);
            ans = next;
          }
          details.appendChild(answer);
          wrapper.appendChild(details);

          var afterQ = node.nextElementSibling;
          node.parentNode.removeChild(node);
          node = afterQ === ans ? ans : ans; // continue from next unconsumed node
        } else {
          node = node.nextElementSibling;
        }
      }

      if (wrapper.children.length) head.parentNode.insertBefore(wrapper, node);
    });
  }

  /* ---- Estimated reading time --------------------------------------- */
  /* Rendered server-side at build time (see .eleventy.js "readingTime"
     transform) so it no longer shifts layout after the deferred script runs. */

  /* ---- On-page table of contents + scrollspy ------------------------ */
  function initTOC() {
    var toc = document.getElementById("toc");
    var list = document.getElementById("toc-list");
    var article = document.querySelector(".article");
    if (!toc || !list || !article) return;

    var heads = Array.prototype.slice.call(
      article.querySelectorAll("h2[id], h3[id]")
    );
    if (heads.length < 2) return;

    var header = document.querySelector(".site-header");
    var headerH = header ? header.offsetHeight : 64;
    var links = {};

    heads.forEach(function (h) {
      var li = document.createElement("li");
      li.className = "toc__item toc__item--" + h.tagName.toLowerCase();
      var a = document.createElement("a");
      a.href = "#" + h.id;
      a.textContent = h.textContent.trim();
      li.appendChild(a);
      list.appendChild(li);
      links[h.id] = a;
    });
    toc.hidden = false;

    var ticking = false;
    function update() {
      ticking = false;
      var threshold = headerH + 24;
      var current = heads[0];
      heads.forEach(function (h) {
        if (h.getBoundingClientRect().top <= threshold) current = h;
      });
      Object.keys(links).forEach(function (id) {
        links[id].classList.toggle("is-current", id === current.id);
      });
    }
    function onScroll() {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    update();
  }

  /* ---- Back-to-top button ------------------------------------------- */
  function initBackToTop() {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "back-to-top";
    btn.setAttribute("aria-label", "Back to top");
    btn.innerHTML =
      '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
    document.body.appendChild(btn);

    var ticking = false;
    function update() {
      ticking = false;
      btn.classList.toggle("is-visible", window.scrollY > 600);
    }
    window.addEventListener(
      "scroll",
      function () {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(update);
        }
      },
      { passive: true }
    );
    btn.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    update();
  }

  /* ---- Theme toggle -------------------------------------------------- */
  function initTheme() {
    var btn = document.getElementById("theme-toggle");
    if (!btn) return;
    var root = document.documentElement;
    var media = window.matchMedia("(prefers-color-scheme: dark)");

    function current() {
      var explicit = root.getAttribute("data-theme");
      if (explicit === "dark" || explicit === "light") return explicit;
      return media.matches ? "dark" : "light";
    }

    function label() {
      var next = current() === "dark" ? "light" : "dark";
      btn.setAttribute("aria-label", "Switch to " + next + " theme");
    }

    btn.addEventListener("click", function () {
      var next = current() === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      try {
        localStorage.setItem("theme", next);
      } catch (e) {
        /* storage blocked — the choice still applies for this page view */
      }
      label();
    });

    // Follow the OS while the visitor has not made an explicit choice.
    var onChange = function () {
      if (!root.getAttribute("data-theme")) label();
    };
    if (media.addEventListener) media.addEventListener("change", onChange);
    else if (media.addListener) media.addListener(onChange);

    label();
  }

  /* ---- Service worker ----------------------------------------------- */
  function initServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js").catch(function () {
        /* registration failed; site still works online */
      });
    });
  }

  /* ---- Boot --------------------------------------------------------- */
  function boot() {
    initTheme();
    initNav();
    initCopyButtons();
    initTaskLists();
    initFAQ();
    initTOC();
    initBackToTop();
    initServiceWorker();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
