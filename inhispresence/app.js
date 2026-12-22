/* ============================================================================
   StudioEaZY Ongoing Work — Interactive Presentation Engine
   Data-driven via ./project.config.json so any client presentation reuses it.
   ============================================================================ */

(() => {
  const params = new URLSearchParams(window.location.search);
  const isScreenshot = params.get("screenshot") === "1";
  const reducedMotion =
    params.get("reducedMotion") === "1" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;

  let config = null;
  let activeEdition = null;
  let activePreset = "showcase";
  let rotX = -6;
  let rotY = 28;
  let pointerX = 0;
  let pointerY = 0;
  let targetPointerX = 0;
  let targetPointerY = 0;

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function formatDateShort(iso) {
    try {
      return new Date(iso).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    } catch {
      return "";
    }
  }

  function applyTheme(theme) {
    if (!theme) return;
    const root = document.documentElement.style;
    const map = {
      bgDeep: "--bg-deep",
      bgForest: "--bg-forest",
      bgSurface: "--bg-surface",
      bgCardLight: "--bg-card-light",
      inkLight: "--ink-light",
      inkMuted: "--ink-muted",
      inkDark: "--ink-dark",
      accentGold: "--accent-gold",
      accentOlive: "--accent-olive",
      stone: "--stone",
      earth: "--earth",
    };
    for (const [k, cssVar] of Object.entries(map)) {
      if (theme[k]) root.setProperty(cssVar, theme[k]);
    }
  }

  function populateContent(cfg) {
    config = cfg;
    applyTheme(cfg.theme);

    document.title = `${cfg.book.title} — Cover Presentation | ${cfg.studioName}`;
    $("#header-studio").textContent = cfg.studioName;
    $("#header-project").textContent = cfg.book.title;
    $("#footer-studio").textContent = cfg.studioName;
    $("#footer-title").textContent = `${cfg.book.title} — ${cfg.book.author}`;

    if (cfg.expiresAt) {
      const daysLeft = Math.ceil((new Date(cfg.expiresAt).getTime() - Date.now()) / 86400000);
      const badge = $("#window-badge");
      if (daysLeft >= 0) {
        badge.textContent = `Private Preview · Active through ${formatDateShort(cfg.expiresAt)}`;
      } else {
        badge.textContent = `Preview Window Ended · ${formatDateShort(cfg.expiresAt)}`;
      }
    }

    // Images
    const a = cfg.assets || {};
    if (a.heroBackdrop) $("#hero-bg-img").src = a.heroBackdrop;
    if (a.frontCover) {
      $("#hero-front-img").src = a.frontCover;
      $("#book-front-img").src = a.frontCover;
      $("#wrap-front-img").src = a.frontCover;
      $("#fidelity-front-img").src = a.frontCover;
    }
    if (a.backCover) {
      $("#book-back-img").src = a.backCover;
      $("#wrap-back-img").src = a.backCover;
      $("#proof-back-img").src = a.backCover;
    }
    if (a.authorPortrait) $("#portrait-img").src = a.authorPortrait;
    if (a.lifestyleTable) $("#spread-morning-img").src = a.lifestyleTable;
    if (a.lifestylePages) $("#spread-pages-img").src = a.lifestylePages;

    // Hero copy
    const titleLines = cfg.book.titleLines?.length ? cfg.book.titleLines : [cfg.book.title];
    $("#hero-giant-title").innerHTML = titleLines.map(escapeHtml).join("<br />");
    $("#hero-subtitle").textContent = cfg.book.subtitle || "";
    $("#hero-author").textContent = cfg.book.author || "";

    // Spine text
    $("#spine-title").textContent = cfg.book.title;
    $("#spine-author").textContent = cfg.book.author;
    $("#wrap-spine-title").textContent = cfg.book.title;
    $("#wrap-spine-author").textContent = cfg.book.author;

    // Specimen
    $("#specimen-title").textContent = cfg.book.title;
    $("#specimen-sub").textContent = cfg.book.subtitle || "";
    $("#specimen-author").textContent = cfg.book.author;

    // Intent & pillars
    if (cfg.intent) {
      $("#fidelity-heading").textContent = cfg.intent.headline;
      $("#intent-lead").textContent = cfg.intent.lead;
      const list = $("#pillar-list");
      list.innerHTML = cfg.intent.pillars
        .map(
          (p) =>
            `<div class="pillar-item"><h3>${escapeHtml(p.title)}</h3><p>${escapeHtml(p.body)}</p></div>`
        )
        .join("");
    }

    // Front Cover Callout Pins
    const cover = $("#annotated-cover");
    $$(".callout-pin").forEach((el) => el.remove());
    (cfg.frontCallouts || []).forEach((pin, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "callout-pin" + (idx === 0 ? " is-active" : "");
      btn.style.left = `${pin.x}%`;
      btn.style.top = `${pin.y}%`;
      btn.textContent = String(idx + 1);
      btn.setAttribute("aria-label", pin.label);
      btn.addEventListener("click", () => selectCallout(idx));
      cover.appendChild(btn);
    });
    if (cfg.frontCallouts?.length) selectCallout(0);

    // Palette swatches
    const swatchGrid = $("#swatch-grid");
    swatchGrid.innerHTML = (cfg.palette || [])
      .map(
        (sw) => `
      <button type="button" class="swatch-card" data-hex="${escapeHtml(sw.hex)}" aria-label="Copy ${escapeHtml(sw.name)} ${escapeHtml(sw.hex)}">
        <div class="swatch-chip" style="background:${escapeHtml(sw.hex)}"></div>
        <div class="swatch-info">
          <div class="swatch-name">${escapeHtml(sw.name)}</div>
          <div class="swatch-hex">${escapeHtml(sw.hex)}</div>
          <div class="swatch-role">${escapeHtml(sw.role)}</div>
        </div>
      </button>`
      )
      .join("");
    $$(".swatch-card").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const hex = btn.dataset.hex;
        const label = btn.querySelector(".swatch-hex");
        try {
          await navigator.clipboard.writeText(hex);
          label.textContent = "COPIED";
          setTimeout(() => (label.textContent = hex), 1100);
        } catch {
          label.textContent = hex;
        }
      });
    });

    // Back cover copy & author portrait note
    if (cfg.backCopy) {
      $("#back-hook").textContent = cfg.backCopy.hook || "";
      $("#back-copy-body").innerHTML = (cfg.backCopy.paragraphs || [])
        .map((p) => `<p>${p}</p>`)
        .join("");
      $("#back-scripture-text").textContent = cfg.backCopy.scripture || "";
      $("#back-scripture-ref").textContent = cfg.backCopy.reference || "";
      $("#portrait-note").textContent = cfg.backCopy.portraitNote || "";
    }

    // Editorial spreads
    if (cfg.editorialSpreads?.[0]) {
      $("#spread-1-title").textContent = cfg.editorialSpreads[0].headline;
      $("#spread-1-body").textContent = cfg.editorialSpreads[0].body;
    }
    if (cfg.editorialSpreads?.[1]) {
      $("#spread-2-title").textContent = cfg.editorialSpreads[1].headline;
      $("#spread-2-body").textContent = cfg.editorialSpreads[1].body;
    }

    // Specs
    $("#spec-grid").innerHTML = (cfg.specs || [])
      .map(
        (s) =>
          `<div class="spec-card"><div class="spec-label">${escapeHtml(s.label)}</div><div class="spec-value">${escapeHtml(s.value)}</div></div>`
      )
      .join("");

    // Deliverables
    $("#deliverables-list").innerHTML = (cfg.deliverables || [])
      .map((d) => `<li>${escapeHtml(d)}</li>`)
      .join("");

    // Approval Checklist
    $("#approval-checklist").innerHTML = (cfg.approvalChecklist || [])
      .map(
        (item) => `
      <label class="check-item">
        <input type="checkbox" data-check-id="${escapeHtml(item.id)}" value="${escapeHtml(item.label)}" />
        <span><strong class="check-stage">${escapeHtml(item.stage)}</strong> ${escapeHtml(item.label)}</span>
      </label>`
      )
      .join("");
    $("#input-reviewer").placeholder = cfg.book.author || "Client Name";

    // Default edition
    if (cfg.editions?.length) {
      setEdition(cfg.editions[0].id);
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function selectCallout(idx) {
    const pin = config?.frontCallouts?.[idx];
    if (!pin) return;
    $$(".callout-pin").forEach((el, i) => el.classList.toggle("is-active", i === idx));
    $("#callout-title").textContent = `${idx + 1}. ${pin.label}`;
    $("#callout-detail").textContent = pin.detail;
  }

  /* ---------------- 3D Book Studio ---------------- */
  function applyBookTransform() {
    const book = $("#book-3d");
    if (!book) return;
    book.style.transform = `rotateX(${rotX}deg) rotateY(${rotY}deg)`;
  }

  function setEdition(editionId) {
    const ed = (config?.editions || []).find((e) => e.id === editionId);
    if (!ed) return;
    activeEdition = ed;

    $$(".seg-btn[data-edition]").forEach((b) =>
      b.classList.toggle("is-active", b.dataset.edition === ed.id)
    );

    const trimW = config.book.trimInches?.width || 6;
    const ratio = Math.max(0.08, Math.min(0.45, (ed.spineInches || 1.3) / trimW));
    const book = $("#book-3d");
    book.style.setProperty("--book-depth", `calc(var(--book-w) * ${ratio.toFixed(4)})`);
    book.classList.toggle("is-hardcover", Boolean(ed.overhang));

    const wrapSpine = $("#wrap-spine");
    const wrapSheet = $("#wraparound-sheet");
    const totalW = trimW * 2 + (ed.spineInches || 1.3);
    wrapSpine.style.flex = `${ed.spineInches} 1 0`;
    wrapSheet.style.aspectRatio = `${totalW.toFixed(2)} / ${config.book.trimInches?.height || 9}`;

    $("#meta-binding").textContent = ed.binding;
    $("#meta-finish").textContent = ed.finish;
    $("#meta-spine").textContent = `${ed.spineInches} in (${config.book.pageCount} pp)`;
    $("#meta-isbn").textContent = ed.isbnStatus;
    $("#meta-formula").textContent = ed.spineFormulaNote || "";
  }

  const PRESETS = {
    front: { x: 0, y: 0 },
    showcase: { x: -6, y: 28 },
    spine: { x: -2, y: 88 },
    back: { x: -4, y: 180 },
  };

  function setPreset(name) {
    activePreset = name;
    $$(".pill-btn[data-preset]").forEach((b) =>
      b.classList.toggle("is-active", b.dataset.preset === name)
    );

    const viewport = $("#book-viewport");
    const bookStage = $("#book-stage");
    const wrapStage = $("#wraparound-stage");
    const hint = $("#viewport-hint");

    if (name === "flat") {
      bookStage.hidden = true;
      wrapStage.hidden = false;
      viewport.classList.add("is-flat");
      hint.textContent = "Full wraparound proof";
      return;
    }

    bookStage.hidden = false;
    wrapStage.hidden = true;
    viewport.classList.remove("is-flat");
    hint.textContent = "Drag to orbit";

    const p = PRESETS[name] || PRESETS.showcase;
    rotX = p.x;
    rotY = p.y;
    applyBookTransform();
  }

  function initBookInteraction() {
    const viewport = $("#book-viewport");
    const book = $("#book-3d");
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let startRotX = rotX;
    let startRotY = rotY;

    viewport.addEventListener("pointerdown", (e) => {
      if (activePreset === "flat") return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      startRotX = rotX;
      startRotY = rotY;
      viewport.classList.add("is-dragging");
      book.classList.add("is-dragging");
      viewport.setPointerCapture(e.pointerId);
    });

    viewport.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      rotY = startRotY + dx * 0.45;
      rotX = Math.max(-42, Math.min(42, startRotX - dy * 0.35));
      applyBookTransform();
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      viewport.classList.remove("is-dragging");
      book.classList.remove("is-dragging");
    };
    viewport.addEventListener("pointerup", endDrag);
    viewport.addEventListener("pointercancel", endDrag);

    book.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") rotY -= 12;
      else if (e.key === "ArrowRight") rotY += 12;
      else if (e.key === "ArrowUp") rotX = Math.min(42, rotX + 8);
      else if (e.key === "ArrowDown") rotX = Math.max(-42, rotX - 8);
      else return;
      e.preventDefault();
      applyBookTransform();
    });

    $$(".seg-btn[data-edition]").forEach((btn) =>
      btn.addEventListener("click", () => setEdition(btn.dataset.edition))
    );
    $$(".pill-btn[data-preset]").forEach((btn) =>
      btn.addEventListener("click", () => setPreset(btn.dataset.preset))
    );
    $("#guides-toggle").addEventListener("change", (e) => {
      viewport.classList.toggle("guides-on", e.target.checked);
    });
  }

  /* ---------------- 2.5D Scroll Parallax & Corner Chrome ---------------- */
  function updateParallax() {
    const scrollY = window.scrollY;
    const vh = window.innerHeight || 900;

    // Reveal minimal corner header after scrolling past opening cover
    const header = $("#corner-header");
    const showHeader = scrollY > vh * 0.42;
    header.classList.toggle("is-visible", showHeader);
    if (showHeader) header.removeAttribute("inert");
    else header.setAttribute("inert", "");

    if (reducedMotion) return;

    // Smooth fine-pointer parallax lerp
    pointerX += (targetPointerX - pointerX) * 0.08;
    pointerY += (targetPointerY - pointerY) * 0.08;

    // Hero planes
    const hero = $("#hero");
    if (hero) {
      const heroTravel = Math.max(1, hero.offsetHeight - vh);
      const p = Math.max(0, Math.min(1, scrollY / heroTravel));

      const bg = $(".hero-bg");
      const titlePlane = $(".hero-title-plane");
      const bookPlane = $(".hero-book-plane");

      if (bg) {
        bg.style.transform = `translate3d(${pointerX * -14}px, ${p * -42 + pointerY * -10}px, 0) scale(${1.02 + p * 0.14})`;
      }
      if (titlePlane) {
        titlePlane.style.transform = `translate3d(${pointerX * -22}px, ${p * -95 + pointerY * -14}px, 0)`;
        titlePlane.style.opacity = String(Math.max(0, 1 - p * 1.45));
      }
      if (bookPlane) {
        bookPlane.style.transform = `translate3d(${pointerX * 16}px, ${p * -26 + pointerY * 12}px, 0) scale(${1 + p * 0.09})`;
      }
    }

    // Editorial parallax spreads
    $$("[data-parallax-spread]").forEach((spread) => {
      const rect = spread.getBoundingClientRect();
      if (rect.bottom < -120 || rect.top > vh + 120) return;
      const progress = (rect.top + rect.height / 2 - vh / 2) / (vh + rect.height);
      const media = spread.querySelector("[data-parallax-img]");
      if (media) {
        media.style.transform = `translate3d(0, ${(progress * 64).toFixed(1)}px, 0) scale(1.06)`;
      }
    });
  }

  function startLoop() {
    if (!reducedMotion && !isCoarsePointer) {
      window.addEventListener("pointermove", (e) => {
        targetPointerX = e.clientX / (window.innerWidth || 1) - 0.5;
        targetPointerY = e.clientY / (window.innerHeight || 1) - 0.5;
      });
    }

    const tick = () => {
      updateParallax();
      if (!reducedMotion) requestAnimationFrame(tick);
    };
    if (reducedMotion) {
      window.addEventListener("scroll", updateParallax, { passive: true });
      updateParallax();
    } else {
      requestAnimationFrame(tick);
    }
  }

  /* ---------------- Approval Dialog ---------------- */
  function buildApprovalSummary() {
    const checked = $$("#approval-checklist input:checked").map((el) => `✓ ${el.value}`);
    const unchecked = $$("#approval-checklist input:not(:checked)").map((el) => `○ ${el.value}`);
    const isbnHc = $("#input-isbn-hc").value.trim() || "Pending";
    const isbnPb = $("#input-isbn-pb").value.trim() || "Pending";
    const pages = $("#input-pages").value.trim() || `${config.book.pageCount} (provisional)`;
    const reviewer = $("#input-reviewer").value.trim() || config.book.author;
    const notes = $("#input-notes").value.trim() || "None";

    return [
      `COVER PROOF APPROVAL — ${config.book.title}`,
      `Author: ${config.book.author}`,
      `Reviewer: ${reviewer}`,
      `Date: ${new Date().toLocaleDateString("en-US")}`,
      "",
      "Checklist:",
      ...checked,
      ...unchecked,
      "",
      `Hardcover ISBN: ${isbnHc}`,
      `Paperback ISBN: ${isbnPb}`,
      `Final Page Count: ${pages}`,
      "",
      `Notes: ${notes}`,
    ].join("\n");
  }

  function initApprovalDialog() {
    const dlg = $("#approval-dialog");
    const openBtns = $$("[data-open-approval]");
    const closeBtn = $("#close-approval");
    const copyBtn = $("#copy-approval-btn");
    const emailBtn = $("#email-approval-btn");
    const status = $("#copy-status");

    openBtns.forEach((btn) =>
      btn.addEventListener("click", () => {
        status.textContent = "";
        dlg.showModal();
      })
    );
    closeBtn.addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close();
    });

    const updateMailto = () => {
      const subject = encodeURIComponent(`Cover Approval: ${config.book.title}`);
      const body = encodeURIComponent(buildApprovalSummary());
      emailBtn.href = `mailto:${config.studioEmail || "hello@studioeazy.com"}?subject=${subject}&body=${body}`;
    };

    dlg.addEventListener("input", updateMailto);
    dlg.addEventListener("change", updateMailto);
    copyBtn.addEventListener("click", async () => {
      const summary = buildApprovalSummary();
      updateMailto();
      try {
        await navigator.clipboard.writeText(summary);
        status.textContent = "Approval summary copied to clipboard.";
      } catch {
        status.textContent = "Copy unavailable. Use Send via Email or select manually.";
      }
    });
  }

  /* ---------------- Boot ---------------- */
  async function waitForHeroImages() {
    const imgs = [$("#hero-bg-img"), $("#hero-front-img")].filter(Boolean);
    await Promise.race([
      Promise.all(
        imgs.map(
          (img) =>
            new Promise((resolve) => {
              if (img.complete && img.naturalWidth > 0) return resolve();
              img.addEventListener("load", resolve, { once: true });
              img.addEventListener("error", resolve, { once: true });
            })
        )
      ),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
  }

  async function boot() {
    try {
      const res = await fetch("project.config.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const cfg = await res.json();
      populateContent(cfg);
    } catch (err) {
      console.error("Failed to load project.config.json:", err);
    }

    initBookInteraction();
    initApprovalDialog();
    applyBookTransform();
    await waitForHeroImages();

    const loader = $("#stage-loader");
    if (isScreenshot) {
      loader.style.display = "none";
      const scrollTarget = Number(params.get("scrollY") || 0);
      if (scrollTarget > 0) window.scrollTo(0, scrollTarget);
      if (params.get("preset")) setPreset(params.get("preset"));
      if (params.get("edition")) setEdition(params.get("edition"));
      if (params.get("guides") === "1") {
        $("#guides-toggle").checked = true;
        $("#book-viewport").classList.add("guides-on");
      }
      if (params.get("modal") === "1") {
        $("#approval-dialog").showModal();
      }
      document.body.id = "screenshot-ready";
    } else {
      loader.classList.add("is-done");
    }

    startLoop();
  }

  boot();
})();
