/* ============================================================================
   StudioEaZY Ongoing Work — Interactive Presentation & Encrypted Download Vault
   - Direct entry into the Living Archway Hero (no annoying entry password wall)
   - Zero <img> tags / raw URLs in repo or Network tab (obfuscated preview-vault/*.bin)
   - Protected <canvas> rendering + diagonal proof watermark + right-click/save block
   - Per-delivery AES-256-GCM key exclusively protects clean unwatermarked Download Files
   - Final Affinity Master JPG always on top at rest, fading into 6 PSD planes
   - Live Amazon KDP page-count spine math + 7-plane exploded layer showcase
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
  const rawBufferCache = new Map();
  const pendingFetchCache = new Map();

  let activeEdition = null;
  let activePreset = "showcase";
  let currentPages = 546;
  let rotX = -6;
  let rotY = 28;
  let explodePct = 75;
  let layerPreset = "exploded";
  let pointerX = 0;
  let pointerY = 0;
  let targetPointerX = 0;
  let targetPointerY = 0;
  let toastTimer = null;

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
        showToast("Protected preview — use Download Files with your key.");
        throw new Error("Export disabled on protected preview canvas.");
      }
      return origToDataURL.apply(this, args);
    };

    const origToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (cb, ...args) {
      if (this.dataset?.protected === "1") {
        showToast("Protected preview — use Download Files with your key.");
        if (typeof cb === "function") cb(null);
        return;
      }
      return origToBlob.call(this, cb, ...args);
    };

    document.addEventListener("contextmenu", (e) => {
      if (!e.target.closest("input, textarea")) {
        e.preventDefault();
        showToast("Protected preview — use Download Files with your key.");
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
        showToast("Protected preview — use Download Files with your key.");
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
    for (let i = 0; i < src.length; i++) {
      out[i] = src[i] ^ seedBytes[i % slen] ^ ((i * 31) & 0xff);
    }
    return out.buffer;
  }

  async function deriveAesKey(passphrase, saltB64, iterations) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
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
    const iv = raw.slice(0, 12);
    const payload = raw.slice(12);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, payload);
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
        const obf = await res.arrayBuffer();
        const plain = unxorStream(obf, previewSeedBytes);
        const item = { bytes: plain, mime: meta.mime || "image/webp" };
        rawBufferCache.set(logicalPath, item);
        return item;
      }
      const res = await fetch(logicalPath);
      if (!res.ok) throw new Error(`Failed asset fetch: ${logicalPath}`);
      const bytes = await res.arrayBuffer();
      const item = { bytes, mime: res.headers.get("content-type") || "image/webp" };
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
    const label = "STUDIOEAZY · PREVIEW";
    const stepX = fontSize * 14;
    const stepY = fontSize * 5.2;
    const span = Math.max(w, h) * 1.4;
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
      if (watermark) stampWatermark(ctx, canvas.width, canvas.height);
    } catch (err) {
      console.error("Canvas render error:", logicalPath, err);
    }
  }

  async function paintAllStaticCanvases(excludeSelector = null) {
    const a = config?.assets || {};
    const list = $$("canvas[data-asset-key]").filter((c) => !excludeSelector || !c.matches(excludeSelector));
    await Promise.all(
      list.map((c) => paintCanvas(c, a[c.dataset.assetKey], c.dataset.watermark === "1"))
    );
  }

  /* ---------------- Utilities & Theme ---------------- */
  function formatDateShort(iso) {
    try {
      return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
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

  /* ---------------- Living Hero (6 PSD Planes) & 7-Plane Exploded Stack ---------------- */
  function buildLayerDom(layers) {
    const heroContainer = $("#living-cover");
    const stack = $("#layer-stack-3d");
    const toggles = $("#layer-toggles");
    if (!heroContainer || !stack || !toggles || !layers.length) return { heroLayers: [] };

    // Hero renders ONLY the real separated PSD planes (no Final Master overlay -> zero double text on hover!)
    const heroLayers = layers.filter((l) => !l.isMaster);
    heroContainer.innerHTML = heroLayers
      .map((l) => {
        const isTopText = l.id === "type";
        return `<canvas class="protected-canvas lc-layer" data-protected="1" ${isTopText ? 'data-watermark="1"' : ""} data-layer-id="${escapeHtml(l.id)}" aria-hidden="true"></canvas>`;
      })
      .join("");

    // Exploded Layer Showcase keeps ALL layers including Final Master Export (Layer 07)
    stack.innerHTML = layers
      .map(
        (l) =>
          `<div class="exploded-plane" data-plane-id="${escapeHtml(l.id)}"><canvas class="protected-canvas" data-protected="1" ${l.isMaster ? 'data-watermark="1"' : ""} data-plane-canvas="${escapeHtml(l.id)}" aria-hidden="true"></canvas></div>`
      )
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

    $$("[data-toggle-layer]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const plane = $(`.exploded-plane[data-plane-id="${cb.dataset.toggleLayer}"]`);
        if (plane) plane.classList.toggle("is-hidden", !cb.checked);
      });
    });

    $$(".layer-row").forEach((row) => {
      row.addEventListener("pointerenter", () => {
        const plane = $(`.exploded-plane[data-plane-id="${row.dataset.rowId}"]`);
        if (plane) plane.classList.add("is-highlighted");
      });
      row.addEventListener("pointerleave", () => {
        const plane = $(`.exploded-plane[data-plane-id="${row.dataset.rowId}"]`);
        if (plane) plane.classList.remove("is-highlighted");
      });
    });

    $("#explode-slider").addEventListener("input", (e) => {
      explodePct = Number(e.target.value);
      updateExplodedStack();
    });
    $$("[data-layer-preset]").forEach((btn) =>
      btn.addEventListener("click", () => setLayerPreset(btn.dataset.layerPreset))
    );

    updateExplodedStack();
    return { heroLayers };
  }

  async function paintHeroLayers(heroLayers) {
    const heroContainer = $("#living-cover");
    const a = config?.assets || {};
    await Promise.all([
      paintCanvas($("#hero-bg-canvas"), a.heroBackdrop, false),
      ...heroLayers.map((l) =>
        paintCanvas(heroContainer.querySelector(`[data-layer-id="${l.id}"]`), l.src, l.id === "type")
      ),
    ]);
  }

  async function paintBelowFoldLayers(layers) {
    const stack = $("#layer-stack-3d");
    await Promise.all([
      paintAllStaticCanvases("#hero-bg-canvas"),
      ...layers.map((l) =>
        paintCanvas(stack.querySelector(`[data-plane-canvas="${l.id}"]`), l.src, Boolean(l.isMaster))
      ),
    ]);
  }

  function setLayerPreset(name) {
    layerPreset = name;
    $$("[data-layer-preset]").forEach((b) =>
      b.classList.toggle("is-active", b.dataset.layerPreset === name)
    );
    const slider = $("#explode-slider");
    if (name === "composite") explodePct = 0;
    else if (name === "exploded") explodePct = 75;
    else if (name === "archway") explodePct = 92;
    slider.value = String(explodePct);
    updateExplodedStack();
  }

  function updateExplodedStack() {
    const stack = $("#layer-stack-3d");
    const layers = config?.layers || [];
    if (!stack || !layers.length) return;

    $("#explode-readout").textContent = `${explodePct}%`;
    const factor = explodePct / 100;

    if (layerPreset === "composite" && explodePct === 0) {
      stack.style.transform = "rotateX(0deg) rotateY(0deg) scale(1.12)";
    } else if (layerPreset === "archway") {
      stack.style.transform = `rotateX(10deg) rotateY(${(-22 * factor).toFixed(1)}deg) scale(0.96)`;
    } else {
      stack.style.transform = `rotateX(${(16 * factor).toFixed(1)}deg) rotateY(${(-42 * factor).toFixed(1)}deg) scale(${(1.06 - 0.16 * factor).toFixed(3)})`;
    }

    const gap = layerPreset === "archway" ? 96 : 82;
    const center = (layers.length - 1) / 2;
    layers.forEach((l, i) => {
      const plane = $(`.exploded-plane[data-plane-id="${l.id}"]`);
      if (plane) plane.style.transform = `translateZ(${((i - center) * gap * factor).toFixed(1)}px)`;
    });
  }

  /* ---------------- Download Files Encrypted Vault Dialog ---------------- */
  function renderDownloadsList() {
    const container = $("#dl-list");
    if (!container) return;
    const entries = downloadsManifest?.entries || [];
    if (!entries.length) {
      container.innerHTML = `<div class="dl-row"><div class="dl-row-meta"><div class="dl-row-name">Clean deliverables available after deployment</div><div class="dl-row-sub">Local preview mode detected.</div></div></div>`;
      return;
    }

    const unlocked = Boolean(downloadAesKey);
    container.innerHTML = entries
      .map(
        (item) => `
      <div class="dl-row">
        <div class="dl-row-meta">
          <div class="dl-row-name">${escapeHtml(item.label)}</div>
          <div class="dl-row-sub">${escapeHtml(item.fileName)} · ${escapeHtml(item.sizeLabel)}</div>
        </div>
        ${
          unlocked
            ? `<button type="button" class="btn btn-accent" data-dl-id="${escapeHtml(item.id)}">Download</button>`
            : `<span class="dl-locked-pill">Locked</span>`
        }
      </div>`
      )
      .join("");

    if (unlocked) {
      $$("[data-dl-id]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const item = entries.find((e) => e.id === btn.dataset.dlId);
          if (!item) return;
          const origLabel = btn.textContent;
          btn.disabled = true;
          btn.textContent = "Decrypting…";
          try {
            const res = await fetch(item.file, { cache: "no-store" });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const encBuf = await res.arrayBuffer();
            const plain = await decryptAesGcm(downloadAesKey, encBuf);
            const url = URL.createObjectURL(new Blob([plain], { type: item.mime }));
            const a = document.createElement("a");
            a.href = url;
            a.download = item.fileName;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 4000);
            btn.textContent = "Saved";
            setTimeout(() => {
              btn.disabled = false;
              btn.textContent = origLabel;
            }, 1400);
          } catch (err) {
            console.error("Download decrypt error:", err);
            btn.disabled = false;
            btn.textContent = "Retry";
            const status = $("#dl-status");
            status.classList.add("is-error");
            status.textContent = "Could not decrypt file. Please re-enter your key.";
          }
        });
      });
    }
  }

  function initDownloadDialog() {
    const dlg = $("#download-dialog");
    const form = $("#download-unlock-form");
    const input = $("#dl-key-input");
    const btn = $("#dl-unlock-btn");
    const status = $("#dl-status");

    $$("[data-open-downloads]").forEach((b) =>
      b.addEventListener("click", () => {
        renderDownloadsList();
        dlg.showModal();
      })
    );
    $("#close-downloads").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close();
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!downloadsManifest) {
        status.classList.remove("is-error");
        status.textContent = "No encrypted download manifest in local mode.";
        return;
      }
      const keyStr = input.value.trim();
      status.classList.remove("is-error");
      status.textContent = "";
      btn.disabled = true;
      btn.textContent = "Verifying…";

      try {
        const key = await deriveAesKey(keyStr, downloadsManifest.salt, downloadsManifest.iterations);
        const plainBuf = await decryptAesGcm(key, b64ToBytes(downloadsManifest.check));
        const checkText = new TextDecoder().decode(plainBuf);
        if (checkText !== "STUDIOEAZY-DOWNLOADS-V2") throw new Error("Mismatch");
        downloadAesKey = key;
        status.textContent = "Unlocked — clean unwatermarked files ready to download.";
        btn.textContent = "Unlocked";
        renderDownloadsList();
      } catch {
        btn.disabled = false;
        btn.textContent = "Unlock Downloads";
        status.classList.add("is-error");
        status.textContent = "Invalid download key. Please check your key and try again.";
        input.focus();
      }
    });
  }

  /* ---------------- Populate Content ---------------- */
  async function populateContent(cfg) {
    config = cfg;
    currentPages = cfg.book.pageCount || 546;
    applyTheme(cfg.theme);

    document.title = `${cfg.book.title} — Cover Presentation | ${cfg.studioName}`;
    $("#header-studio").textContent = cfg.studioName;
    $("#header-project").textContent = cfg.book.title;
    $("#footer-studio").textContent = cfg.studioName;
    $("#footer-title").textContent = `${cfg.book.title} — ${cfg.book.author}`;
    $("#hero-sr-title").textContent = `${cfg.book.title} — ${cfg.book.author}`;

    if (cfg.expiresAt) {
      const daysLeft = Math.ceil((new Date(cfg.expiresAt).getTime() - Date.now()) / 86400000);
      $("#window-badge").textContent =
        daysLeft >= 0
          ? `Private Preview · Active through ${formatDateShort(cfg.expiresAt)}`
          : `Preview Window Ended · ${formatDateShort(cfg.expiresAt)}`;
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
        try {
          await navigator.clipboard.writeText(hex);
          label.textContent = "COPIED";
          setTimeout(() => (label.textContent = hex), 1100);
        } catch {
          label.textContent = hex;
        }
      });
    });

    if (cfg.backCopy) {
      $("#back-hook").textContent = cfg.backCopy.hook || "";
      $("#back-copy-body").innerHTML = (cfg.backCopy.paragraphs || []).map((p) => `<p>${p}</p>`).join("");
      $("#back-scripture-text").textContent = cfg.backCopy.scripture || "";
      $("#back-scripture-ref").textContent = cfg.backCopy.reference || "";
      $("#portrait-note").textContent = cfg.backCopy.portraitNote || "";
    }

    if (cfg.editorialSpreads?.[0]) {
      $("#spread-1-title").textContent = cfg.editorialSpreads[0].headline;
      $("#spread-1-body").textContent = cfg.editorialSpreads[0].body;
    }
    if (cfg.editorialSpreads?.[1]) {
      $("#spread-2-title").textContent = cfg.editorialSpreads[1].headline;
      $("#spread-2-body").textContent = cfg.editorialSpreads[1].body;
    }

    $("#spec-ledger").innerHTML = (cfg.specs || [])
      .map((s) => {
        const isPages = /page count/i.test(s.label);
        return `<div class="ledger-row"><dt>${escapeHtml(s.label)}</dt><dd${isPages ? ' id="ledger-page-count"' : ""}>${escapeHtml(s.value)}</dd></div>`;
      })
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

    return buildLayerDom(cfg.layers || []);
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
    if (book) book.style.transform = `rotateX(${rotX}deg) rotateY(${rotY}deg)`;
  }

  function setEdition(editionId) {
    const ed = (config?.editions || []).find((e) => e.id === editionId);
    if (!ed) return;
    activeEdition = ed;
    $$(".seg-btn[data-edition]").forEach((b) =>
      b.classList.toggle("is-active", b.dataset.edition === ed.id)
    );
    updateSpineMetrics();
  }

  const PRESETS = { front: { x: 0, y: 0 }, showcase: { x: -6, y: 28 }, spine: { x: -2, y: 88 }, back: { x: -4, y: 180 } };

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
    let startX = 0, startY = 0, startRotX = rotX, startRotY = rotY;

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
      rotY = startRotY + (e.clientX - startX) * 0.45;
      rotX = Math.max(-42, Math.min(42, startRotX - (e.clientY - startY) * 0.35));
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

    const numInput = $("#page-count-input");
    const rangeInput = $("#page-count-range");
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
  }

  /* ---------------- Parallax & Final-Master Crossfade ---------------- */
  function updateParallax() {
    const scrollY = window.scrollY;
    const vh = window.innerHeight || 900;

    const header = $("#corner-header");
    const showHeader = scrollY > vh * 0.55;
    header.classList.toggle("is-visible", showHeader);
    if (showHeader) header.removeAttribute("inert");
    else header.setAttribute("inert", "");

    if (reducedMotion) return;

    pointerX += (targetPointerX - pointerX) * 0.08;
    pointerY += (targetPointerY - pointerY) * 0.08;

    const hero = $("#hero");
    if (hero) {
      const heroTravel = Math.max(1, hero.offsetHeight - vh);
      const p = Math.max(0, Math.min(1, scrollY / heroTravel));

      const amb = $("#hero-ambient");
      if (amb) amb.style.transform = `translate3d(${pointerX * -12}px, ${p * -30 + pointerY * -8}px, 0) scale(${1.02 + p * 0.1})`;

      const sideFade = String(Math.max(0, 1 - p * 2.2));
      const sideL = $("#hero-side-left");
      const sideR = $("#hero-side-right");
      if (sideL) sideL.style.opacity = sideFade;
      if (sideR) sideR.style.opacity = sideFade;

      (config?.layers || []).forEach((l) => {
        if (l.isMaster) return;
        const el = $(`.lc-layer[data-layer-id="${l.id}"]`);
        if (!el) return;
        const scale = 1 + (l.scaleEnd - 1) * p;
        const tx = pointerX * l.px;
        const ty = pointerY * l.py + (l.id === "type" ? -p * 48 : 0);
        el.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
        if (l.id === "type") el.style.opacity = String(Math.max(0, 1 - p * 1.65));
      });
    }

    $$("[data-parallax-spread]").forEach((spread) => {
      const rect = spread.getBoundingClientRect();
      if (rect.bottom < -120 || rect.top > vh + 120) return;
      const progress = (rect.top + rect.height / 2 - vh / 2) / (vh + rect.height);
      const media = spread.querySelector("[data-parallax-img]");
      if (media) media.style.transform = `translate3d(0, ${(progress * 58).toFixed(1)}px, 0) scale(1.06)`;
      const stagedBook = spread.querySelector("[data-parallax-book]");
      if (stagedBook) stagedBook.style.transform = `perspective(1100px) rotateY(-14deg) rotateX(4deg) translate3d(0, ${(progress * -42).toFixed(1)}px, 0)`;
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
    const pages = $("#input-pages").value.trim() || `${currentPages}`;
    const reviewer = $("#input-reviewer").value.trim() || config.book.author;
    const notes = $("#input-notes").value.trim() || "None";
    const hcSpine = calcSpineInches(config.editions.find((e) => e.overhang), Number(pages));
    const pbSpine = calcSpineInches(config.editions.find((e) => !e.overhang), Number(pages));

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
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close();
    });

    const updateMailto = () => {
      const subject = encodeURIComponent(`Cover Approval: ${config.book.title}`);
      $("#email-approval-btn").href = `mailto:${config.studioEmail || "hello@studioeazy.com"}?subject=${subject}&body=${encodeURIComponent(buildApprovalSummary())}`;
    };
    dlg.addEventListener("input", updateMailto);
    dlg.addEventListener("change", updateMailto);
    $("#copy-approval-btn").addEventListener("click", async () => {
      updateMailto();
      try {
        await navigator.clipboard.writeText(buildApprovalSummary());
        $("#copy-status").textContent = "Approval summary copied to clipboard.";
      } catch {
        $("#copy-status").textContent = "Copy unavailable. Use Send via Email or select manually.";
      }
    });
  }

  /* ---------------- Boot ---------------- */
  async function boot() {
    installProtectionLayer();

    const [pRes, dRes, cfgRes] = await Promise.all([
      fetch("preview-manifest.json", { cache: "no-store" }).catch(() => null),
      fetch("downloads-manifest.json", { cache: "no-store" }).catch(() => null),
      fetch("project.config.json", { cache: "no-store" }),
    ]);

    if (pRes && pRes.ok) {
      previewManifest = await pRes.json();
      previewSeedBytes = b64ToBytes(previewManifest.seed);
    }
    if (dRes && dRes.ok) {
      downloadsManifest = await dRes.json();
    }

    const cfg = await cfgRes.json();
    const { heroLayers } = await populateContent(cfg);

    initBookInteraction();
    initApprovalDialog();
    initDownloadDialog();
    applyBookTransform();

    // Paint ONLY Hero canvases first for near-instant reveal!
    await paintHeroLayers(heroLayers);

    const loader = $("#stage-loader");
    if (isScreenshot) {
      await paintBelowFoldLayers(cfg.layers || []);
      loader.style.display = "none";
      document.body.id = "screenshot-ready";
    } else {
      loader.classList.add("is-done");
      // Hydrate below-the-fold canvases quietly in the background
      paintBelowFoldLayers(cfg.layers || []);
    }

    startLoop();
  }

  boot();
})();
