const themeSelect = document.getElementById("theme");
const ctrlTabMruBtn = document.getElementById("ctrlTabMru");
const hudEnabledBtn = document.getElementById("hudEnabled");
const fixedOrderBtn = document.getElementById("fixedOrder");
const hudPositionSelect = document.getElementById("hudPosition");
const hudDurationSelect = document.getElementById("hudDurationMs");
const btnOpenMru = document.getElementById("btnOpenMru");
const btnShortcuts = document.getElementById("btnShortcuts");

const darkSchemeQuery = window.matchMedia("(prefers-color-scheme: dark)");

let currentSettings = {
  theme: "auto",
  ctrlTabMru: true,
  hudEnabled: true,
  fixedOrder: true,
  hudPosition: "center",
  hudDurationMs: 1800
};

function applyPopupTheme() {
  const pref = currentSettings.theme || "auto";
  const effective = pref === "light" || pref === "dark" ? pref : darkSchemeQuery.matches ? "dark" : "light";
  document.body.setAttribute("data-theme", effective);
}

function render() {
  themeSelect.value = currentSettings.theme || "auto";
  ctrlTabMruBtn.classList.toggle("on", currentSettings.ctrlTabMru !== false);
  hudEnabledBtn.classList.toggle("on", Boolean(currentSettings.hudEnabled));
  fixedOrderBtn.classList.toggle("on", currentSettings.fixedOrder !== false);
  hudPositionSelect.value = currentSettings.hudPosition || "center";
  hudDurationSelect.value = String(currentSettings.hudDurationMs || 1800);
  applyPopupTheme();
}

function updateSettings(patch) {
  currentSettings = { ...currentSettings, ...patch };
  render();
  chrome.runtime.sendMessage({ type: "UPDATE_SETTINGS", patch });
}

applyPopupTheme();

chrome.runtime.sendMessage({ type: "GET_SETTINGS" }, (res) => {
  if (res?.ok && res.settings) {
    currentSettings = { ...currentSettings, ...res.settings };
    render();
  }
});

darkSchemeQuery.addEventListener("change", () => {
  applyPopupTheme();
});

themeSelect.addEventListener("change", () => {
  updateSettings({ theme: themeSelect.value });
});

ctrlTabMruBtn.addEventListener("click", () => {
  updateSettings({ ctrlTabMru: !(currentSettings.ctrlTabMru !== false) });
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
