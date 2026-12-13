const DEFAULT_SETTINGS = {
  hudEnabled: true,
  hudDurationMs: 1800,
  hudPosition: "center", // "center" | "top"
  fixedOrder: true,
  ctrlTabMru: true,
  theme: "auto" // "auto" | "light" | "dark"
};

const TAB_GROUP_ID_NONE = chrome.tabGroups?.TAB_GROUP_ID_NONE ?? -1;
const MRU_STORAGE_KEY = "mruByWindow";
const CTRL_STORAGE_KEY = "ctrlHeldState";
const LAST_ACTIVE_STORAGE_KEY = "lastActiveByWindow";

let ctrlHeldMemory = false;
let ctrlUpdatedAtMemory = 0;
let ctrlReleasedAtMemory = 0;
let lastActiveMemory = {};

// Track rapid sequential +1 / -1 tab steps per window (backup when starting Ctrl+Tab from chrome:// or omnibox)
const stepTrackerByWindow = new Map();
// Active Ctrl+Tab MRU sessions per window (frozen order while Ctrl is held)
const mruSessionByWindow = new Map();
// In-flight MRU redirects per window so we ignore the intermediate tab activation
const pendingRedirectByWindow = new Map();

let suppressNextHudTabId = null;
let suppressNextHudAt = 0;

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function setCtrlHeld(pressed) {
  const now = Date.now();
  const next = Boolean(pressed);
  ctrlHeldMemory = next;
  ctrlUpdatedAtMemory = now;
  if (!next) {
    ctrlReleasedAtMemory = now;
  }
  try {
    await chrome.storage.session.set({
      [CTRL_STORAGE_KEY]: {
        pressed: ctrlHeldMemory,
        updatedAt: ctrlUpdatedAtMemory,
        releasedAt: ctrlReleasedAtMemory
      }
    });
  } catch {
    // Ignore
  }
}

async function getCtrlState() {
  const now = Date.now();
  if (ctrlUpdatedAtMemory > 0) {
    const active = ctrlHeldMemory && now - ctrlUpdatedAtMemory < 15000;
    return {
      pressed: active,
      updatedAt: ctrlUpdatedAtMemory,
      releasedAt: ctrlReleasedAtMemory
    };
  }
  try {
    const res = await chrome.storage.session.get(CTRL_STORAGE_KEY);
    const saved = res[CTRL_STORAGE_KEY];
    if (saved) {
      ctrlHeldMemory = Boolean(saved.pressed) && now - (saved.updatedAt || 0) < 15000;
      ctrlUpdatedAtMemory = saved.updatedAt || 0;
      ctrlReleasedAtMemory = saved.releasedAt || 0;
      return {
        pressed: ctrlHeldMemory,
        updatedAt: ctrlUpdatedAtMemory,
        releasedAt: ctrlReleasedAtMemory
      };
    }
  } catch {
    // Ignore
  }
  return { pressed: false, updatedAt: 0, releasedAt: 0 };
}

async function getLastActiveMap() {
  if (Object.keys(lastActiveMemory).length > 0) {
    return lastActiveMemory;
  }
  try {
    const res = await chrome.storage.session.get(LAST_ACTIVE_STORAGE_KEY);
    lastActiveMemory = res[LAST_ACTIVE_STORAGE_KEY] || {};
    return lastActiveMemory;
  } catch {
    return {};
  }
}

async function setLastActive(windowId, tabId, index) {
  const map = await getLastActiveMap();
  map[String(windowId)] = { tabId, index };
  lastActiveMemory = map;
  try {
    await chrome.storage.session.set({ [LAST_ACTIVE_STORAGE_KEY]: map });
  } catch {
    // Ignore
  }
}

async function getMruMap() {
  try {
    const res = await chrome.storage.session.get(MRU_STORAGE_KEY);
    return res[MRU_STORAGE_KEY] || {};
  } catch {
    return {};
  }
}

async function saveMruMap(map) {
  try {
    await chrome.storage.session.set({ [MRU_STORAGE_KEY]: map });
  } catch {
    // Ignore
  }
}

