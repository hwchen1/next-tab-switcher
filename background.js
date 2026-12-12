const DEFAULT_SETTINGS = {
  hudEnabled: true,
  hudDurationMs: 1800,
  hudPosition: "center", // "center" | "top"
  fixedOrder: true,
  theme: "auto" // "auto" | "light" | "dark"
};

const TAB_GROUP_ID_NONE = chrome.tabGroups?.TAB_GROUP_ID_NONE ?? -1;
const MRU_STORAGE_KEY = "mruByWindow";
const CTRL_STORAGE_KEY = "ctrlHeldState";

let ctrlHeldMemory = false;
let ctrlUpdatedAtMemory = 0;

// Track rapid sequential +1 / -1 tab steps per window (backup when starting Ctrl+Tab from chrome:// or omnibox)
const stepTrackerByWindow = new Map();

let suppressNextHudTabId = null;
let suppressNextHudAt = 0;

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function setCtrlHeld(pressed) {
  ctrlHeldMemory = Boolean(pressed);
  ctrlUpdatedAtMemory = Date.now();
  try {
    await chrome.storage.session.set({
      [CTRL_STORAGE_KEY]: { pressed: ctrlHeldMemory, updatedAt: ctrlUpdatedAtMemory }
    });
  } catch {
    // Ignore
  }
}

async function isCtrlHeld() {
  const now = Date.now();
  if (ctrlHeldMemory && now - ctrlUpdatedAtMemory < 15000) {
    return true;
  }
  try {
    const res = await chrome.storage.session.get(CTRL_STORAGE_KEY);
    const saved = res[CTRL_STORAGE_KEY];
    if (saved && saved.pressed && now - saved.updatedAt < 15000) {
      ctrlHeldMemory = true;
      ctrlUpdatedAtMemory = saved.updatedAt;
      return true;
    }
  } catch {
    // Ignore
  }
  return false;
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

// Track tab activations & trigger HUD for native Ctrl+Tab keyboard tab switches
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  const { tabId, windowId } = activeInfo;
  await recordTabActivation(windowId, tabId);

  const now = Date.now();
  if (suppressNextHudTabId === tabId && now - suppressNextHudAt < 600) {
    suppressNextHudTabId = null;
    return;
  }

  let [settings, holdCtrl] = await Promise.all([getSettings(), isCtrlHeld()]);
  if (!settings.hudEnabled) return;

  try {
    const snapshot = await getWindowSnapshot(windowId);
    const tabs = snapshot.tabs || [];
    const total = tabs.length;
    const curIdx = tabs.findIndex((t) => t.id === tabId);

    // Update sequential step detector (handles Ctrl+Tab initiated from chrome:// or omnibox)
    const prev = stepTrackerByWindow.get(windowId);
    let inferredCtrlStep = false;
    if (prev && total > 1 && curIdx >= 0 && prev.index >= 0) {
      const forward = (prev.index + 1) % total === curIdx;
      const backward = (prev.index - 1 + total) % total === curIdx;
      const dir = forward ? 1 : backward ? -1 : 0;
      const withinWindow = now - prev.at < 1400;

      if (dir !== 0 && withinWindow) {
        const streak = prev.dir === dir ? prev.streak + 1 : 1;
        stepTrackerByWindow.set(windowId, { index: curIdx, at: now, dir, streak });
        if (streak >= 2) {
          inferredCtrlStep = true;
        }
      } else {
        stepTrackerByWindow.set(windowId, { index: curIdx, at: now, dir, streak: dir !== 0 ? 1 : 0 });
      }
    } else if (curIdx >= 0) {
      stepTrackerByWindow.set(windowId, { index: curIdx, at: now, dir: 0, streak: 0 });
    }

    // Re-check ctrlHeld in case CTRL_STATE(true) arrived while awaiting snapshot
    if (!holdCtrl) {
      holdCtrl = await isCtrlHeld();
    }

    if (!holdCtrl && !inferredCtrlStep) return;

    if (holdCtrl || inferredCtrlStep) {
      holdCtrl = true;
      await setCtrlHeld(true);
    }

    const tab = tabs[curIdx];
    if (!tab?.url || !/^https?:\/\//i.test(tab.url)) return;
    await sendOrInjectAndSend(tab, {
      type: "SHOW_HUD",
      holdCtrl,
      data: snapshot
    });
  } catch {
    // Ignore closed or restricted tabs
  }
});

chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
  if (!removeInfo.isWindowClosing) {
    removeTabFromMru(removeInfo.windowId, tabId);
  }
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  const map = await getMruMap();
  delete map[String(windowId)];
  await saveMruMap(map);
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
          await setCtrlHeld(Boolean(message.pressed));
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

chrome.runtime.onInstalled.addListener(async () => {
  await setCtrlHeld(false);
  const tabs = await chrome.tabs.query({ active: true });
  for (const t of tabs) {
    if (t.id !== undefined && t.windowId !== undefined) {
      await recordTabActivation(t.windowId, t.id);
    }
  }
  await injectIntoAllOpenTabs();
});

chrome.runtime.onStartup.addListener(async () => {
  await setCtrlHeld(false);
  await injectIntoAllOpenTabs();
});
