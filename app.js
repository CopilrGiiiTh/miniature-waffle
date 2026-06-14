/* Shrinkray — 100% client-side image compressor & converter.
 * No uploads, no network calls for image data. MIT licensed.
 */
(() => {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const dropzone = $("#drop");
  const fileInput = $("#file-input");
  const controls = $("#controls");
  const results = $("#results");
  const summary = $("#summary");
  const summaryText = $("#summary-text");
  const formatSel = $("#format");
  const qualityInput = $("#quality");
  const qualityVal = $("#quality-val");
  const qualityControl = $("#quality-control");
  const maxdimInput = $("#maxdim");
  const downloadAllBtn = $("#download-all");
  const clearBtn = $("#clear");

  const EXT = {
    "image/webp": "webp",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/avif": "avif",
  };

  /** @type {Array<{id:number, file:File, originalSize:number, blob:Blob|null, outName:string, outSize:number, el:HTMLElement}>} */
  let items = [];
  let idCounter = 0;

  const fmtBytes = (b) => {
    if (b < 1024) return b + " B";
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + " KB";
    return (b / 1024 / 1024).toFixed(2) + " MB";
  };

  // ---- input wiring ----
  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); }
  });
  fileInput.addEventListener("change", () => { addFiles(fileInput.files); fileInput.value = ""; });

  ["dragenter", "dragover"].forEach((ev) =>
    dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add("drag"); })
  );
  ["dragleave", "drop"].forEach((ev) =>
    dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove("drag"); })
  );
  dropzone.addEventListener("drop", (e) => {
    if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
  });

  // Paste images from clipboard
  window.addEventListener("paste", (e) => {
    if (e.clipboardData && e.clipboardData.files.length) addFiles(e.clipboardData.files);
  });

  formatSel.addEventListener("change", () => { syncQualityVisibility(); reprocessAll(); });
  qualityInput.addEventListener("input", () => { qualityVal.textContent = qualityInput.value; });
  qualityInput.addEventListener("change", reprocessAll);
  maxdimInput.addEventListener("change", reprocessAll);
  clearBtn.addEventListener("click", clearAll);
  downloadAllBtn.addEventListener("click", downloadAllZip);

  function syncQualityVisibility() {
    const lossless = formatSel.value === "image/png" || formatSel.value === "original";
    qualityControl.style.opacity = lossless ? ".4" : "1";
    qualityInput.disabled = lossless;
  }

  function addFiles(fileList) {
    const imgs = Array.from(fileList).filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return;
    controls.hidden = false;
    syncQualityVisibility();
    imgs.forEach((file) => {
      const item = { id: ++idCounter, file, originalSize: file.size, blob: null, outName: "", outSize: 0, el: null };
      item.el = renderCard(item);
      results.appendChild(item.el);
      items.push(item);
      processItem(item);
    });
  }

  function clearAll() {
    items = [];
    results.innerHTML = "";
    controls.hidden = true;
    summary.hidden = true;
    downloadAllBtn.disabled = true;
  }

  function reprocessAll() {
    items.forEach((it) => { setStatus(it, "loading"); processItem(it); });
  }

  // ---- core processing ----
  async function processItem(item) {
    try {
      const targetType = formatSel.value === "original" ? item.file.type : formatSel.value;
      const quality = Number(qualityInput.value) / 100;
      const maxDim = Number(maxdimInput.value) || 0;

      const bitmap = await loadBitmap(item.file);
      let { width, height } = bitmap;
      if (maxDim > 0 && (width > maxDim || height > maxDim)) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
      }

      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      // White matte for JPEG (no alpha support)
      if (targetType === "image/jpeg") { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, width, height); }
      ctx.drawImage(bitmap, 0, 0, width, height);
      if (bitmap.close) bitmap.close();

      const blob = await canvasToBlob(canvas, targetType, quality);
      if (!blob) throw new Error("This browser can't export " + targetType);

      item.blob = blob;
      item.outSize = blob.size;
      const base = item.file.name.replace(/\.[^.]+$/, "");
      const ext = EXT[targetType] || (item.file.name.split(".").pop() || "img");
      item.outName = base + "-shrunk." + ext;
      updateCard(item, width, height);
    } catch (err) {
      setStatus(item, "error", err.message || "Failed");
    }
    updateGlobal();
  }

  function loadBitmap(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file).catch(() => loadViaImg(file));
    }
    return loadViaImg(file);
  }

  function loadViaImg(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not decode image")); };
      img.src = url;
    });
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve) => {
      canvas.toBlob((b) => resolve(b), type, quality);
    });
  }

  // ---- rendering ----
  function renderCard(item) {
    const el = document.createElement("div");
    el.className = "card";
    const thumbUrl = URL.createObjectURL(item.file);
    el.innerHTML = `
      <img class="thumb" alt="" src="${thumbUrl}" />
      <div class="meta">
        <div class="name">${escapeHtml(item.file.name)}</div>
        <div class="sizes"><span class="spinner"></span> Processing…</div>
        <div class="bar"><span style="width:0%"></span></div>
      </div>
      <div class="card-actions">
        <button class="btn btn-primary dl" disabled>Download</button>
        <span class="status-pill"></span>
      </div>`;
    el.querySelector(".thumb").addEventListener("load", () => URL.revokeObjectURL(thumbUrl), { once: true });
    return el;
  }

  function setStatus(item, state, msg) {
    if (!item.el) return;
    const sizes = item.el.querySelector(".sizes");
    if (state === "loading") sizes.innerHTML = `<span class="spinner"></span> Processing…`;
    if (state === "error") {
      sizes.innerHTML = `⚠️ ${escapeHtml(msg || "Failed")}`;
      item.el.querySelector(".dl").disabled = true;
    }
  }

  function updateCard(item, w, h) {
    const el = item.el;
    const pct = item.originalSize > 0 ? (1 - item.outSize / item.originalSize) * 100 : 0;
    const sizes = el.querySelector(".sizes");
    const savedClass = pct >= 0 ? "savings" : "savings neg";
    const sign = pct >= 0 ? "−" : "+";
    sizes.innerHTML =
      `${fmtBytes(item.originalSize)} → <strong>${fmtBytes(item.outSize)}</strong> ` +
      `<span class="${savedClass}">${sign}${Math.abs(pct).toFixed(0)}%</span> · ${w}×${h}`;
    el.querySelector(".bar > span").style.width = Math.max(0, Math.min(100, pct)) + "%";
    const dl = el.querySelector(".dl");
    dl.disabled = false;
    dl.onclick = () => downloadBlob(item.blob, item.outName);
    el.querySelector(".status-pill").textContent = item.outName.split(".").pop().toUpperCase();
  }

  function updateGlobal() {
    const done = items.filter((i) => i.blob);
    if (!done.length) { summary.hidden = true; downloadAllBtn.disabled = true; return; }
    const orig = done.reduce((s, i) => s + i.originalSize, 0);
    const out = done.reduce((s, i) => s + i.outSize, 0);
    const pct = orig > 0 ? (1 - out / orig) * 100 : 0;
    summary.hidden = false;
    summaryText.textContent =
      `${done.length} image${done.length > 1 ? "s" : ""} · ${fmtBytes(orig)} → ${fmtBytes(out)} ` +
      `(saved ${pct >= 0 ? pct.toFixed(0) : 0}%, ${fmtBytes(Math.max(0, orig - out))})`;
    downloadAllBtn.disabled = done.length === 0;
  }

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function downloadAllZip() {
    const done = items.filter((i) => i.blob);
    if (!done.length) return;
    if (typeof JSZip === "undefined") {
      // graceful fallback: download individually
      done.forEach((i, idx) => setTimeout(() => downloadBlob(i.blob, i.outName), idx * 250));
      return;
    }
    downloadAllBtn.disabled = true;
    downloadAllBtn.textContent = "Zipping…";
    const zip = new JSZip();
    const used = {};
    done.forEach((i) => {
      let n = i.outName;
      if (used[n]) n = n.replace(/(\.[^.]+)$/, `-${used[n]}$1`);
      used[i.outName] = (used[i.outName] || 0) + 1;
      zip.file(n, i.blob);
    });
    const content = await zip.generateAsync({ type: "blob" });
    downloadBlob(content, "shrinkray-images.zip");
    downloadAllBtn.textContent = "Download all (.zip)";
    downloadAllBtn.disabled = false;
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
})();