async function recordTabActivation(windowId, tabId) {
  const map = await getMruMap();
  const key = String(windowId);
  const list = Array.isArray(map[key]) ? map[key].filter((id) => id !== tabId) : [];
  list.unshift(tabId);
  map[key] = list.slice(0, 100);
  await saveMruMap(map);
}

async function removeTabFromMru(windowId, tabId) {
  const map = await getMruMap();
  const key = String(windowId);
  if (!Array.isArray(map[key])) return;
  map[key] = map[key].filter((id) => id !== tabId);
  await saveMruMap(map);
}

async function getWindowSnapshot(windowId) {
  const query = windowId !== undefined ? { windowId } : { currentWindow: true };
  const [tabs, groups, mruMap, settings] = await Promise.all([
    chrome.tabs.query(query),
    chrome.tabGroups
      ? chrome.tabGroups.query(windowId !== undefined ? { windowId } : {}).catch(() => [])
      : Promise.resolve([]),
    getMruMap(),
    getSettings()
  ]);

  const groupMap = {};
  for (const g of groups) {
    groupMap[g.id] = {
      id: g.id,
      title: g.title || "",
      color: g.color || "grey"
    };
  }

  // Always strictly sorted by Chrome's fixed tab index
  const formattedTabs = [...tabs]
    .sort((a, b) => a.index - b.index)
    .map((t) => ({
      id: t.id,
      index: t.index,
      title: t.title || t.url || "新标签页",
      url: t.url || "",
      favIconUrl: t.favIconUrl || "",
      active: Boolean(t.active),
      pinned: Boolean(t.pinned),
      audible: Boolean(t.audible),
      groupId: typeof t.groupId === "number" ? t.groupId : TAB_GROUP_ID_NONE
    }));

  const winKey = String(windowId ?? tabs[0]?.windowId ?? "");
  const mruOrder = Array.isArray(mruMap[winKey]) ? mruMap[winKey] : [];
  const rank = new Map();
  mruOrder.forEach((id, idx) => rank.set(id, idx));

  const mruTabs = [...formattedTabs].sort((a, b) => {
    if (a.active && !b.active) return -1;
    if (!a.active && b.active) return 1;
    const ra = rank.has(a.id) ? rank.get(a.id) : 10000 + a.index;
    const rb = rank.has(b.id) ? rank.get(b.id) : 10000 + b.index;
    return ra - rb;
  });

  const activeTab = formattedTabs.find((t) => t.active) || null;

  return {
    tabs: formattedTabs,
    mruTabs,
    groups: groupMap,
    activeTabId: activeTab?.id ?? null,
    settings
  };
}

async function injectIntoTab(tabId, url) {
  if (typeof tabId !== "number" || !url || !/^https?:\/\//i.test(url)) return false;
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ["ctrl-tracker.js"]
    }).catch(() => {});
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"]
    });
    return true;
  } catch {
    return false;
  }
}

async function injectIntoAllOpenTabs() {
  try {
    const tabs = await chrome.tabs.query({});
    await Promise.all(tabs.map((tab) => injectIntoTab(tab.id, tab.url)));
  } catch {
    // Ignore
  }
}

async function sendOrInjectAndSend(tab, payload) {
  if (!tab || typeof tab.id !== "number") return false;
  try {
    await chrome.tabs.sendMessage(tab.id, payload);
    return true;
  } catch {
    const injected = await injectIntoTab(tab.id, tab.url);
    if (!injected) return false;
    try {
      await chrome.tabs.sendMessage(tab.id, payload);
      return true;
    } catch {
      return false;
    }
  }
}

function clearSessionTimer(session) {
  if (session?.autoCommitTimer) {
    clearTimeout(session.autoCommitTimer);
    session.autoCommitTimer = null;
  }
}

