/* ============================================================================
   StudioEaZY 🤝 Client - Interactive Presentation & Encrypted Download Vault
   - Direct entry into the 6-plane PSD Living Archway Hero (instant progressive paint)
   - True IntersectionObserver lazy loading for 7+ real-world mockup canvases
   - Mobile Layer Peel Scrubber, Auto-Spinning 3D Book Studio, Fidelity Prev/Next
   - Dual Review Modes: "fiverr" (TOS-safe chat copy) vs "direct" (email + copy)
   - Two-tier vault: obfuscated preview-vault/*.bin + AES-256-GCM downloads-vault/*.enc
   ============================================================================ */

(() => {
  const params = new URLSearchParams(window.location.search);
  const isScreenshot = params.get("screenshot") === "1";
  const reducedMotion =
    params.get("reducedMotion") === "1" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;

  let config = null;
  let previewManifest = null;
  let previewSeedBytes = null;
  let downloadsManifest = null;
  let downloadAesKey = null;
  let directVault = null;
  let belowFoldHydrated = false;
  let isAcceptedShowcase = false;
  let activeDlTab = "all";
  const selectedDlIds = new Set();
  const rawBufferCache = new Map();
  const pendingFetchCache = new Map();
  const decryptedFileCache = new Map();
  const inflightFileDownloads = new Map();
  const downloadProgressListeners = new Map();
  const activeRowDownloadIds = new Set();
  let prefetchStarted = false;

  let activeEdition = null;
  let activePreset = "showcase";
  let activeCalloutIdx = 0;
  let currentPages = 546;
  let rotX = -6;
  let rotY = 28;
  let autoSpinEnabled = !reducedMotion;
  let spinPausedUntil = 0;
  let isDraggingBook = false;
  const SPIN_RESUME_DELAY_MS = 4500;
  let lastFrameTime = performance.now();
  let explodePct = 75;
  let layerPreset = "exploded";
  let pointerX = 0, pointerY = 0, targetPointerX = 0, targetPointerY = 0;
  let toastTimer = null;
  let lazyObserver = null;

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const el = $("#protect-toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("is-shown");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-shown"), 2400);
  }

  /* ---------------- Browser & Extension Deterrence ---------------- */
  function installProtectionLayer() {
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      if (this.dataset?.protected === "1") {
        showToast("Protected preview - use Download Files with your key.");
        throw new Error("Export disabled on protected preview canvas.");
      }
      return origToDataURL.apply(this, args);
    };

    const origToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (cb, ...args) {
      if (this.dataset?.protected === "1") {
        showToast("Protected preview - use Download Files with your key.");
        if (typeof cb === "function") cb(null);
        return;
      }
      return origToBlob.call(this, cb, ...args);
    };

    document.addEventListener("contextmenu", (e) => {
      if (!e.target.closest("input, textarea")) {
        e.preventDefault();
        showToast("Protected preview - use Download Files with your key.");
      }
    });

    document.addEventListener("dragstart", (e) => {
      if (!e.target.closest("input, textarea")) e.preventDefault();
    });

    document.addEventListener("keydown", (e) => {
      const k = (e.key || "").toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      const blocked =
        e.key === "F12" ||
        (ctrl && ["s", "u", "p"].includes(k)) ||
        (ctrl && e.shiftKey && ["i", "j", "c", "s"].includes(k));
      if (blocked) {
        e.preventDefault();
        e.stopPropagation();
        showToast("Protected preview - use Download Files with your key.");
      }
    }, true);
  }

  /* ---------------- Preview Stream & WebCrypto AES-256-GCM ---------------- */
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function unxorStream(buf, seedBytes) {
    const src = new Uint8Array(buf);
    const out = new Uint8Array(src.length);
    const slen = seedBytes.length;
    for (let i = 0; i < src.length; i++) out[i] = src[i] ^ seedBytes[i % slen] ^ ((i * 31) & 0xff);
    return out.buffer;
  }

  async function deriveAesKey(passphrase, saltB64, iterations) {
    const baseKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: b64ToBytes(saltB64), iterations, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
  }

  async function decryptAesGcm(key, buf) {
    const raw = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, key, raw.slice(12));
  }

  async function loadPreviewBuffer(logicalPath) {
    if (rawBufferCache.has(logicalPath)) return rawBufferCache.get(logicalPath);
    if (pendingFetchCache.has(logicalPath)) return pendingFetchCache.get(logicalPath);

    const promise = (async () => {
      if (previewManifest && previewSeedBytes) {
        const meta = previewManifest.entries?.[logicalPath];
        if (!meta) throw new Error(`Missing preview vault entry: ${logicalPath}`);
        const res = await fetch(meta.file);
        if (!res.ok) throw new Error(`Failed preview fetch: ${meta.file}`);
        const item = { bytes: unxorStream(await res.arrayBuffer(), previewSeedBytes), mime: meta.mime || "image/webp" };
        rawBufferCache.set(logicalPath, item);
        return item;
      }
      const res = await fetch(logicalPath);
      if (!res.ok) throw new Error(`Failed asset fetch: ${logicalPath}`);
      const item = { bytes: await res.arrayBuffer(), mime: res.headers.get("content-type") || "image/webp" };
      rawBufferCache.set(logicalPath, item);
      return item;
    })();

    pendingFetchCache.set(logicalPath, promise);
    try {
      return await promise;
    } finally {
      pendingFetchCache.delete(logicalPath);
    }
  }

  function stampWatermark(ctx, w, h) {
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-0.48);
    const fontSize = Math.max(14, Math.round(Math.min(w, h) * 0.036));
    ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = "rgba(242, 234, 215, 0.075)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const label = "StudioEaZY · Preview";
    const stepX = fontSize * 14, stepY = fontSize * 5.2, span = Math.max(w, h) * 1.4;
    for (let y = -span; y <= span; y += stepY) {
      for (let x = -span; x <= span; x += stepX) {
        ctx.fillText(label, x + (Math.round(y / stepY) % 2 ? stepX * 0.5 : 0), y);
      }
    }
    ctx.restore();
  }

  async function paintCanvas(canvas, logicalPath, watermark = false) {
    if (!canvas || !logicalPath) return;
    try {
      const { bytes, mime } = await loadPreviewBuffer(logicalPath);
      const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      canvas.dataset.wmPath = logicalPath;
      canvas.dataset.wmDesired = watermark ? "1" : "0";
      if (watermark && !isAcceptedShowcase && !downloadAesKey) stampWatermark(ctx, canvas.width, canvas.height);
      canvas.parentElement?.classList?.add("is-loaded");
    } catch (err) {
      console.error("Canvas render error:", logicalPath, err);
    }
  }

  async function repaintCleanCanvases() {
    const painted = $$('canvas[data-wm-desired="1"]').filter((c) => c.width > 0 && c.dataset.wmPath);
    await Promise.all(painted.map((c) => paintCanvas(c, c.dataset.wmPath, false)));
  }

  async function paintAllStaticCanvases(excludeSelector = null) {
    const a = config?.assets || {};
    const list = $$("canvas[data-asset-key]").filter((c) => !excludeSelector || !c.matches(excludeSelector));
    await Promise.all(list.map((c) => paintCanvas(c, a[c.dataset.assetKey], c.dataset.watermark === "1")));
  }

  /* ---------------- Utilities & Theme ---------------- */
  function formatDateShort(iso) {
    try { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); }
    catch { return ""; }
  }

  function applyTheme(theme) {
    if (!theme) return;
    const root = document.documentElement.style;
    const map = { bgDeep: "--bg-deep", bgForest: "--bg-forest", bgSurface: "--bg-surface", bgCardLight: "--bg-card-light", inkLight: "--ink-light", inkMuted: "--ink-muted", inkDark: "--ink-dark", accentGold: "--accent-gold", accentOlive: "--accent-olive", stone: "--stone", earth: "--earth" };
    for (const [k, cssVar] of Object.entries(map)) if (theme[k]) root.setProperty(cssVar, theme[k]);
  }

  /* ---------------- Live Amazon KDP Spine Math ---------------- */
  function calcSpineInches(edition, pages) {
    const base = pages * 0.0025;
    return edition?.overhang ? Number((base + 0.195).toFixed(3)) : Number(base.toFixed(3));
  }

  function updateSpineMetrics() {
    if (!config || !activeEdition) return;
    const pages = Math.max(80, Math.min(900, Math.round(currentPages)));
    const spineIn = calcSpineInches(activeEdition, pages);
    const trimW = config.book.trimInches?.width || 6;
    const trimH = config.book.trimInches?.height || 9;
    const ratio = Math.max(0.06, Math.min(0.46, spineIn / trimW));

    const book = $("#book-3d");
    if (book) {
      book.style.setProperty("--book-depth", `calc(var(--book-w) * ${ratio.toFixed(4)})`);
      book.classList.toggle("is-hardcover", Boolean(activeEdition.overhang));
    }
    const wrapSpine = $("#wrap-spine");
    const wrapSheet = $("#wraparound-sheet");
    if (wrapSpine && wrapSheet) {
      wrapSpine.style.flex = `${spineIn} 1 0`;
      wrapSheet.style.aspectRatio = `${(trimW * 2 + spineIn).toFixed(2)} / ${trimH}`;
    }

    const tag = pages === (config.book.pageCount || 546) ? " (provisional)" : " (live est.)";
    $("#meta-binding").textContent = activeEdition.binding;
    $("#meta-finish").textContent = activeEdition.finish;
    $("#meta-spine").textContent = `${spineIn} in (${pages} pp)`;
    $("#meta-isbn").textContent = activeEdition.isbnStatus;
    $("#meta-formula").textContent = activeEdition.overhang
      ? `${pages} pp × 0.0025 in cream + 0.195 in case laminate allowance.`
      : `${pages} pp × 0.0025 in cream uncoated (Amazon KDP formula).`;

    const ledgerPages = $("#ledger-page-count");
    if (ledgerPages) ledgerPages.textContent = `${pages} pages${tag}`;
    const approvalPages = $("#input-pages");
    if (approvalPages && !approvalPages.dataset.userEdited) approvalPages.value = String(pages);
  }

  /* ---------------- Living Hero + Exploded Stack + Mobile Peel Scrubber ---------------- */
  function buildLayerDom(layers) {
    const heroContainer = $("#living-cover");
    const stack = $("#layer-stack-3d");
    const toggles = $("#layer-toggles");
    if (!heroContainer || !stack || !toggles || !layers.length) return { heroLayers: [] };

    const heroLayers = layers.filter((l) => !l.isMaster);
    heroContainer.innerHTML = heroLayers
      .map((l) => `<canvas class="protected-canvas lc-layer" data-protected="1" ${l.id === "type" ? 'data-watermark="1"' : ""} data-layer-id="${escapeHtml(l.id)}" aria-hidden="true"></canvas>`)
      .join("");

    stack.innerHTML = layers
      .map((l) => `<div class="exploded-plane" data-plane-id="${escapeHtml(l.id)}"><canvas class="protected-canvas" data-protected="1" ${l.isMaster ? 'data-watermark="1"' : ""} data-plane-canvas="${escapeHtml(l.id)}" aria-hidden="true"></canvas></div>`)
      .join("");

    const reversed = [...layers].reverse();
    toggles.innerHTML = reversed
      .map(
        (l, idx) => `
      <label class="layer-row" data-row-id="${escapeHtml(l.id)}">
        <input type="checkbox" checked data-toggle-layer="${escapeHtml(l.id)}" />
        <span>
          <span class="layer-row-title">${escapeHtml(l.name)}</span>
          <span class="layer-row-role">${escapeHtml(l.role)}</span>
        </span>
        <span class="layer-index">${String(layers.length - idx).padStart(2, "0")}</span>
      </label>`
      )
      .join("");

    // Mobile Peel Scrubber
    const peelRange = $("#mobile-peel-range");
    const peelPills = $("#mobile-peel-pills");
    peelRange.max = String(layers.length);
    peelRange.value = String(layers.length);
    peelPills.innerHTML = layers
      .map((l, i) => `<button type="button" class="peel-pill is-on ${i === layers.length - 1 ? "is-top" : ""}" data-peel-step="${i + 1}">${String(i + 1).padStart(2, "0")}</button>`)
      .join("");

    const applyPeelCount = (count) => {
      const n = Math.max(1, Math.min(layers.length, Number(count)));
      peelRange.value = String(n);
      $("#mobile-peel-count").textContent = `${n} / ${layers.length} visible`;
      layers.forEach((l, i) => {
        const visible = i < n;
        const plane = $(`.exploded-plane[data-plane-id="${l.id}"]`);
        const cb = $(`[data-toggle-layer="${l.id}"]`);
        if (plane) plane.classList.toggle("is-hidden", !visible);
        if (cb) cb.checked = visible;
      });
      $$(".peel-pill").forEach((b, i) => {
        b.classList.toggle("is-on", i < n);
        b.classList.toggle("is-top", i === n - 1);
      });
      const active = layers[n - 1];
      if (active) {
        $("#mobile-peel-title").textContent = `${String(n).padStart(2, "0")} · ${active.name}`;
        $("#mobile-peel-role").textContent = active.role;
      }
    };

    peelRange.addEventListener("input", () => applyPeelCount(peelRange.value));
    $$(".peel-pill").forEach((b) => b.addEventListener("click", () => applyPeelCount(b.dataset.peelStep)));
    applyPeelCount(layers.length);

    $$("[data-toggle-layer]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const plane = $(`.exploded-plane[data-plane-id="${cb.dataset.toggleLayer}"]`);
        if (plane) plane.classList.toggle("is-hidden", !cb.checked);
      });
    });

    $$(".layer-row").forEach((row) => {
      row.addEventListener("pointerenter", () => $(`.exploded-plane[data-plane-id="${row.dataset.rowId}"]`)?.classList.add("is-highlighted"));
      row.addEventListener("pointerleave", () => $(`.exploded-plane[data-plane-id="${row.dataset.rowId}"]`)?.classList.remove("is-highlighted"));
    });

    $("#explode-slider").addEventListener("input", (e) => {
      explodePct = Number(e.target.value);
      updateExplodedStack();
    });
    $$("[data-layer-preset]").forEach((btn) => btn.addEventListener("click", () => setLayerPreset(btn.dataset.layerPreset)));

    updateExplodedStack();
    return { heroLayers };
  }

  async function paintHeroLayers(heroLayers) {
    const heroContainer = $("#living-cover");
    const a = config?.assets || {};
    await Promise.all([
      paintCanvas($("#hero-bg-canvas"), a.heroBackdrop, false),
      ...heroLayers.map((l) => paintCanvas(heroContainer.querySelector(`[data-layer-id="${l.id}"]`), l.src, l.id === "type")),
    ]);
    $("#hero-lqip")?.classList.add("is-faded");
  }

  async function paintBelowFoldLayers(layers) {
    if (belowFoldHydrated) return;
    belowFoldHydrated = true;
    const stack = $("#layer-stack-3d");
    await Promise.all([
      paintAllStaticCanvases("#hero-bg-canvas"),
      ...layers.map((l) => paintCanvas(stack.querySelector(`[data-plane-canvas="${l.id}"]`), l.src, Boolean(l.isMaster))),
    ]);
  }

  function scheduleBelowFoldHydration(layers) {
    const trigger = () => paintBelowFoldLayers(layers);
    if (window.scrollY > 80) {
      trigger();
      return;
    }
    const anchor = $("#layers-showcase");
    if (anchor && "IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            io.disconnect();
            trigger();
          }
        },
        { rootMargin: "420px 0px" }
      );
      io.observe(anchor);
      window.addEventListener("scroll", () => { io.disconnect(); trigger(); }, { once: true, passive: true });
    } else {
      setTimeout(trigger, 1200);
    }
  }

  function setLayerPreset(name) {
    layerPreset = name;
    $$("[data-layer-preset]").forEach((b) => b.classList.toggle("is-active", b.dataset.layerPreset === name));
    if (name === "composite") explodePct = 0;
    else if (name === "exploded") explodePct = 75;
    else if (name === "archway") explodePct = 92;
    $("#explode-slider").value = String(explodePct);
    updateExplodedStack();
  }

  function updateExplodedStack() {
    const stack = $("#layer-stack-3d");
    const layers = config?.layers || [];
    if (!stack || !layers.length) return;
    $("#explode-readout").textContent = `${explodePct}%`;
    const factor = explodePct / 100;
    if (layerPreset === "composite" && explodePct === 0) stack.style.transform = "rotateX(0deg) rotateY(0deg) scale(1.12)";
    else if (layerPreset === "archway") stack.style.transform = `rotateX(10deg) rotateY(${(-22 * factor).toFixed(1)}deg) scale(0.96)`;
    else stack.style.transform = `rotateX(${(16 * factor).toFixed(1)}deg) rotateY(${(-42 * factor).toFixed(1)}deg) scale(${(1.06 - 0.16 * factor).toFixed(3)})`;
    const gap = layerPreset === "archway" ? 96 : 82;
    const center = (layers.length - 1) / 2;
    layers.forEach((l, i) => {
      const plane = $(`.exploded-plane[data-plane-id="${l.id}"]`);
      if (plane) plane.style.transform = `translateZ(${((i - center) * gap * factor).toFixed(1)}px)`;
    });
  }

  /* ---------------- Lazy-Loaded 7 Real-World Mockups Gallery ---------------- */
  function buildMockupsGallery(mockups) {
    const grid = $("#mockups-bento");
    if (!grid || !mockups?.length) return;

    grid.innerHTML = mockups
      .map(
        (m) => `
      <figure class="mockup-tile ${m.span === "full" ? "is-full" : ""}" data-mockup-id="${escapeHtml(m.id)}">
        <div class="mockup-frame">
          <canvas class="protected-canvas" data-protected="1" data-watermark="1" data-lazy-src="${escapeHtml(m.src)}" aria-label="${escapeHtml(m.title)}"></canvas>
        </div>
        <figcaption class="mockup-cap">
          <span class="mockup-title">${escapeHtml(m.title)}</span>
          <span class="mockup-sub">${escapeHtml(m.caption)}</span>
        </figcaption>
      </figure>`
      )
      .join("");

    const lazyCanvases = $$("[data-lazy-src]");
    const armObserver = () => {
      if (lazyObserver) return;
      if ("IntersectionObserver" in window) {
        lazyObserver = new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (!entry.isIntersecting) return;
              const c = entry.target;
              lazyObserver.unobserve(c);
              paintCanvas(c, c.dataset.lazySrc, true);
            });
          },
          { rootMargin: "240px 0px" }
        );
        lazyCanvases.forEach((c) => lazyObserver.observe(c));
      } else {
        lazyCanvases.forEach((c) => paintCanvas(c, c.dataset.lazySrc, true));
      }
    };
    // Strictly defer observing mockups until user begins scrolling (zero initial-load bytes!)
    if (isScreenshot || window.scrollY > 40) armObserver();
    else window.addEventListener("scroll", armObserver, { once: true, passive: true });
  }

  /* ---------------- Dual Review Mode (Fiverr vs Direct) ---------------- */
  function configureApprovalMode(mode) {
    const isFiverr = mode !== "direct";
    const btnLabel = isFiverr ? "Share Feedback" : "Approve Cover";
    $("#header-approval-btn").textContent = btnLabel;
    $("#colophon-approval-btn").textContent = btnLabel;
    $("#footer-approval-btn").textContent = btnLabel;

    if (isFiverr) {
      $("#approval-heading").textContent = "Proof Review & Feedback";
      $("#approval-sub").textContent = "Copy your notes below to share right back in our Fiverr chat.";
      $("#copy-approval-btn").textContent = "Copy Feedback for Fiverr Chat";
      $("#email-approval-btn").hidden = true;
    } else {
      $("#approval-heading").textContent = "Cover Proof Approval";
      $("#approval-sub").textContent = "Stage 1 Front Cover & Stage 2 Complete Wraparound Review.";
      $("#copy-approval-btn").textContent = "Copy Approval Summary";
      $("#email-approval-btn").hidden = false;
    }
  }

  /* ---------------- Smart Download Tracker + URL Magic Key + Zero-Rebuild Unlock ---------------- */
  const DL_CAT_LABELS = {
    all: "All Files",
    delivery: "Delivery Files",
    mockups: "Mockups",
    extras: "Extras",
  };
  const TRACKER_KEY = `eazy_dl_tracker_${location.pathname}`;
  const SAVED_DL_KEY = `eazy_dl_key_${location.pathname}`;

  function loadTracker() {
    try { return JSON.parse(localStorage.getItem(TRACKER_KEY) || "{}"); }
    catch { return {}; }
  }

  function recordDownloadInTracker(item) {
    if (!item?.id) return;
    const map = loadTracker();
    map[item.id] = { hash: item.contentHash || "", fileName: item.fileName, at: Date.now() };
    try { localStorage.setItem(TRACKER_KEY, JSON.stringify(map)); } catch {}
  }

  function getTrackerStatus(item, tracker) {
    const hasHistory = Object.keys(tracker).length > 0;
    const rec = tracker[item.id] || Object.values(tracker).find((r) => r.fileName === item.fileName);
    if (!rec) return hasHistory ? "new" : "none";
    if (item.contentHash && rec.hash && rec.hash !== item.contentHash) return "updated";
    return "downloaded";
  }

  function extractMagicKeyFromUrl() {
    const k = (params.get("k") || params.get("key") || "").trim();
    if (k) return k;
    const rawSearch = window.location.search || "";
    if (rawSearch.startsWith("?!")) {
      return decodeURIComponent(rawSearch.slice(2).split("&")[0]).trim();
    }
    const rawHash = window.location.hash || "";
    if (rawHash.startsWith("#k=")) {
      return decodeURIComponent(rawHash.slice(3).split("&")[0]).trim();
    }
    return "";
  }

  async function verifyAndStoreDownloadKey(candidate, cleanUrl = false) {
    if (!candidate || !downloadsManifest) return false;
    try {
      const key = await deriveAesKey(candidate, downloadsManifest.salt, downloadsManifest.iterations);
      const checkText = new TextDecoder().decode(await decryptAesGcm(key, b64ToBytes(downloadsManifest.check)));
      if (checkText !== "STUDIOEAZY-DOWNLOADS-V2") return false;
      if (downloadsManifest.version === 4 && downloadsManifest.mode === "direct-secret-urls" && downloadsManifest.encryptedPayload) {
        const payloadText = new TextDecoder().decode(await decryptAesGcm(key, b64ToBytes(downloadsManifest.encryptedPayload)));
        directVault = JSON.parse(payloadText);
      } else {
        directVault = null;
      }
      downloadAesKey = key;
      try { localStorage.setItem(SAVED_DL_KEY, candidate); } catch {}
      if (cleanUrl && window.history?.replaceState) {
        const cleanHash = (window.location.hash || "").startsWith("#k=") ? "" : window.location.hash;
        window.history.replaceState({}, document.title, window.location.pathname + cleanHash);
      }
      return true;
    } catch {
      return false;
    }
  }

  async function tryAutoUnlockFromState() {
    let remoteState = null;
    try {
      const res = await fetch("unlock-state.json", { cache: "no-store" });
      if (res.ok) remoteState = await res.json();
    } catch {
      remoteState = null;
    }

    if (remoteState) {
      isAcceptedShowcase = Boolean(remoteState.accepted || remoteState.unlocked);
    }

    if (downloadAesKey || !downloadsManifest) return Boolean(downloadAesKey);

    // 1. Chat-safe URL magic key (?k=KEY, ?key=KEY, #k=KEY, or legacy ?!KEY)
    const urlKey = extractMagicKeyFromUrl();
    if (urlKey && (await verifyAndStoreDownloadKey(urlKey, true))) return true;

    // 2. Previously verified key remembered for this delivery
    try {
      const saved = localStorage.getItem(SAVED_DL_KEY);
      if (saved && (await verifyAndStoreDownloadKey(saved, false))) return true;
    } catch {}

    // 3. Zero-rebuild remote unlock-state.json (full public unlock)
    if (remoteState?.unlocked && remoteState?.key) {
      return await verifyAndStoreDownloadKey(remoteState.key, false);
    }
    return false;
  }

  function updateTrackerSummaryUI() {
    const entries = downloadsManifest?.entries || [];
    const tracker = loadTracker();
    const hasHistory = Object.keys(tracker).length > 0;
    const missingOrUpdated = hasHistory
      ? entries.filter((e) => {
          const st = getTrackerStatus(e, tracker);
          return st === "new" || st === "updated";
        })
      : [];

    // Banner inside Download Vault
    const banner = $("#dl-tracker-banner");
    const textEl = $("#dl-tracker-text");
    const btnEl = $("#dl-select-missing-btn");
    if (banner && textEl && btnEl) {
      banner.hidden = !downloadAesKey || missingOrUpdated.length === 0;
      if (missingOrUpdated.length > 0) {
        const updatedN = missingOrUpdated.filter((e) => getTrackerStatus(e, tracker) === "updated").length;
        const newN = missingOrUpdated.length - updatedN;
        const parts = [];
        if (newN > 0) parts.push(`${newN} new`);
        if (updatedN > 0) parts.push(`${updatedN} updated`);
        textEl.textContent = `Since your last download: ${parts.join(" and ")}.`;
        btnEl.textContent = `Select Missing / Updated (${missingOrUpdated.length})`;
      }
    }

    // Subtle badge on Download Files buttons when new/updated files exist
    $$("[data-open-downloads]").forEach((btn) => {
      let badge = btn.querySelector(".dl-btn-badge");
      if (missingOrUpdated.length > 0) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "dl-btn-badge";
          btn.appendChild(badge);
        }
        badge.textContent = String(missingOrUpdated.length);
      } else if (badge) {
        badge.remove();
      }
    });
  }

  function filteredDlEntries() {
    const entries = downloadsManifest?.entries || [];
    if (activeDlTab === "all") return entries;
    return entries.filter((e) => (e.category || "delivery") === activeDlTab);
  }

  function updateBatchBar() {
    const bar = $("#dl-batch-bar");
    const batchBtn = $("#dl-batch-btn");
    const zipBtn = $("#dl-batch-zip-btn");
    const selectAll = $("#dl-select-all");
    const selectLabel = $("#dl-select-label");
    if (!bar || !batchBtn) return;

    const unlocked = Boolean(downloadAesKey);
    const items = filteredDlEntries();
    bar.hidden = !unlocked || items.length === 0;
    if (!unlocked) return;

    const tabSelectedCount = items.filter((e) => selectedDlIds.has(e.id)).length;
    batchBtn.disabled = tabSelectedCount === 0;
    batchBtn.textContent = `Download Selected (${tabSelectedCount})`;

    if (zipBtn) {
      zipBtn.hidden = tabSelectedCount < 2;
      zipBtn.disabled = tabSelectedCount < 2;
      zipBtn.textContent = `Download as ZIP (${tabSelectedCount})`;
    }

    selectAll.checked = items.length > 0 && tabSelectedCount === items.length;
    selectAll.indeterminate = tabSelectedCount > 0 && tabSelectedCount < items.length;
    selectLabel.textContent = activeDlTab === "all" ? `Select all (${items.length})` : `Select all in ${DL_CAT_LABELS[activeDlTab]} (${items.length})`;
  }

  function renderDownloadTabs() {
    const tabsEl = $("#dl-tabs");
    if (!tabsEl) return;
    const entries = downloadsManifest?.entries || [];
    const counts = {
      all: entries.length,
      delivery: entries.filter((e) => (e.category || "delivery") === "delivery").length,
      mockups: entries.filter((e) => e.category === "mockups").length,
      extras: entries.filter((e) => e.category === "extras").length,
    };
    const order = ["all", "delivery", "mockups", "extras"].filter((k) => k === "all" || counts[k] > 0);
    tabsEl.innerHTML = order
      .map(
        (k) => `<button type="button" role="tab" aria-selected="${activeDlTab === k}" class="dl-tab ${activeDlTab === k ? "is-active" : ""}" data-dl-tab="${k}">${DL_CAT_LABELS[k]}<span class="dl-tab-count">(${counts[k]})</span></button>`
      )
      .join("");
    $$("[data-dl-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeDlTab = btn.dataset.dlTab;
        renderDownloadTabs();
        renderDownloadsList();
      });
    });
  }

  /* ---------------- Fast Cached Download Engine & Pure-JS Store-Mode ZIP ---------------- */
  const DL_ZIP_FOLDERS = {
    delivery: "Delivery-Files",
    mockups: "Mockups",
    extras: "Extras",
  };

  let crc32Table = null;
  function getCrc32Table() {
    if (crc32Table) return crc32Table;
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    crc32Table = t;
    return t;
  }

  function crc32(bytes) {
    const t = getCrc32Table();
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) crc = t[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function dosDateTime(date = new Date()) {
    const year = Math.max(1980, date.getFullYear());
    const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
    return { dosDate, dosTime };
  }

  function buildStoreZipBlob(files) {
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    const { dosDate, dosTime } = dosDateTime();
    let offset = 0;

    for (const entry of files) {
      const nameBytes = enc.encode(entry.path.replace(/\\/g, "/"));
      const data = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes);
      const crc = crc32(data);
      const size = data.length;

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const ldv = new DataView(localHeader.buffer);
      ldv.setUint32(0, 0x04034B50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(6, 0x0800, true); // UTF-8 filename flag
      ldv.setUint16(8, 0, true); // Store (no compression)
      ldv.setUint16(10, dosTime, true);
      ldv.setUint16(12, dosDate, true);
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, size, true);
      ldv.setUint32(22, size, true);
      ldv.setUint16(26, nameBytes.length, true);
      ldv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, data);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(centralHeader.buffer);
      cdv.setUint32(0, 0x02014B50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0x0800, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint16(12, dosTime, true);
      cdv.setUint16(14, dosDate, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, size, true);
      cdv.setUint32(24, size, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);
      cdv.setUint16(32, 0, true);
      cdv.setUint16(34, 0, true);
      cdv.setUint16(36, 0, true);
      cdv.setUint32(38, 0, true);
      cdv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + size;
    }

    const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054B50, true);
    edv.setUint16(4, 0, true);
    edv.setUint16(6, 0, true);
    edv.setUint16(8, files.length, true);
    edv.setUint16(10, files.length, true);
    edv.setUint32(12, centralSize, true);
    edv.setUint32(16, offset, true);
    edv.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, eocd], { type: "application/zip" });
  }

  function formatMbShort(bytes) {
    if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  function notifyProgress(itemId, loaded, total) {
    const listeners = downloadProgressListeners.get(itemId);
    if (!listeners) return;
    listeners.forEach((fn) => { try { fn(loaded, total); } catch {} });
  }

  async function fetchAndDecryptEntry(item, onProgress = null) {
    if (!item || !downloadAesKey) throw new Error("Downloads are locked.");
    if (decryptedFileCache.has(item.id)) {
      const cached = decryptedFileCache.get(item.id);
      if (onProgress) onProgress(cached.length, cached.length);
      return cached;
    }

    let listeners = downloadProgressListeners.get(item.id);
    if (!listeners) {
      listeners = new Set();
      downloadProgressListeners.set(item.id, listeners);
    }
    if (onProgress) listeners.add(onProgress);

    try {
      let promise = inflightFileDownloads.get(item.id);
      if (!promise) {
        promise = (async () => {
          // Default HTTP caching is safe because downloads-vault/*.enc filenames are content-hashed.
          const res = await fetch(item.file);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const totalHeader = Number(res.headers.get("content-length") || 0);
          const expectedTotal = totalHeader > 0 ? totalHeader : (Number(item.bytes) || 0);

          let encBytes;
          if (res.body && typeof res.body.getReader === "function") {
            const reader = res.body.getReader();
            const chunks = [];
            let loaded = 0;
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value && value.length) {
                chunks.push(value);
                loaded += value.length;
                notifyProgress(item.id, loaded, Math.max(expectedTotal, loaded));
              }
            }
            encBytes = new Uint8Array(loaded);
            let pos = 0;
            for (const c of chunks) {
              encBytes.set(c, pos);
              pos += c.length;
            }
          } else {
            encBytes = new Uint8Array(await res.arrayBuffer());
            notifyProgress(item.id, encBytes.length, Math.max(expectedTotal, encBytes.length));
          }

          const plainBuf = await decryptAesGcm(downloadAesKey, encBytes);
          const plainBytes = new Uint8Array(plainBuf);
          decryptedFileCache.set(item.id, plainBytes);
          notifyProgress(item.id, plainBytes.length, plainBytes.length);
          return plainBytes;
        })();
        inflightFileDownloads.set(item.id, promise);
        promise.finally(() => inflightFileDownloads.delete(item.id));
      }
      return await promise;
    } finally {
      if (onProgress && listeners) {
        listeners.delete(onProgress);
        if (listeners.size === 0) downloadProgressListeners.delete(item.id);
      }
    }
  }

  function triggerBlobDownload(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function triggerDirectDownload(url, fileName) {
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName || "";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function saveEncryptedEntry(item, onProgress = null) {
    // Version 4 native CDN mode (R2 / Backblaze B2): 0ms native browser download!
    const directUrl = directVault?.entries?.[item.id];
    if (directUrl) {
      triggerDirectDownload(directUrl, item.fileName);
      if (onProgress) onProgress(item.bytes || 1, item.bytes || 1);
      recordDownloadInTracker(item);
      return;
    }
    const plainBytes = await fetchAndDecryptEntry(item, onProgress);
    triggerBlobDownload(new Blob([plainBytes], { type: item.mime }), item.fileName);
    recordDownloadInTracker(item);
  }

  function safeZipName(suffix = "Delivery") {
    const raw = (config?.book?.title || config?.clientHandle || config?.clientSlug || "StudioEaZY-Files").trim();
    const clean = raw.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "");
    return `${clean || "StudioEaZY"}-${suffix}.zip`;
  }

  function warmDeliveryDownloads() {
    if (prefetchStarted || !downloadAesKey || !downloadsManifest || directVault) return;
    prefetchStarted = true;
    const targets = (downloadsManifest.entries || []).filter((e) => (e.category || "delivery") === "delivery");
    if (!targets.length) return;
    let cursor = 0;
    const workers = Math.min(2, targets.length);
    const runWorker = async () => {
      while (cursor < targets.length) {
        const item = targets[cursor++];
        if (decryptedFileCache.has(item.id) || inflightFileDownloads.has(item.id)) continue;
        try { await fetchAndDecryptEntry(item); } catch {}
      }
    };
    for (let i = 0; i < workers; i++) runWorker();
  }

  function updateRowBadgeInPlace(item) {
    const row = document.querySelector(`.dl-row[data-row-item="${item.id}"]`);
    if (!row) return;
    const nameEl = row.querySelector(".dl-row-name");
    if (!nameEl) return;
    nameEl.querySelector(".dl-badge")?.remove();
    const badge = document.createElement("span");
    badge.className = "dl-badge dl-badge-downloaded";
    badge.textContent = "Downloaded";
    nameEl.appendChild(badge);
  }

  function syncUnlockChrome() {
    const unlocked = Boolean(downloadAesKey);
    $("#download-unlock-form").hidden = unlocked;
    $("#dl-unlocked-banner").hidden = !unlocked;
    if (unlocked) {
      $("#dl-status").classList.remove("is-error");
      $("#dl-status").textContent = "";
    }
  }

  function renderDownloadsList() {
    const container = $("#dl-list");
    if (!container) return;
    syncUnlockChrome();
    renderDownloadTabs();

    const entries = filteredDlEntries();
    if (!entries.length) {
      container.innerHTML = `<div class="dl-row is-locked-row"><div class="dl-thumb"><span class="dl-thumb-badge">FILE</span></div><div class="dl-row-meta"><div class="dl-row-name">No files in this category</div><div class="dl-row-sub">Check another tab or redeploy with files attached.</div></div></div>`;
      updateBatchBar();
      return;
    }

    const unlocked = Boolean(downloadAesKey);
    const tracker = loadTracker();
    container.innerHTML = entries
      .map((item) => {
        const cat = DL_CAT_LABELS[item.category || "delivery"] || "File";
        const st = getTrackerStatus(item, tracker);
        const badgeHtml =
          st === "updated"
            ? `<span class="dl-badge dl-badge-updated">Updated</span>`
            : st === "new"
              ? `<span class="dl-badge dl-badge-new">New</span>`
              : st === "downloaded"
                ? `<span class="dl-badge dl-badge-downloaded">Downloaded</span>`
                : "";
        const thumbHtml = item.thumbKey
          ? `<canvas class="protected-canvas" data-protected="1" data-dl-thumb="${escapeHtml(item.thumbKey)}" aria-hidden="true"></canvas>`
          : `<span class="dl-thumb-badge">${escapeHtml(item.ext || "FILE")}</span>`;
        const checked = selectedDlIds.has(item.id) ? "checked" : "";
        const isActive = activeRowDownloadIds.has(item.id);
        return `
      <div class="dl-row ${unlocked ? "" : "is-locked-row"}" data-row-item="${escapeHtml(item.id)}">
        ${unlocked ? `<input type="checkbox" class="dl-row-check" data-dl-check="${escapeHtml(item.id)}" ${checked} aria-label="Select ${escapeHtml(item.label)}" />` : ""}
        <div class="dl-thumb">${thumbHtml}</div>
        <div class="dl-row-meta">
          <div class="dl-row-name">${escapeHtml(item.label)}${badgeHtml}</div>
          <div class="dl-row-sub"><span class="dl-cat-tag">${escapeHtml(cat)}</span>${escapeHtml(item.fileName)} · ${escapeHtml(item.sizeLabel)}</div>
        </div>
        ${unlocked ? `<button type="button" class="btn btn-accent" data-dl-id="${escapeHtml(item.id)}" ${isActive ? "disabled" : ""}>${isActive ? "Downloading..." : "Download"}</button>` : `<span class="dl-locked-pill">Locked</span>`}
      </div>`;
      })
      .join("");

    // Paint thumbnails from cached preview-vault (zero extra network bytes if already viewed)
    $$("[data-dl-thumb]").forEach((c) => paintCanvas(c, c.dataset.dlThumb, false));

    if (unlocked) {
      $$("[data-dl-check]").forEach((cb) => {
        cb.addEventListener("change", () => {
          if (cb.checked) selectedDlIds.add(cb.dataset.dlCheck);
          else selectedDlIds.delete(cb.dataset.dlCheck);
          updateBatchBar();
        });
      });

      $$("[data-dl-id]").forEach((btn) => {
        const item = (downloadsManifest?.entries || []).find((e) => e.id === btn.dataset.dlId);
        if (!item) return;

        // Pre-warm on hover / keyboard focus (skip in native direct-URL mode)
        const prewarm = () => {
          if (directVault) return;
          if (!decryptedFileCache.has(item.id) && !inflightFileDownloads.has(item.id)) {
            fetchAndDecryptEntry(item).catch(() => {});
          }
        };
        btn.addEventListener("pointerenter", prewarm, { once: true });
        btn.addEventListener("focus", prewarm, { once: true });

        btn.addEventListener("click", async () => {
          if (activeRowDownloadIds.has(item.id)) return;
          activeRowDownloadIds.add(item.id);
          const alreadyCached = decryptedFileCache.has(item.id);
          btn.disabled = true;
          btn.textContent = alreadyCached ? "Saving..." : "Starting...";
          const dlg = $("#download-dialog");
          try {
            await saveEncryptedEntry(item, (loaded, total) => {
              const liveBtn = document.querySelector(`[data-dl-id="${item.id}"]`);
              if (!liveBtn) return;
              if (total > 0) {
                const pct = Math.min(99, Math.max(1, Math.round((loaded / total) * 100)));
                liveBtn.textContent = `Downloading ${pct}%`;
              } else {
                liveBtn.textContent = "Downloading...";
              }
            });
            updateRowBadgeInPlace(item);
            updateTrackerSummaryUI();
            if (!dlg?.open) showToast(`Saved ${item.fileName}`);
            const liveBtn = document.querySelector(`[data-dl-id="${item.id}"]`);
            if (liveBtn) liveBtn.textContent = "Saved";
            setTimeout(() => {
              activeRowDownloadIds.delete(item.id);
              const b = document.querySelector(`[data-dl-id="${item.id}"]`);
              if (b) {
                b.disabled = false;
                b.textContent = "Download";
              }
            }, 1100);
          } catch (err) {
            console.error("Download decrypt error:", err);
            activeRowDownloadIds.delete(item.id);
            const liveBtn = document.querySelector(`[data-dl-id="${item.id}"]`);
            if (liveBtn) {
              liveBtn.disabled = false;
              liveBtn.textContent = "Retry";
            }
            const status = $("#dl-status");
            status.classList.add("is-error");
            status.textContent = "Could not download file. Please check your key or try again.";
            if (!dlg?.open) showToast(`Failed: ${item.fileName}`);
          }
        });
      });
    }

    updateBatchBar();
    updateTrackerSummaryUI();
  }

  function initDownloadDialog() {
    const dlg = $("#download-dialog");
    const status = $("#dl-status");
    const btn = $("#dl-unlock-btn");

    $$("[data-open-downloads]").forEach((b) =>
      b.addEventListener("click", async () => {
        if (!downloadsManifest) {
          try {
            const dRes = await fetch("downloads-manifest.json", { cache: "no-store" });
            if (dRes.ok) downloadsManifest = await dRes.json();
          } catch {}
        }
        await tryAutoUnlockFromState();
        renderDownloadsList();
        dlg.showModal();
        if (downloadAesKey) warmDeliveryDownloads();
      })
    );
    $("#close-downloads").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });

    $("#dl-select-all").addEventListener("change", (e) => {
      const items = filteredDlEntries();
      if (e.target.checked) items.forEach((item) => selectedDlIds.add(item.id));
      else items.forEach((item) => selectedDlIds.delete(item.id));
      renderDownloadsList();
    });

    $("#dl-select-missing-btn").addEventListener("click", () => {
      const tracker = loadTracker();
      selectedDlIds.clear();
      (downloadsManifest?.entries || []).forEach((e) => {
        const st = getTrackerStatus(e, tracker);
        if (st === "new" || st === "updated") selectedDlIds.add(e.id);
      });
      activeDlTab = "all";
      renderDownloadsList();
    });

    const activeTabTargets = () => filteredDlEntries().filter((e) => selectedDlIds.has(e.id));

    const clearTabSelections = () => {
      filteredDlEntries().forEach((item) => selectedDlIds.delete(item.id));
      $$("[data-dl-check]").forEach((cb) => { cb.checked = false; });
      updateBatchBar();
    };

    // Primary batch action: Download Selected as individual files (strictly scoped to active tab!)
    $("#dl-batch-btn").addEventListener("click", async () => {
      const batchBtn = $("#dl-batch-btn");
      const zipBtn = $("#dl-batch-zip-btn");
      const targets = activeTabTargets();
      if (!targets.length || !downloadAesKey) return;

      batchBtn.disabled = true;
      if (zipBtn) zipBtn.disabled = true;
      status.classList.remove("is-error");
      status.textContent = "";

      // Native CDN mode (R2 / Backblaze B2): 0ms direct browser downloads
      if (directVault) {
        let started = 0;
        for (const item of targets) {
          const url = directVault.entries?.[item.id];
          if (!url) continue;
          triggerDirectDownload(url, item.fileName);
          recordDownloadInTracker(item);
          updateRowBadgeInPlace(item);
          started++;
          if (targets.length > 1) await new Promise((r) => setTimeout(r, 180));
        }
        updateTrackerSummaryUI();
        batchBtn.textContent = started === 1 ? "Started" : `Started (${started})`;
        if (!dlg?.open) showToast(`Started ${started} download${started === 1 ? "" : "s"}`);
        setTimeout(() => clearTabSelections(), 1000);
        return;
      }

      // Single selected file in .enc fallback mode
      if (targets.length === 1) {
        const item = targets[0];
        batchBtn.textContent = decryptedFileCache.has(item.id) ? "Saving..." : "Starting...";
        try {
          await saveEncryptedEntry(item, (loaded, total) => {
            if (total > 0) {
              const pct = Math.min(99, Math.max(1, Math.round((loaded / total) * 100)));
              batchBtn.textContent = `Downloading ${pct}%`;
            }
          });
          updateRowBadgeInPlace(item);
          updateTrackerSummaryUI();
          if (!dlg?.open) showToast(`Saved ${item.fileName}`);
          batchBtn.textContent = "Saved";
          setTimeout(() => clearTabSelections(), 1000);
        } catch (err) {
          console.error("Single batch download error:", err);
          batchBtn.disabled = false;
          batchBtn.textContent = "Retry Download";
          status.classList.add("is-error");
          status.textContent = "Could not download file. Please try again.";
        }
        return;
      }

      // Multi-file individual downloads (.enc mode, concurrency 3)
      let done = 0;
      let failedCount = 0;
      batchBtn.textContent = `Saving 0 of ${targets.length}...`;
      let cursor = 0;
      const workers = Array.from({ length: Math.min(3, targets.length) }, async () => {
        while (cursor < targets.length) {
          const item = targets[cursor++];
          try {
            await saveEncryptedEntry(item);
            done++;
            updateRowBadgeInPlace(item);
            batchBtn.textContent = `Saving ${done} of ${targets.length}...`;
          } catch (err) {
            failedCount++;
            console.error("Batch individual download error:", item.fileName, err);
          }
        }
      });
      await Promise.all(workers);
      updateTrackerSummaryUI();
      if (!dlg?.open) showToast(`Saved ${done} file${done === 1 ? "" : "s"}`);
      if (failedCount > 0) {
        status.classList.add("is-error");
        status.textContent = `${done} saved; ${failedCount} failed.`;
      }
      batchBtn.textContent = done > 0 ? "All Saved" : "Retry Download";
      setTimeout(() => clearTabSelections(), 1100);
    });

    // Optional ZIP action: Download Selected as ONE ZIP (strictly scoped to active tab!)
    $("#dl-batch-zip-btn")?.addEventListener("click", async () => {
      const batchBtn = $("#dl-batch-btn");
      const zipBtn = $("#dl-batch-zip-btn");
      const targets = activeTabTargets();
      if (!targets.length || !downloadAesKey) return;

      batchBtn.disabled = true;
      zipBtn.disabled = true;
      status.classList.remove("is-error");
      status.textContent = "";

      const allEntriesCount = (downloadsManifest?.entries || []).length;
      const zipSuffix = activeDlTab === "all" ? "Delivery" : (DL_CAT_LABELS[activeDlTab] || "Files").replace(/\s+/g, "-");
      const zipName = targets.length === allEntriesCount ? (directVault?.allZipName || safeZipName("Delivery")) : safeZipName(zipSuffix);

      // Fast path in R2/B2 mode when all files are selected: 0ms pre-built ZIP download!
      if (directVault?.allZipUrl && targets.length === allEntriesCount) {
        triggerDirectDownload(directVault.allZipUrl, zipName);
        targets.forEach((item) => {
          recordDownloadInTracker(item);
          updateRowBadgeInPlace(item);
        });
        updateTrackerSummaryUI();
        if (!dlg?.open) showToast(`Started ${zipName}`);
        zipBtn.textContent = "ZIP Started";
        setTimeout(() => clearTabSelections(), 1000);
        return;
      }

      const totalExpected = targets.reduce((sum, item) => sum + (Number(item.bytes) || 0), 0);
      const loadedById = new Map();
      const zipEntries = [];
      const usedPaths = new Set();
      let failedCount = 0;

      const refreshZipProgress = () => {
        let loadedSum = 0;
        loadedById.forEach((v) => { loadedSum += v; });
        if (totalExpected > 0) {
          const pct = Math.min(99, Math.max(1, Math.round((loadedSum / totalExpected) * 100)));
          zipBtn.textContent = `Zipping ${pct}% (${formatMbShort(loadedSum)} / ${formatMbShort(totalExpected)})`;
        } else {
          zipBtn.textContent = `Zipping ${zipEntries.length} / ${targets.length}...`;
        }
      };
      refreshZipProgress();

      let cursor = 0;
      const concurrency = Math.min(4, targets.length);
      const workers = Array.from({ length: concurrency }, async () => {
        while (cursor < targets.length) {
          const item = targets[cursor++];
          try {
            let bytes;
            if (directVault?.entries?.[item.id]) {
              const res = await fetch(directVault.entries[item.id]);
              if (!res.ok) throw new Error(`HTTP ${res.status}`);
              bytes = new Uint8Array(await res.arrayBuffer());
            } else {
              bytes = await fetchAndDecryptEntry(item, (loaded, total) => {
                loadedById.set(item.id, Math.min(loaded, total || Number(item.bytes) || loaded));
                refreshZipProgress();
              });
            }
            loadedById.set(item.id, Number(item.bytes) || bytes.length);
            const folder = DL_ZIP_FOLDERS[item.category || "delivery"] || "Delivery-Files";
            let entryPath = `${folder}/${item.fileName}`;
            let dup = 2;
            while (usedPaths.has(entryPath)) {
              const dot = item.fileName.lastIndexOf(".");
              const stem = dot > 0 ? item.fileName.slice(0, dot) : item.fileName;
              const ext = dot > 0 ? item.fileName.slice(dot) : "";
              entryPath = `${folder}/${stem}-${dup++}${ext}`;
            }
            usedPaths.add(entryPath);
            zipEntries.push({ path: entryPath, bytes, item });
            refreshZipProgress();
          } catch (err) {
            failedCount++;
            console.error("ZIP download error:", item.fileName, err);
          }
        }
      });

      await Promise.all(workers);

      if (!zipEntries.length) {
        batchBtn.disabled = false;
        zipBtn.disabled = false;
        zipBtn.textContent = "Retry ZIP";
        status.classList.add("is-error");
        status.textContent = "Could not build ZIP. Please try again.";
        return;
      }

      zipBtn.textContent = "Packing ZIP...";
      await new Promise((r) => setTimeout(r, 16));
      const zipBlob = buildStoreZipBlob(zipEntries);
      triggerBlobDownload(zipBlob, zipName);
      zipEntries.forEach(({ item }) => {
        recordDownloadInTracker(item);
        updateRowBadgeInPlace(item);
      });
      updateTrackerSummaryUI();
      if (!dlg?.open) showToast(`Saved ${zipName}`);
      if (failedCount > 0) {
        status.classList.add("is-error");
        status.textContent = `${zipEntries.length} files saved in ZIP; ${failedCount} failed.`;
      }
      zipBtn.textContent = "ZIP Saved";
      setTimeout(() => clearTabSelections(), 1100);
    });

    $("#download-unlock-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!downloadsManifest) {
        status.classList.remove("is-error");
        status.textContent = "No encrypted download manifest in local mode.";
        return;
      }
      const keyStr = $("#dl-key-input").value.trim();
      status.classList.remove("is-error");
      status.textContent = "";
      btn.disabled = true;
      btn.textContent = "Verifying...";
      const ok = await verifyAndStoreDownloadKey(keyStr, false);
      if (ok) {
        repaintCleanCanvases();
        renderDownloadsList();
        warmDeliveryDownloads();
      } else {
        btn.disabled = false;
        btn.textContent = "Unlock Downloads";
        status.classList.add("is-error");
        status.textContent = "Invalid download key. Please check your key and try again.";
        $("#dl-key-input").focus();
      }
    });
  }

  /* ---------------- Populate Content ---------------- */
  function populateContent(cfg) {
    config = cfg;
    currentPages = cfg.book.pageCount || 546;
    applyTheme(cfg.theme);

    const clientLabel = cfg.clientHandle || cfg.clientName || cfg.clientSlug;
    document.title = `${cfg.book.title} - Cover Presentation | ${cfg.studioName}`;
    $("#header-studio").textContent = cfg.studioName;
    $("#header-client").textContent = clientLabel;
    $("#loader-studio").textContent = cfg.studioName;
    $("#loader-client").textContent = clientLabel;
    $("#hero-client").textContent = clientLabel;
    $("#footer-studio").textContent = cfg.studioName;
    $("#footer-client").textContent = clientLabel;
    $("#footer-title").textContent = `${cfg.book.title} - ${cfg.book.author}`;
    $("#hero-sr-title").textContent = `${cfg.book.title} - ${cfg.book.author}`;

    configureApprovalMode(cfg.approvalMode || "fiverr");

    if (cfg.expiresAt) {
      const daysLeft = Math.ceil((new Date(cfg.expiresAt).getTime() - Date.now()) / 86400000);
      const badgePrefix = isAcceptedShowcase ? "Approved Showcase" : "Private Preview";
      $("#window-badge").textContent =
        daysLeft >= 0 ? `${badgePrefix} · Active through ${formatDateShort(cfg.expiresAt)}` : `Preview Window Ended · ${formatDateShort(cfg.expiresAt)}`;
    }

    $("#spine-title").textContent = cfg.book.title;
    $("#spine-author").textContent = cfg.book.author;
    $("#wrap-spine-title").textContent = cfg.book.title;
    $("#wrap-spine-author").textContent = cfg.book.author;
    $("#specimen-title").textContent = cfg.book.title;
    $("#specimen-sub").textContent = cfg.book.subtitle || "";
    $("#specimen-author").textContent = cfg.book.author;

    if (cfg.intent) {
      $("#fidelity-heading").textContent = cfg.intent.headline;
      $("#intent-lead").textContent = cfg.intent.lead;
      $("#pillar-list").innerHTML = cfg.intent.pillars
        .map((p) => `<div class="pillar-item"><h3>${escapeHtml(p.title)}</h3><p>${escapeHtml(p.body)}</p></div>`)
        .join("");
    }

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
    $("#callout-prev").addEventListener("click", () => {
      const len = cfg.frontCallouts?.length || 1;
      selectCallout((activeCalloutIdx - 1 + len) % len);
    });
    $("#callout-next").addEventListener("click", () => {
      const len = cfg.frontCallouts?.length || 1;
      selectCallout((activeCalloutIdx + 1) % len);
    });

    $("#swatch-grid").innerHTML = (cfg.palette || [])
      .map(
        (sw) => `
      <button type="button" class="swatch-card" data-hex="${escapeHtml(sw.hex)}" aria-label="Copy ${escapeHtml(sw.name)} ${escapeHtml(sw.hex)}">
        <div class="swatch-chip" style="background:${escapeHtml(sw.hex)}"></div>
        <div class="swatch-name">${escapeHtml(sw.name)}</div>
        <div class="swatch-hex">${escapeHtml(sw.hex)}</div>
        <div class="swatch-role">${escapeHtml(sw.role)}</div>
      </button>`
      )
      .join("");
    $$(".swatch-card").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const hex = btn.dataset.hex;
        const label = btn.querySelector(".swatch-hex");
        try { await navigator.clipboard.writeText(hex); label.textContent = "COPIED"; setTimeout(() => (label.textContent = hex), 1100); }
        catch { label.textContent = hex; }
      });
    });

    if (cfg.backCopy) {
      $("#back-hook").textContent = cfg.backCopy.hook || "";
      $("#back-copy-body").innerHTML = (cfg.backCopy.paragraphs || []).map((p) => `<p>${p}</p>`).join("");
      $("#back-scripture-text").textContent = cfg.backCopy.scripture || "";
      $("#back-scripture-ref").textContent = cfg.backCopy.reference || "";
      $("#portrait-note").textContent = cfg.backCopy.portraitNote || "";
    }

    $("#spec-ledger").innerHTML = (cfg.specs || [])
      .map((s) => `<div class="ledger-row"><dt>${escapeHtml(s.label)}</dt><dd${/page count/i.test(s.label) ? ' id="ledger-page-count"' : ""}>${escapeHtml(s.value)}</dd></div>`)
      .join("");
    $("#deliverables-list").innerHTML = (cfg.deliverables || []).map((d) => `<li>${escapeHtml(d)}</li>`).join("");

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
    $("#page-count-input").value = String(currentPages);
    $("#page-count-range").value = String(currentPages);

    if (cfg.editions?.length) setEdition(cfg.editions[0].id);

    buildMockupsGallery(cfg.mockups || []);
    return buildLayerDom(cfg.layers || []);
  }

  function selectCallout(idx) {
    const pin = config?.frontCallouts?.[idx];
    if (!pin) return;
    activeCalloutIdx = idx;
    $$(".callout-pin").forEach((el, i) => el.classList.toggle("is-active", i === idx));
    $("#callout-title").textContent = `${idx + 1}. ${pin.label}`;
    $("#callout-detail").textContent = pin.detail;
  }

  /* ---------------- 3D Book Studio (Continuous Auto-Spin + 4.5s Pause on Interact) ---------------- */
  function isActivelySpinning(now = performance.now()) {
    return autoSpinEnabled && !isDraggingBook && activePreset !== "flat" && !reducedMotion && now >= spinPausedUntil;
  }

  function updateSpinHint(now = performance.now()) {
    const hint = $("#viewport-hint");
    if (!hint || activePreset === "flat") return;
    if (!autoSpinEnabled) hint.textContent = "Drag to orbit";
    else if (now < spinPausedUntil || isDraggingBook) hint.textContent = "Paused · resuming shortly";
    else hint.textContent = "Auto-spinning · Drag to orbit";
  }

  function pauseSpinTemporarily() {
    if (!autoSpinEnabled) return;
    spinPausedUntil = performance.now() + SPIN_RESUME_DELAY_MS;
    $("#book-3d")?.classList.remove("is-spinning");
    updateSpinHint();
  }

  function setAutoSpinPreference(enabled) {
    autoSpinEnabled = Boolean(enabled) && !reducedMotion;
    const toggle = $("#autospin-toggle");
    if (toggle) toggle.checked = Boolean(enabled);
    if (autoSpinEnabled) spinPausedUntil = 0;
    $("#book-3d")?.classList.toggle("is-spinning", isActivelySpinning());
    updateSpinHint();
  }

  function applyBookTransform() {
    const book = $("#book-3d");
    if (book) book.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`;
  }

  function setEdition(editionId) {
    const ed = (config?.editions || []).find((e) => e.id === editionId);
    if (!ed) return;
    activeEdition = ed;
    $$(".seg-btn[data-edition]").forEach((b) => b.classList.toggle("is-active", b.dataset.edition === ed.id));
    updateSpineMetrics();
  }

  const PRESETS = { front: { x: 0, y: 0 }, showcase: { x: -6, y: 28 }, spine: { x: -2, y: 88 }, back: { x: -4, y: 180 } };

  function setPreset(name) {
    activePreset = name;
    $$(".pill-btn[data-preset]").forEach((b) => b.classList.toggle("is-active", b.dataset.preset === name));
    const viewport = $("#book-viewport");
    if (name === "flat") {
      $("#book-stage").hidden = true;
      $("#wraparound-stage").hidden = false;
      viewport.classList.add("is-flat");
      $("#viewport-hint").textContent = "Full wraparound proof";
      return;
    }
    $("#book-stage").hidden = false;
    $("#wraparound-stage").hidden = true;
    viewport.classList.remove("is-flat");
    pauseSpinTemporarily();
    const p = PRESETS[name] || PRESETS.showcase;
    rotX = p.x;
    rotY = p.y;
    applyBookTransform();
  }

  function initBookInteraction() {
    const viewport = $("#book-viewport");
    const book = $("#book-3d");
    let startX = 0, startY = 0, startRotX = rotX, startRotY = rotY;

    viewport.addEventListener("pointerdown", (e) => {
      if (activePreset === "flat") return;
      isDraggingBook = true;
      pauseSpinTemporarily();
      startX = e.clientX; startY = e.clientY; startRotX = rotX; startRotY = rotY;
      viewport.classList.add("is-dragging");
      book.classList.add("is-dragging");
      viewport.setPointerCapture(e.pointerId);
    });

    viewport.addEventListener("pointermove", (e) => {
      if (!isDraggingBook) return;
      rotY = startRotY + (e.clientX - startX) * 0.45;
      rotX = Math.max(-42, Math.min(42, startRotX - (e.clientY - startY) * 0.35));
      applyBookTransform();
    });

    const endDrag = () => {
      if (!isDraggingBook) return;
      isDraggingBook = false;
      pauseSpinTemporarily();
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
      pauseSpinTemporarily();
      e.preventDefault();
      applyBookTransform();
    });

    $$(".seg-btn[data-edition]").forEach((btn) => btn.addEventListener("click", () => setEdition(btn.dataset.edition)));
    $$(".pill-btn[data-preset]").forEach((btn) => btn.addEventListener("click", () => setPreset(btn.dataset.preset)));
    $("#guides-toggle").addEventListener("change", (e) => viewport.classList.toggle("guides-on", e.target.checked));
    $("#autospin-toggle").addEventListener("change", (e) => setAutoSpinPreference(e.target.checked));

    const numInput = $("#page-count-input"), rangeInput = $("#page-count-range");
    const applyPages = (val) => {
      const clamped = Math.max(80, Math.min(900, Number(val) || 546));
      currentPages = clamped;
      numInput.value = String(clamped);
      rangeInput.value = String(clamped);
      updateSpineMetrics();
    };
    numInput.addEventListener("input", () => applyPages(numInput.value));
    rangeInput.addEventListener("input", () => applyPages(rangeInput.value));
    $("#page-count-reset").addEventListener("click", () => applyPages(config?.book?.pageCount || 546));

    setAutoSpinPreference(!reducedMotion);
  }

  /* ---------------- Animation Loop (Hero Parallax + Gentle 3D Auto-Spin) ---------------- */
  function tick(now) {
    const dt = Math.min(0.1, (now - lastFrameTime) / 1000);
    lastFrameTime = now;

    const scrollY = window.scrollY;
    const vh = window.innerHeight || 900;

    const header = $("#corner-header");
    const fab = $("#floating-dl-fab");
    const showHeader = scrollY > vh * 0.52;
    header.classList.toggle("is-visible", showHeader);
    if (fab) fab.classList.toggle("is-hidden", showHeader);
    if (showHeader) header.removeAttribute("inert");
    else header.setAttribute("inert", "");

    if (!reducedMotion) {
      pointerX += (targetPointerX - pointerX) * 0.08;
      pointerY += (targetPointerY - pointerY) * 0.08;

      const hero = $("#hero");
      if (hero) {
        const p = Math.max(0, Math.min(1, scrollY / Math.max(1, hero.offsetHeight - vh)));
        const amb = $("#hero-ambient");
        if (amb) amb.style.transform = `translate3d(${pointerX * -12}px, ${p * -30 + pointerY * -8}px, 0) scale(${1.02 + p * 0.1})`;
        const sideFade = String(Math.max(0, 1 - p * 2.2));
        $("#hero-side-left").style.opacity = sideFade;
        $("#hero-side-right").style.opacity = sideFade;
        (config?.layers || []).forEach((l) => {
          if (l.isMaster) return;
          const el = $(`.lc-layer[data-layer-id="${l.id}"]`);
          if (!el) return;
          el.style.transform = `translate3d(${(pointerX * l.px).toFixed(1)}px, ${(pointerY * l.py + (l.id === "type" ? -p * 48 : 0)).toFixed(1)}px, 0) scale(${(1 + (l.scaleEnd - 1) * p).toFixed(4)})`;
          if (l.id === "type") el.style.opacity = String(Math.max(0, 1 - p * 1.65));
        });
      }

      const spinningNow = isActivelySpinning(now);
      $("#book-3d")?.classList.toggle("is-spinning", spinningNow);
      if (spinningNow) {
        rotY = (rotY + dt * 11) % 360;
        applyBookTransform();
      }
      updateSpinHint(now);
      requestAnimationFrame(tick);
    }
  }

  /* ---------------- Approval / Feedback Dialog ---------------- */
  function buildApprovalSummary() {
    const isFiverr = (config?.approvalMode || "fiverr") !== "direct";
    const checked = $$("#approval-checklist input:checked").map((el) => `✓ ${el.value}`);
    const unchecked = $$("#approval-checklist input:not(:checked)").map((el) => `○ ${el.value}`);
    const isbnHc = $("#input-isbn-hc").value.trim() || "Pending";
    const isbnPb = $("#input-isbn-pb").value.trim() || "Pending";
    const pages = $("#input-pages").value.trim() || `${currentPages}`;
    const reviewer = $("#input-reviewer").value.trim() || config.book.author;
    const notes = $("#input-notes").value.trim() || "None";
    const hcSpine = calcSpineInches(config.editions.find((e) => e.overhang), Number(pages));
    const pbSpine = calcSpineInches(config.editions.find((e) => !e.overhang), Number(pages));

    return [
      isFiverr ? `PROOF FEEDBACK - ${config.book.title}` : `COVER PROOF APPROVAL - ${config.book.title}`,
      `Author: ${config.book.author}`,
      `Reviewer: ${reviewer}`,
      `Date: ${new Date().toLocaleDateString("en-US")}`,
      "",
      "Reviewed:",
      ...checked,
      ...unchecked,
      "",
      `Hardcover ISBN: ${isbnHc} (est. spine ${hcSpine} in)`,
      `Paperback ISBN: ${isbnPb} (est. spine ${pbSpine} in)`,
      `Final Page Count: ${pages}`,
      "",
      `Notes: ${notes}`,
    ].join("\n");
  }

  function initApprovalDialog() {
    const dlg = $("#approval-dialog");
    const approvalPages = $("#input-pages");
    approvalPages.addEventListener("input", () => (approvalPages.dataset.userEdited = "1"));
    $$("[data-open-approval]").forEach((btn) =>
      btn.addEventListener("click", () => {
        $("#copy-status").textContent = "";
        if (!approvalPages.dataset.userEdited) approvalPages.value = String(currentPages);
        dlg.showModal();
      })
    );
    $("#close-approval").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });

    const updateMailto = () => {
      if ((config?.approvalMode || "fiverr") !== "direct") return;
      const subject = encodeURIComponent(`Cover Approval: ${config.book.title}`);
      $("#email-approval-btn").href = `mailto:${config.studioEmail || "hello@studioeazy.com"}?subject=${subject}&body=${encodeURIComponent(buildApprovalSummary())}`;
    };
    dlg.addEventListener("input", updateMailto);
    dlg.addEventListener("change", updateMailto);
    $("#copy-approval-btn").addEventListener("click", async () => {
      updateMailto();
      try {
        await navigator.clipboard.writeText(buildApprovalSummary());
        $("#copy-status").textContent =
          (config?.approvalMode || "fiverr") !== "direct"
            ? "Feedback copied - paste straight into our Fiverr chat."
            : "Approval summary copied to clipboard.";
      } catch {
        $("#copy-status").textContent = "Copy unavailable - please select text manually.";
      }
    });
  }

  /* ---------------- Boot (Instant 400ms First Paint + Non-Blocking Hydration) ---------------- */
  async function boot() {
    installProtectionLayer();

    // 1. Mount instant inline LQIP if injected by ongoingwork.mjs (0ms, zero <img> tags)
    const lqipEl = $("#hero-lqip");
    if (lqipEl && window.__INLINE_HERO_LQIP__) {
      lqipEl.style.backgroundImage = `url("${window.__INLINE_HERO_LQIP__}")`;
    }

    // 2. Read inlined manifests synchronously (saves 2 full round-trips!)
    let cfg = window.__INLINE_CONFIG__ || null;
    if (window.__INLINE_PREVIEW_MANIFEST__) {
      previewManifest = window.__INLINE_PREVIEW_MANIFEST__;
      previewSeedBytes = b64ToBytes(previewManifest.seed);
    }

    if (!previewManifest || !cfg) {
      const [pRes, cfgRes] = await Promise.all([
        !previewManifest ? fetch("preview-manifest.json", { cache: "no-store" }).catch(() => null) : Promise.resolve(null),
        !cfg ? fetch("project.config.json", { cache: "no-store" }) : Promise.resolve(null),
      ]);
      if (pRes && pRes.ok) {
        previewManifest = await pRes.json();
        previewSeedBytes = b64ToBytes(previewManifest.seed);
      }
      if (cfgRes && cfgRes.ok) cfg = await cfgRes.json();
    }

    const { heroLayers } = populateContent(cfg);
    initBookInteraction();
    initApprovalDialog();
    initDownloadDialog();
    applyBookTransform();

    // 3. Reveal Hero after max 400ms splash so visitors never wait >10s
    const loader = $("#stage-loader");
    const heroPromise = paintHeroLayers(heroLayers);

    if (isScreenshot) {
      await fetch("downloads-manifest.json", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) downloadsManifest = d; })
        .catch(() => null);
      await tryAutoUnlockFromState();
      await heroPromise;
      await paintBelowFoldLayers(cfg.layers || []);
      await Promise.all($$("[data-lazy-src]").map((c) => paintCanvas(c, c.dataset.lazySrc, true)));
      loader.style.display = "none";
      document.body.id = "screenshot-ready";
    } else {
      const splashTimer = setTimeout(() => loader.classList.add("is-done"), 400);
      heroPromise.then(() => {
        clearTimeout(splashTimer);
        loader.classList.add("is-done");
      });

      // 4. Non-blocking background unlock-state & downloads-manifest sync
      fetch("downloads-manifest.json", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) downloadsManifest = d; })
        .catch(() => null)
        .then(() => tryAutoUnlockFromState())
        .then(() => {
          updateTrackerSummaryUI();
          if (cfg.expiresAt) {
            const daysLeft = Math.ceil((new Date(cfg.expiresAt).getTime() - Date.now()) / 86400000);
            const badgePrefix = isAcceptedShowcase ? "Approved Showcase" : "Private Preview";
            $("#window-badge").textContent =
              daysLeft >= 0 ? `${badgePrefix} · Active through ${formatDateShort(cfg.expiresAt)}` : `Preview Window Ended · ${formatDateShort(cfg.expiresAt)}`;
          }
          if (isAcceptedShowcase || downloadAesKey) repaintCleanCanvases();
        })
        .catch(() => {});

      // 5. Lazy-hydrate below-the-fold sections so Hero gets 100% of initial bandwidth
      scheduleBelowFoldHydration(cfg.layers || []);
    }

    if (!reducedMotion && !isCoarsePointer) {
      window.addEventListener("pointermove", (e) => {
        targetPointerX = e.clientX / (window.innerWidth || 1) - 0.5;
        targetPointerY = e.clientY / (window.innerHeight || 1) - 0.5;
      });
    }
    if (reducedMotion) {
      window.addEventListener("scroll", () => tick(performance.now()), { passive: true });
      tick(performance.now());
    } else {
      requestAnimationFrame(tick);
    }
  }

  boot();
})();
