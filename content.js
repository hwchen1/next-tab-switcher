(() => {
  if (window !== window.top) return;
  if (window.__NEXT_TAB_SWITCHER_MOUNTED__) return;
  window.__NEXT_TAB_SWITCHER_MOUNTED__ = true;

  const GROUP_COLORS = {
    blue: "#60a5fa",
    purple: "#c084fc",
    pink: "#f472b6",
    red: "#f87171",
    orange: "#fb923c",
    yellow: "#facc15",
    green: "#4ade80",
    cyan: "#22d3ee",
    grey: "#9ca3af"
  };

  const ICONS = {
    globe: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><circle cx="8" cy="8" r="5.5"/><path d="M2.8 8h10.4M8 2.5c1.7 1.6 2.5 3.4 2.5 5.5S9.7 11.9 8 13.5C6.3 11.9 5.5 10.1 5.5 8S6.3 4.1 8 2.5z"/></svg>`,
    search: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="7.2" cy="7.2" r="4.3"/><path d="M10.5 10.5l3 3"/></svg>`,
    close: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>`
  };

  let hudTimer = null;
  let hudVisible = false;
  let hudHovered = false;
  let hudHoldCtrl = false;
  let hudDuration = 1800;
  let ctrlKeyDownLocal = false;

  let mruOpen = false;
  let mruHoldMode = false;
  let altKeyDown = false;
  let mruData = { tabs: [], mruTabs: [], groups: {}, settings: { fixedOrder: true } };
  let mruFiltered = [];
  let mruSelectedIdx = 0;

  function sendMessage(payload) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(payload, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false });
            return;
          }
          resolve(res || { ok: false });
        });
      } catch {
        resolve({ ok: false });
      }
    });
  }

  function createHost() {
    const existing = document.getElementById("next-tab-switcher-root");
    if (existing) existing.remove();

    const host = document.createElement("div");
    host.id = "next-tab-switcher-root";
    host.style.cssText =
      "all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','PingFang SC','Helvetica Neue',sans-serif;";
    const shadow = host.attachShadow({ mode: "open" });

    shadow.innerHTML = `
      <style>
        *, *::before, *::after {
          box-sizing: border-box;
        }
        :host {
          all: initial;
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
          color: #f4f4f6;
          -webkit-font-smoothing: antialiased;
        }

        /* ===== Ctrl+Tab Visual HUD (Fixed-order vertical rows) ===== */
        .hud-wrap {
          position: fixed;
          left: 50%;
          top: 50%;
          transform: translate(-50%, -50%) scale(0.97);
          width: min(580px, 88vw);
          max-height: 76vh;
          border-radius: 16px;
          background: rgba(20, 21, 27, 0.92);
          backdrop-filter: blur(28px) saturate(180%);
          -webkit-backdrop-filter: blur(28px) saturate(180%);
          border: 1px solid rgba(255, 255, 255, 0.14);
          box-shadow:
            0 24px 64px rgba(0, 0, 0, 0.58),
            0 4px 16px rgba(0, 0, 0, 0.36),
            inset 0 1px 0 rgba(255, 255, 255, 0.08);
          padding: 10px 10px 9px;
          display: flex;
          flex-direction: column;
          gap: 8px;
          opacity: 0;
          pointer-events: none;
          transition: opacity 110ms ease, transform 120ms cubic-bezier(0.2, 0.85, 0.25, 1);
          user-select: none;
        }
        .hud-wrap.pos-top {
          top: 22px;
          transform: translate(-50%, -8px) scale(0.97);
        }
        .hud-wrap.visible {
          opacity: 1;
          pointer-events: auto;
          transform: translate(-50%, -50%) scale(1);
        }
        .hud-wrap.pos-top.visible {
          transform: translate(-50%, 0) scale(1);
        }

        .hud-cards {
          display: flex;
          flex-direction: column;
          gap: 3px;
          overflow-y: auto;
          max-height: 62vh;
          padding: 2px;
        }
        .hud-cards::-webkit-scrollbar {
          width: 4px;
        }
        .hud-cards::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.18);
          border-radius: 99px;
        }
        .hud-row {
          width: 100%;
          padding: 8px 10px;
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.03);
          border: 1px solid transparent;
          display: flex;
          align-items: center;
          gap: 9px;
          cursor: pointer;
          transition: background 90ms ease, border-color 90ms ease;
          position: relative;
          flex-shrink: 0;
        }
        .hud-row:hover {
          background: rgba(255, 255, 255, 0.09);
        }
        .hud-row.active {
          background: rgba(45, 212, 191, 0.2);
          border-color: rgba(94, 234, 212, 0.78);
          box-shadow: 0 2px 14px rgba(20, 184, 166, 0.2);
        }
        .hud-idx {
          width: 18px;
          text-align: right;
          font-size: 11px;
          font-variant-numeric: tabular-nums;
          color: rgba(255, 255, 255, 0.36);
          flex-shrink: 0;
        }
        .hud-row.active .hud-idx {
          color: #99f6e4;
          font-weight: 600;
        }
        .hud-icon {
          width: 20px;
          height: 20px;
          border-radius: 5px;
          background: rgba(255, 255, 255, 0.08);
          display: flex;
          align-items: center;
          justify-content: center;
          color: rgba(255, 255, 255, 0.65);
          flex-shrink: 0;
          overflow: hidden;
        }
        .hud-icon img {
          width: 15px;
          height: 15px;
          object-fit: contain;
        }
        .hud-icon svg {
          width: 14px;
          height: 14px;
        }
        .hud-row-main {
          flex: 1;
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 7px;
          flex-wrap: wrap;
        }
        .hud-row-title {
          font-size: 12.5px;
          line-height: 1.4;
          color: rgba(244, 244, 248, 0.88);
          white-space: normal;
          word-break: break-word;
        }
        .hud-row.active .hud-row-title {
          color: #ffffff;
          font-weight: 600;
        }
        .hud-row-host {
          font-size: 11px;
          color: rgba(255, 255, 255, 0.42);
          flex-shrink: 0;
          max-width: 140px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .hud-row.active .hud-row-host {
          color: rgba(153, 246, 228, 0.78);
        }

        .hud-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 0 4px;
          font-size: 11.5px;
          color: rgba(244, 244, 248, 0.72);
        }
        .hud-active-meta {
          display: flex;
          align-items: center;
          gap: 7px;
          min-width: 0;
          flex: 1;
        }
        .hud-group-pill {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 2px 7px;
          border-radius: 99px;
          background: rgba(255, 255, 255, 0.1);
          font-size: 10.5px;
          color: #f4f4f6;
          flex-shrink: 0;
        }
        .dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          flex-shrink: 0;
        }
        .hud-active-title {
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          color: #ffffff;
          font-weight: 500;
        }
        .hud-right-meta {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-shrink: 0;
        }
        .hud-hold-badge {
          font-size: 10.5px;
          padding: 1px 6px;
          border-radius: 5px;
          background: rgba(45, 212, 191, 0.16);
          color: #99f6e4;
          display: none;
        }
        .hud-hold-badge.visible {
          display: inline-block;
        }
        .hud-counter {
          font-variant-numeric: tabular-nums;
          color: rgba(255, 255, 255, 0.5);
          font-size: 11px;
        }

        /* ===== Switcher Modal ===== */
        .mru-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(8, 9, 14, 0.42);
          backdrop-filter: blur(4px);
          -webkit-backdrop-filter: blur(4px);
          display: flex;
          align-items: flex-start;
          justify-content: center;
          padding-top: 14vh;
          opacity: 0;
          pointer-events: none;
          transition: opacity 130ms ease;
        }
        .mru-backdrop.visible {
          opacity: 1;
          pointer-events: auto;
        }
        .mru-modal {
          width: min(560px, 90vw);
          max-height: 68vh;
          border-radius: 16px;
          background: rgba(22, 23, 30, 0.94);
          backdrop-filter: blur(28px) saturate(180%);
          -webkit-backdrop-filter: blur(28px) saturate(180%);
          border: 1px solid rgba(255, 255, 255, 0.15);
          box-shadow:
            0 28px 72px rgba(0, 0, 0, 0.62),
            inset 0 1px 0 rgba(255, 255, 255, 0.08);
          display: flex;
          flex-direction: column;
          overflow: hidden;
          transform: translateY(-6px) scale(0.98);
          transition: transform 150ms cubic-bezier(0.2, 0.85, 0.25, 1);
          user-select: none;
        }
        .mru-backdrop.visible .mru-modal {
          transform: translateY(0) scale(1);
        }

        .mru-search-row {
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 12px 14px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.09);
        }
        .mru-search-icon {
          width: 16px;
          height: 16px;
          color: rgba(255, 255, 255, 0.5);
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .mru-search-icon svg {
          width: 15px;
          height: 15px;
        }
        .mru-search-input {
          flex: 1;
          min-width: 0;
          border: none;
          outline: none;
          background: transparent;
          color: #ffffff;
          font-size: 13.5px;
          font-family: inherit;
        }
        .mru-search-input::placeholder {
          color: rgba(255, 255, 255, 0.42);
        }
        .mru-badge {
          font-size: 10.5px;
          padding: 2px 7px;
          border-radius: 6px;
          background: rgba(45, 212, 191, 0.18);
          color: #99f6e4;
          flex-shrink: 0;
        }

        .mru-list {
          flex: 1;
          overflow-y: auto;
          padding: 6px;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .mru-list::-webkit-scrollbar {
          width: 5px;
        }
        .mru-list::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.16);
          border-radius: 99px;
        }

        .mru-row {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 8px 10px;
          border-radius: 10px;
          cursor: pointer;
          transition: background 90ms ease;
        }
        .mru-row:hover {
          background: rgba(255, 255, 255, 0.08);
        }
        .mru-row.selected {
          background: rgba(45, 212, 191, 0.2);
          box-shadow: inset 0 0 0 1px rgba(94, 234, 212, 0.52);
        }
        .mru-row-icon {
          width: 22px;
          height: 22px;
          border-radius: 6px;
          background: rgba(255, 255, 255, 0.08);
          display: flex;
          align-items: center;
          justify-content: center;
          color: rgba(255, 255, 255, 0.6);
          flex-shrink: 0;
          overflow: hidden;
        }
        .mru-row-icon img {
          width: 16px;
          height: 16px;
          object-fit: contain;
        }
        .mru-row-icon svg {
          width: 14px;
          height: 14px;
        }
        .mru-row-text {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .mru-row-title-line {
          display: flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
        }
        .mru-row-title {
          font-size: 13px;
          color: #f4f4f6;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          font-weight: 500;
        }
        .mru-row-url {
          font-size: 11px;
          color: rgba(255, 255, 255, 0.48);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .mru-current-tag {
          font-size: 10px;
          padding: 1px 5px;
          border-radius: 4px;
          background: rgba(255, 255, 255, 0.12);
          color: rgba(255, 255, 255, 0.72);
          flex-shrink: 0;
        }
        .mru-close-btn {
          width: 24px;
          height: 24px;
          border: none;
          border-radius: 6px;
          background: transparent;
          color: rgba(255, 255, 255, 0.55);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          opacity: 0;
          flex-shrink: 0;
          transition: opacity 100ms ease, background 100ms ease, color 100ms ease;
        }
        .mru-row:hover .mru-close-btn,
        .mru-row.selected .mru-close-btn {
          opacity: 1;
        }
        .mru-close-btn:hover {
          background: rgba(255, 255, 255, 0.15);
          color: #ffffff;
        }
        .mru-close-btn svg {
          width: 13px;
          height: 13px;
        }

        .mru-empty {
          padding: 26px 12px;
          text-align: center;
          font-size: 12.5px;
          color: rgba(255, 255, 255, 0.48);
        }

        .mru-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 8px 14px;
          border-top: 1px solid rgba(255, 255, 255, 0.08);
          font-size: 11px;
          color: rgba(255, 255, 255, 0.48);
        }
        .kbd {
          display: inline-block;
          padding: 1px 5px;
          border-radius: 4px;
          background: rgba(255, 255, 255, 0.1);
          color: rgba(255, 255, 255, 0.78);
          font-size: 10.5px;
          margin: 0 2px;
        }
      </style>

      <!-- Ctrl+Tab HUD -->
      <div class="hud-wrap" id="hudWrap">
        <div class="hud-cards" id="hudCards"></div>
        <div class="hud-footer">
          <div class="hud-active-meta" id="hudActiveMeta"></div>
          <div class="hud-right-meta">
            <span class="hud-hold-badge" id="hudHoldBadge">松开 Ctrl 隐藏</span>
            <span class="hud-counter" id="hudCounter"></span>
          </div>
        </div>
      </div>

      <!-- Switcher Modal -->
      <div class="mru-backdrop" id="mruBackdrop">
        <div class="mru-modal" id="mruModal">
          <div class="mru-search-row">
            <span class="mru-search-icon">${ICONS.search}</span>
            <input
              type="text"
              class="mru-search-input"
              id="mruSearch"
              placeholder="搜索标签页（支持标题 / 网址 / 分组）"
              autocomplete="off"
              spellcheck="false"
            />
            <span class="mru-badge" id="mruOrderBadge">固定顺序</span>
          </div>
          <div class="mru-list" id="mruList"></div>
          <div class="mru-footer">
            <span><span class="kbd">⌥Q</span> 轮换 · <span class="kbd">↑↓</span> 选择 · <span class="kbd">Enter</span> 跳转 · <span class="kbd">Esc</span> 关闭</span>
            <span id="mruCount">0 个标签</span>
          </div>
        </div>
      </div>
    `;

    (document.documentElement || document.body).appendChild(host);
    return { host, shadow };
  }

  const { shadow } = createHost();
  const els = {
    hudWrap: shadow.getElementById("hudWrap"),
    hudCards: shadow.getElementById("hudCards"),
    hudActiveMeta: shadow.getElementById("hudActiveMeta"),
    hudHoldBadge: shadow.getElementById("hudHoldBadge"),
    hudCounter: shadow.getElementById("hudCounter"),
    mruBackdrop: shadow.getElementById("mruBackdrop"),
    mruModal: shadow.getElementById("mruModal"),
    mruSearch: shadow.getElementById("mruSearch"),
    mruOrderBadge: shadow.getElementById("mruOrderBadge"),
    mruList: shadow.getElementById("mruList"),
    mruCount: shadow.getElementById("mruCount")
  };

  function makeIconBox(className, favIconUrl) {
    const box = document.createElement("div");
    box.className = className;
    if (favIconUrl && !favIconUrl.startsWith("chrome://")) {
      const img = document.createElement("img");
      img.src = favIconUrl;
      img.alt = "";
      img.onerror = () => {
        box.innerHTML = ICONS.globe;
      };
      box.appendChild(img);
    } else {
      box.innerHTML = ICONS.globe;
    }
    return box;
  }

  function formatHost(url) {
    try {
      const u = new URL(url);
      return u.hostname.replace(/^www\./, "") + (u.pathname === "/" ? "" : u.pathname);
    } catch {
      return url || "";
    }
  }

  /* ===== HUD Logic ===== */
  function hideHud(syncCtrlRelease = false) {
    clearTimeout(hudTimer);
    hudVisible = false;
    hudHoldCtrl = false;
    els.hudWrap.classList.remove("visible");
    els.hudHoldBadge.classList.remove("visible");
    if (syncCtrlRelease) {
      ctrlKeyDownLocal = false;
      sendMessage({ type: "CTRL_STATE", pressed: false });
    }
  }

  function scheduleHudHide() {
    clearTimeout(hudTimer);
    if (hudHovered || hudHoldCtrl || ctrlKeyDownLocal) return;
    hudTimer = setTimeout(() => {
      if (!hudHovered && !hudHoldCtrl && !ctrlKeyDownLocal) {
        hideHud(false);
      }
    }, hudDuration);
  }

  function showHud(snapshot, holdCtrl = false) {
    if (document.fullscreenElement || mruOpen) return;
    const { tabs = [], groups = {}, activeTabId, settings = {} } = snapshot || {};
    if (tabs.length <= 1) return;

    hudDuration = Number(settings.hudDurationMs) || 1800;
    hudHoldCtrl = Boolean(holdCtrl || ctrlKeyDownLocal);
    els.hudWrap.classList.toggle("pos-top", settings.hudPosition === "top");
    els.hudHoldBadge.classList.toggle("visible", hudHoldCtrl);

    const activeIdx = Math.max(0, tabs.findIndex((t) => t.id === activeTabId || t.active));

    // Render ALL tabs as full-width horizontal rows in strictly fixed top-to-bottom order
    els.hudCards.innerHTML = "";
    let activeRowEl = null;

    tabs.forEach((tab, idx) => {
      const isActive = tab.id === activeTabId || tab.active;
      const row = document.createElement("div");
      row.className = "hud-row" + (isActive ? " active" : "");

      const idxBadge = document.createElement("span");
      idxBadge.className = "hud-idx";
      idxBadge.textContent = String(idx + 1);
      row.appendChild(idxBadge);

      row.appendChild(makeIconBox("hud-icon", tab.favIconUrl));

      const main = document.createElement("div");
      main.className = "hud-row-main";

      const group = tab.groupId !== -1 ? groups[tab.groupId] : null;
      if (group) {
        const pill = document.createElement("span");
        pill.className = "hud-group-pill";
        const dot = document.createElement("span");
        dot.className = "dot";
        dot.style.background = GROUP_COLORS[group.color] || GROUP_COLORS.grey;
        pill.appendChild(dot);
        const label = document.createElement("span");
        label.textContent = group.title || "分组";
        pill.appendChild(label);
        main.appendChild(pill);
      }

      const title = document.createElement("span");
      title.className = "hud-row-title";
      title.textContent = tab.title;
      main.appendChild(title);
      row.appendChild(main);

      try {
        const hostName = new URL(tab.url).hostname.replace(/^www\./, "");
        if (hostName) {
          const hostEl = document.createElement("span");
          hostEl.className = "hud-row-host";
          hostEl.textContent = hostName;
          row.appendChild(hostEl);
        }
      } catch {
        // Ignore non-standard URLs
      }

      row.addEventListener("click", (e) => {
        e.stopPropagation();
        hideHud(true);
        if (!isActive) {
          sendMessage({ type: "SWITCH_TAB", tabId: tab.id, suppressHud: true });
        }
      });

      els.hudCards.appendChild(row);
      if (isActive) activeRowEl = row;
    });

    els.hudActiveMeta.innerHTML = `<span style="color:rgba(255,255,255,0.52)">Ctrl+Tab 向下循环 · Ctrl+Shift+Tab 向上</span>`;
    els.hudCounter.textContent = `${activeIdx + 1} / ${tabs.length}`;
    hudVisible = true;
    els.hudWrap.classList.add("visible");

    if (activeRowEl) {
      requestAnimationFrame(() => {
        activeRowEl.scrollIntoView({ block: "nearest" });
      });
    }

    if (hudHoldCtrl) {
      clearTimeout(hudTimer);
    } else {
      scheduleHudHide();
    }
  }

  els.hudWrap.addEventListener("mouseenter", () => {
    hudHovered = true;
    clearTimeout(hudTimer);
  });
  els.hudWrap.addEventListener("mouseleave", () => {
    hudHovered = false;
    scheduleHudHide();
  });

  /* ===== Switcher Modal Logic ===== */
  function getSourceList() {
    const fixed = mruData.settings?.fixedOrder !== false;
    return fixed ? mruData.tabs || [] : mruData.mruTabs || [];
  }

  function closeMru() {
    mruOpen = false;
    mruHoldMode = false;
    els.mruBackdrop.classList.remove("visible");
    els.mruSearch.value = "";
    els.mruSearch.blur();
  }

  function commitMruSelection() {
    const chosen = mruFiltered[mruSelectedIdx];
    closeMru();
    if (chosen && !chosen.active) {
      sendMessage({ type: "SWITCH_TAB", tabId: chosen.id, suppressHud: true });
    }
  }

  function applyMruFilter(resetSelection = false) {
    const q = els.mruSearch.value.trim().toLowerCase();
    const source = getSourceList();
    const { groups = {} } = mruData;
    if (!q) {
      mruFiltered = [...source];
    } else {
      mruFiltered = source.filter((t) => {
        const gTitle = t.groupId !== -1 && groups[t.groupId] ? groups[t.groupId].title || "" : "";
        return (
          (t.title || "").toLowerCase().includes(q) ||
          (t.url || "").toLowerCase().includes(q) ||
          gTitle.toLowerCase().includes(q)
        );
      });
    }

    if (resetSelection) {
      mruSelectedIdx = mruFiltered.length > 0 ? 0 : -1;
    } else if (mruSelectedIdx >= mruFiltered.length) {
      mruSelectedIdx = Math.max(0, mruFiltered.length - 1);
    }

    renderMruList();
  }

  function renderMruList() {
    const { groups = {}, settings = {} } = mruData;
    els.mruOrderBadge.textContent = settings.fixedOrder !== false ? "固定顺序" : "最近使用";
    els.mruList.innerHTML = "";
    els.mruCount.textContent = `${mruFiltered.length} 个标签`;

    if (!mruFiltered.length) {
      const empty = document.createElement("div");
      empty.className = "mru-empty";
      empty.textContent = "没有匹配的标签页";
      els.mruList.appendChild(empty);
      return;
    }

    mruFiltered.forEach((tab, idx) => {
      const row = document.createElement("div");
      row.className = "mru-row" + (idx === mruSelectedIdx ? " selected" : "");

      row.appendChild(makeIconBox("mru-row-icon", tab.favIconUrl));

      const textWrap = document.createElement("div");
      textWrap.className = "mru-row-text";

      const titleLine = document.createElement("div");
      titleLine.className = "mru-row-title-line";

      const group = tab.groupId !== -1 ? groups[tab.groupId] : null;
      if (group) {
        const pill = document.createElement("span");
        pill.className = "hud-group-pill";
        const dot = document.createElement("span");
        dot.className = "dot";
        dot.style.background = GROUP_COLORS[group.color] || GROUP_COLORS.grey;
        pill.appendChild(dot);
        const gLabel = document.createElement("span");
        gLabel.textContent = group.title || "分组";
        pill.appendChild(gLabel);
        titleLine.appendChild(pill);
      }

      const titleSpan = document.createElement("span");
      titleSpan.className = "mru-row-title";
      titleSpan.textContent = tab.title;
      titleLine.appendChild(titleSpan);

      if (tab.active) {
        const cur = document.createElement("span");
        cur.className = "mru-current-tag";
        cur.textContent = "当前";
        titleLine.appendChild(cur);
      }

      const urlLine = document.createElement("div");
      urlLine.className = "mru-row-url";
      urlLine.textContent = formatHost(tab.url);

      textWrap.appendChild(titleLine);
      textWrap.appendChild(urlLine);
      row.appendChild(textWrap);

      const closeBtn = document.createElement("button");
      closeBtn.className = "mru-close-btn";
      closeBtn.title = "关闭标签页";
      closeBtn.innerHTML = ICONS.close;
      closeBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const res = await sendMessage({ type: "CLOSE_TAB", tabId: tab.id });
        if (res?.ok && res.data) {
          mruData = res.data;
          applyMruFilter(false);
        }
      });
      row.appendChild(closeBtn);

      row.addEventListener("mouseenter", () => {
        if (mruSelectedIdx !== idx) {
          mruSelectedIdx = idx;
          els.mruList.querySelectorAll(".mru-row").forEach((el, i) => {
            el.classList.toggle("selected", i === idx);
          });
        }
      });

      row.addEventListener("click", () => {
        mruSelectedIdx = idx;
        commitMruSelection();
      });

      els.mruList.appendChild(row);
    });

    const selectedEl = els.mruList.children[mruSelectedIdx];
    if (selectedEl) {
      selectedEl.scrollIntoView({ block: "nearest" });
    }
  }

  function openOrCycleMru(snapshot, direction = 1, locked = false) {
    hideHud(false);
    if (!mruOpen) {
      mruData = snapshot || { tabs: [], mruTabs: [], groups: {}, settings: { fixedOrder: true } };
      mruOpen = true;
      mruHoldMode = !locked && altKeyDown;
      els.mruSearch.value = "";
      mruFiltered = [...getSourceList()];

      if (mruFiltered.length > 1) {
        const curIdx = Math.max(0, mruFiltered.findIndex((t) => t.active));
        mruSelectedIdx = (curIdx + direction + mruFiltered.length) % mruFiltered.length;
      } else {
        mruSelectedIdx = 0;
      }

      renderMruList();
      els.mruBackdrop.classList.add("visible");
      requestAnimationFrame(() => {
        els.mruSearch.focus();
      });
    } else if (mruFiltered.length > 0) {
      mruSelectedIdx = (mruSelectedIdx + direction + mruFiltered.length) % mruFiltered.length;
      renderMruList();
    }
  }

  els.mruSearch.addEventListener("input", () => {
    mruHoldMode = false;
    applyMruFilter(true);
  });

  els.mruBackdrop.addEventListener("mousedown", (e) => {
    if (e.target === els.mruBackdrop) {
      closeMru();
    }
  });

  // Track Control & Option keys across tabs so holding Ctrl keeps HUD open until released
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Control") {
        if (!ctrlKeyDownLocal) {
          ctrlKeyDownLocal = true;
          sendMessage({ type: "CTRL_STATE", pressed: true });
        }
        if (hudVisible) {
          hudHoldCtrl = true;
          els.hudHoldBadge.classList.add("visible");
          clearTimeout(hudTimer);
        }
      } else if (hudVisible && hudHoldCtrl && !e.ctrlKey) {
        // Ctrl was already released before this keydown
        hideHud(true);
      }

      if (e.key === "Alt") {
        altKeyDown = true;
      }

      if (!mruOpen) {
        if (e.key === "Escape" && hudVisible) {
          hideHud(true);
        }
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeMru();
      } else if (e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        mruHoldMode = false;
        if (mruFiltered.length) {
          mruSelectedIdx = (mruSelectedIdx + 1) % mruFiltered.length;
          renderMruList();
        }
      } else if (e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        mruHoldMode = false;
        if (mruFiltered.length) {
          mruSelectedIdx = (mruSelectedIdx - 1 + mruFiltered.length) % mruFiltered.length;
          renderMruList();
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        commitMruSelection();
      }
    },
    true
  );

  window.addEventListener(
    "keyup",
    (e) => {
      if (e.key === "Control") {
        ctrlKeyDownLocal = false;
        sendMessage({ type: "CTRL_STATE", pressed: false });
        if (hudVisible && !hudHovered) {
          hideHud(false);
        }
      }
      if (e.key === "Alt") {
        altKeyDown = false;
        if (mruOpen && mruHoldMode) {
          commitMruSelection();
        }
      }
    },
    true
  );

  // If Ctrl was released while off-tab, any pointer movement/click without ctrlKey dismisses HUD cleanly
  window.addEventListener(
    "mousemove",
    (e) => {
      if (hudVisible && hudHoldCtrl && !e.ctrlKey && !hudHovered) {
        hideHud(true);
      }
    },
    { passive: true }
  );

  window.addEventListener(
    "mousedown",
    (e) => {
      // macOS Ctrl+Click is context menu, not a Ctrl+Tab switch -> clear ctrl state
      if (ctrlKeyDownLocal) {
        ctrlKeyDownLocal = false;
        sendMessage({ type: "CTRL_STATE", pressed: false });
      }
      if (hudVisible && e.target.id !== "next-tab-switcher-root") {
        hideHud(true);
      }
    },
    { passive: true }
  );

  // Hide HUD cleanly when tab becomes backgrounded (without resetting shared Ctrl state)
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (hudVisible) hideHud(false);
      ctrlKeyDownLocal = false;
      altKeyDown = false;
    }
  });

  window.addEventListener("blur", () => {
    altKeyDown = false;
    ctrlKeyDownLocal = false;
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (!message || !message.type) return;
    if (message.type === "SHOW_HUD") {
      showHud(message.data, Boolean(message.holdCtrl));
    } else if (message.type === "OPEN_OR_CYCLE_MRU") {
      openOrCycleMru(message.data, message.direction ?? 1, false);
    } else if (message.type === "OPEN_MRU_LOCKED") {
      openOrCycleMru(message.data, 1, true);
    }
  });
})();