async function commitMruSession(windowId, notifyHideHud = false) {
  const session = mruSessionByWindow.get(windowId);
  if (session) {
    clearSessionTimer(session);
    const finalTabId = session.list[session.cursor];
    mruSessionByWindow.delete(windowId);
    if (typeof finalTabId === "number") {
      await recordTabActivation(windowId, finalTabId);
    }
  }
  if (notifyHideHud) {
    try {
      const [activeTab] = await chrome.tabs.query({ windowId, active: true });
      if (activeTab?.id !== undefined) {
        chrome.tabs.sendMessage(activeTab.id, { type: "HIDE_HUD" }).catch(() => {});
      }
    } catch {
      // Ignore
    }
  }
}

function buildFrozenMruList(tabs, mruOrder, anchorTabId) {
  const existingIds = new Set(tabs.map((t) => t.id));
  const result = [];
  const seen = new Set();

  if (typeof anchorTabId === "number" && existingIds.has(anchorTabId)) {
    result.push(anchorTabId);
    seen.add(anchorTabId);
  }
  for (const id of mruOrder) {
    if (existingIds.has(id) && !seen.has(id)) {
      result.push(id);
      seen.add(id);
    }
  }
  for (const t of tabs) {
    if (!seen.has(t.id)) {
      result.push(t.id);
      seen.add(t.id);
    }
  }
  return result;
}

function buildHudPayloadFromSession(snapshot, session) {
  if (!session || !Array.isArray(session.list) || !session.list.length) {
    return { ...snapshot, hudTabs: snapshot.tabs, hudMode: "fixed" };
  }
  const byId = new Map(snapshot.tabs.map((t) => [t.id, t]));
  const ordered = [];
  for (const id of session.list) {
    const tab = byId.get(id);
    if (tab) ordered.push(tab);
  }
  // Append any newly created tabs not in frozen list
  const seen = new Set(ordered.map((t) => t.id));
  for (const tab of snapshot.tabs) {
    if (!seen.has(tab.id)) ordered.push(tab);
  }
  return { ...snapshot, hudTabs: ordered, hudMode: "mru" };
}

function armNonInjectableSafetyTimer(windowId, session) {
  clearSessionTimer(session);
  session.autoCommitTimer = setTimeout(async () => {
    const current = mruSessionByWindow.get(windowId);
    if (current === session) {
      await setCtrlHeld(false);
      await commitMruSession(windowId, true);
    }
  }, 1600);
}

