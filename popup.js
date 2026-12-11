const hudEnabledBtn = document.getElementById("hudEnabled");
const fixedOrderBtn = document.getElementById("fixedOrder");
const hudPositionSelect = document.getElementById("hudPosition");
const hudDurationSelect = document.getElementById("hudDurationMs");
const btnOpenMru = document.getElementById("btnOpenMru");
const btnShortcuts = document.getElementById("btnShortcuts");

let currentSettings = {
  hudEnabled: true,
  fixedOrder: true,
  hudPosition: "center",
  hudDurationMs: 1800
};

function render() {
  hudEnabledBtn.classList.toggle("on", Boolean(currentSettings.hudEnabled));
  fixedOrderBtn.classList.toggle("on", currentSettings.fixedOrder !== false);
  hudPositionSelect.value = currentSettings.hudPosition || "center";
  hudDurationSelect.value = String(currentSettings.hudDurationMs || 1800);
}

function updateSettings(patch) {
  currentSettings = { ...currentSettings, ...patch };
  render();
  chrome.runtime.sendMessage({ type: "UPDATE_SETTINGS", patch });
}

chrome.runtime.sendMessage({ type: "GET_SETTINGS" }, (res) => {
  if (res?.ok && res.settings) {
    currentSettings = res.settings;
    render();
  }
});

hudEnabledBtn.addEventListener("click", () => {
  updateSettings({ hudEnabled: !currentSettings.hudEnabled });
});

fixedOrderBtn.addEventListener("click", () => {
  updateSettings({ fixedOrder: !(currentSettings.fixedOrder !== false) });
});

hudPositionSelect.addEventListener("change", () => {
  updateSettings({ hudPosition: hudPositionSelect.value });
});

hudDurationSelect.addEventListener("change", () => {
  updateSettings({ hudDurationMs: Number(hudDurationSelect.value) });
});

btnOpenMru.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "OPEN_MRU_FROM_POPUP" }, () => {
    window.close();
  });
});

btnShortcuts.addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
  window.close();
});