// Track tab activations & trigger HUD / MRU redirect for native Ctrl+Tab keyboard switches
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  const { tabId, windowId } = activeInfo;
  const now = Date.now();

  try {
    const [settings, ctrlState, rawTabs, lastActiveMap, mruMap] = await Promise.all([
      getSettings(),
      getCtrlState(),
      chrome.tabs.query({ windowId }),
      getLastActiveMap(),
      getMruMap()
    ]);

    const sortedTabs = [...rawTabs].sort((a, b) => a.index - b.index);
    const total = sortedTabs.length;
    const curIdx = sortedTabs.findIndex((t) => t.id === tabId);
    const curTab = curIdx >= 0 ? sortedTabs[curIdx] : null;

    // 1. Handle arrival of our own MRU redirect target
    const pending = pendingRedirectByWindow.get(windowId);
    if (pending && pending.targetTabId === tabId && now - pending.at < 900) {
      pendingRedirectByWindow.delete(windowId);
      if (curIdx >= 0) {
        await setLastActive(windowId, tabId, curIdx);
      }

      const session = mruSessionByWindow.get(windowId);
      const snapshot = await getWindowSnapshot(windowId);
      const hudData = buildHudPayloadFromSession(snapshot, session);
      const shouldCommitNow = !session || session.commitOnArrive || !ctrlState.pressed;

      if (shouldCommitNow) {
        if (session) {
          clearSessionTimer(session);
          mruSessionByWindow.delete(windowId);
        }
        await recordTabActivation(windowId, tabId);
      }

      if (settings.hudEnabled && curTab?.url && /^https?:\/\//i.test(curTab.url)) {
        await sendOrInjectAndSend(curTab, {
          type: "SHOW_HUD",
          holdCtrl: !shouldCommitNow,
          quickTap: shouldCommitNow,
          data: hudData
        });
      } else if (!shouldCommitNow && session) {
        // Landed on a chrome:// or non-injectable tab while holding Ctrl -> safety commit timer
        armNonInjectableSafetyTimer(windowId, session);
      }
      return;
    }

    // Clear stale pending redirect if another tab activated
    if (pending && now - pending.at >= 900) {
      pendingRedirectByWindow.delete(windowId);
    }

    // 2. Explicit programmatic switch from HUD row / MRU modal
    if (suppressNextHudTabId === tabId && now - suppressNextHudAt < 700) {
      suppressNextHudTabId = null;
      const staleSession = mruSessionByWindow.get(windowId);
      if (staleSession) {
        clearSessionTimer(staleSession);
        mruSessionByWindow.delete(windowId);
      }
      await recordTabActivation(windowId, tabId);
      if (curIdx >= 0) await setLastActive(windowId, tabId, curIdx);
      return;
    }

    // Determine whether this activation is a native +1 / -1 adjacent step from the previous active tab
    const prevActive = lastActiveMap[String(windowId)] || null;
    const prevTabInList = prevActive ? sortedTabs.find((t) => t.id === prevActive.tabId) : null;
    let dir = 0;
    if (prevTabInList && prevTabInList.id !== tabId && total > 1 && curIdx >= 0) {
      const prevIdx = prevTabInList.index;
      const forward = (prevIdx + 1) % total === curIdx;
      const backward = (prevIdx - 1 + total) % total === curIdx;
      dir = forward ? 1 : backward ? -1 : 0;
    }

    const ctrlActive = ctrlState.pressed;
    const ctrlJustReleased = !ctrlState.pressed && now - ctrlState.releasedAt < 240;

    // 3. Ctrl+Tab MRU mode: single tap jumps to previous tab, tapping again jumps right back;
    //    holding Ctrl and tapping Tab walks down the frozen MRU stack.
    if (settings.ctrlTabMru && (ctrlActive || ctrlJustReleased) && dir !== 0 && total > 1) {
      if (ctrlJustReleased) {
        // Consume this quick-tap release timestamp so a subsequent manual click cannot reuse it
        ctrlReleasedAtMemory = 0;
      }
      let session = mruSessionByWindow.get(windowId);
      if (!session || now - session.lastStepAt > 10000) {
        if (session) clearSessionTimer(session);
        const winKey = String(windowId);
        const mruOrder = Array.isArray(mruMap[winKey]) ? mruMap[winKey] : [];
        const frozenList = buildFrozenMruList(sortedTabs, mruOrder, prevTabInList.id);
        session = {
          list: frozenList,
          cursor: 0,
          lastStepAt: now,
          commitOnArrive: false,
          autoCommitTimer: null
        };
        mruSessionByWindow.set(windowId, session);
      } else {
        // Filter out any closed tabs while preserving order
        const openIds = new Set(sortedTabs.map((t) => t.id));
        const prevTargetId = session.list[session.cursor];
        session.list = session.list.filter((id) => openIds.has(id));
        const nextCur = session.list.indexOf(prevTargetId);
        session.cursor = nextCur >= 0 ? nextCur : 0;
      }

      clearSessionTimer(session);
      session.cursor = (session.cursor + dir + session.list.length) % session.list.length;
      session.lastStepAt = now;
      const targetTabId = session.list[session.cursor];

      if (typeof targetTabId === "number" && targetTabId !== tabId) {
        if (ctrlJustReleased) {
          session.commitOnArrive = true;
        }
        pendingRedirectByWindow.set(windowId, { targetTabId, at: now });
        // Redirect immediately without awaiting tabGroups so visual flash is minimal
        await chrome.tabs.update(targetTabId, { active: true });
        return;
      }

      // Chrome natively landed on the exact MRU target tab (zero redirect, zero flash!)
      if (curIdx >= 0) {
        await setLastActive(windowId, tabId, curIdx);
      }
      const snapshot = await getWindowSnapshot(windowId);
      const hudData = buildHudPayloadFromSession(snapshot, session);

      if (ctrlJustReleased) {
        mruSessionByWindow.delete(windowId);
        await recordTabActivation(windowId, tabId);
      }

      if (settings.hudEnabled && curTab?.url && /^https?:\/\//i.test(curTab.url)) {
        await sendOrInjectAndSend(curTab, {
          type: "SHOW_HUD",
          holdCtrl: !ctrlJustReleased,
          quickTap: ctrlJustReleased,
          data: hudData
        });
      } else if (!ctrlJustReleased) {
        armNonInjectableSafetyTimer(windowId, session);
      }
      return;
    }

    // 4. Manual switch or Fixed-Order Ctrl+Tab mode
    if (mruSessionByWindow.has(windowId)) {
      await commitMruSession(windowId, false);
    }
    await recordTabActivation(windowId, tabId);
    if (curIdx >= 0) {
      await setLastActive(windowId, tabId, curIdx);
    }

    if (!settings.hudEnabled) return;

    // Sequential step detector (handles fixed-order Ctrl+Tab initiated from chrome:// or omnibox)
    const prevStep = stepTrackerByWindow.get(windowId);
    let inferredCtrlStep = false;
    if (prevStep && total > 1 && curIdx >= 0 && prevStep.index >= 0) {
      const forward = (prevStep.index + 1) % total === curIdx;
      const backward = (prevStep.index - 1 + total) % total === curIdx;
      const stepDir = forward ? 1 : backward ? -1 : 0;
      const withinWindow = now - prevStep.at < 1400;

      if (stepDir !== 0 && withinWindow) {
        const streak = prevStep.dir === stepDir ? prevStep.streak + 1 : 1;
        stepTrackerByWindow.set(windowId, { index: curIdx, at: now, dir: stepDir, streak });
        if (streak >= 2) {
          inferredCtrlStep = true;
        }
      } else {
        stepTrackerByWindow.set(windowId, { index: curIdx, at: now, dir: stepDir, streak: stepDir !== 0 ? 1 : 0 });
      }
    } else if (curIdx >= 0) {
      stepTrackerByWindow.set(windowId, { index: curIdx, at: now, dir: 0, streak: 0 });
    }

    let holdCtrl = ctrlActive;
    if (!holdCtrl) {
      holdCtrl = (await getCtrlState()).pressed;
    }

    if (!holdCtrl && !inferredCtrlStep) return;

    if (holdCtrl || inferredCtrlStep) {
      holdCtrl = true;
      await setCtrlHeld(true);
    }

    if (!curTab?.url || !/^https?:\/\//i.test(curTab.url)) return;
    const snapshot = await getWindowSnapshot(windowId);
    await sendOrInjectAndSend(curTab, {
      type: "SHOW_HUD",
      holdCtrl,
      data: { ...snapshot, hudTabs: snapshot.tabs, hudMode: "fixed" }
    });
  } catch {
    // Ignore closed or restricted tabs
  }
});

chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
  if (!removeInfo.isWindowClosing) {
    removeTabFromMru(removeInfo.windowId, tabId);
    const session = mruSessionByWindow.get(removeInfo.windowId);
    if (session) {
      const idx = session.list.indexOf(tabId);
      if (idx >= 0) {
        session.list.splice(idx, 1);
        if (session.cursor >= session.list.length) {
          session.cursor = Math.max(0, session.list.length - 1);
        }
      }
    }
  }
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  const session = mruSessionByWindow.get(windowId);
  if (session) {
    clearSessionTimer(session);
    mruSessionByWindow.delete(windowId);
  }
  pendingRedirectByWindow.delete(windowId);
  stepTrackerByWindow.delete(windowId);

  const map = await getMruMap();
  delete map[String(windowId)];
  await saveMruMap(map);

  const activeMap = await getLastActiveMap();
  delete activeMap[String(windowId)];
  lastActiveMemory = activeMap;
  try {
    await chrome.storage.session.set({ [LAST_ACTIVE_STORAGE_KEY]: activeMap });
  } catch {
    // Ignore
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!activeTab?.id) return;

  const snapshot = await getWindowSnapshot(activeTab.windowId);
  if (command === "mru-next" || command === "mru-prev") {
    const direction = command === "mru-next" ? 1 : -1;
    const sent = await sendOrInjectAndSend(activeTab, {
      type: "OPEN_OR_CYCLE_MRU",
      direction,
      data: snapshot
    });

    if (!sent) {
      const list = snapshot.settings.fixedOrder ? snapshot.tabs : snapshot.mruTabs;
      if (list.length > 1) {
        const curIdx = Math.max(0, list.findIndex((t) => t.active));
        const targetIdx = (curIdx + direction + list.length) % list.length;
        const targetTab = list[targetIdx];
        if (targetTab?.id !== undefined) {
          await chrome.tabs.update(targetTab.id, { active: true });
        }
      }
    }
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message.type) {
        case "CTRL_STATE": {
          const pressed = Boolean(message.pressed);
          await setCtrlHeld(pressed);
          if (!pressed) {
            const now = Date.now();
            for (const [winId, session] of mruSessionByWindow.entries()) {
              const pending = pendingRedirectByWindow.get(winId);
              if (pending && now - pending.at < 600) {
                session.commitOnArrive = true;
              } else {
                await commitMruSession(winId, true);
              }
            }
            if (sender?.tab?.id !== undefined) {
              chrome.tabs.sendMessage(sender.tab.id, { type: "HIDE_HUD" }).catch(() => {});
            }
          }
          sendResponse({ ok: true });
          break;
        }
        case "GET_SETTINGS": {
          const settings = await getSettings();
          sendResponse({ ok: true, settings });
          break;
        }
        case "UPDATE_SETTINGS": {
          await chrome.storage.local.set(message.patch || {});
          const settings = await getSettings();
          const tabs = await chrome.tabs.query({}).catch(() => []);
          await Promise.all(
            tabs.map((t) =>
              t.id !== undefined
                ? chrome.tabs.sendMessage(t.id, { type: "SETTINGS_CHANGED", settings }).catch(() => {})
                : Promise.resolve()
            )
          );
          sendResponse({ ok: true, settings });
          break;
        }
        case "SWITCH_TAB": {
          if (typeof message.tabId === "number") {
            if (message.suppressHud) {
              suppressNextHudTabId = message.tabId;
              suppressNextHudAt = Date.now();
            }
            await chrome.tabs.update(message.tabId, { active: true });
          }
          sendResponse({ ok: true });
          break;
        }
        case "CLOSE_TAB": {
          if (typeof message.tabId === "number") {
            await chrome.tabs.remove(message.tabId);
            const winId = sender.tab?.windowId;
            const snapshot = await getWindowSnapshot(winId);
            sendResponse({ ok: true, data: snapshot });
            break;
          }
          sendResponse({ ok: false });
          break;
        }
        case "OPEN_MRU_FROM_POPUP": {
          const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          if (activeTab?.id) {
            const snapshot = await getWindowSnapshot(activeTab.windowId);
            const sent = await sendOrInjectAndSend(activeTab, {
              type: "OPEN_MRU_LOCKED",
              data: snapshot
            });
            sendResponse({ ok: sent });
            break;
          }
          sendResponse({ ok: false });
          break;
        }
        default:
          sendResponse({ ok: false, error: "Unknown message" });
      }
    } catch (err) {
      sendResponse({ ok: false, error: String(err) });
    }
  })();
  return true;
});

async function initializeActiveTabs() {
  const tabs = await chrome.tabs.query({ active: true });
  for (const t of tabs) {
    if (t.id !== undefined && t.windowId !== undefined) {
      await recordTabActivation(t.windowId, t.id);
      await setLastActive(t.windowId, t.id, t.index);
    }
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await setCtrlHeld(false);
  await initializeActiveTabs();
  await injectIntoAllOpenTabs();
});

chrome.runtime.onStartup.addListener(async () => {
  await setCtrlHeld(false);
  await initializeActiveTabs();
  await injectIntoAllOpenTabs();
});
