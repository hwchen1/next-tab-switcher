(() => {
  if (window.__NEXT_TAB_CTRL_TRACKER__) return;
  window.__NEXT_TAB_CTRL_TRACKER__ = true;

  let ctrlDown = false;

  function report(pressed) {
    if (ctrlDown === pressed) return;
    ctrlDown = pressed;
    try {
      chrome.runtime.sendMessage({ type: "CTRL_STATE", pressed }, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      // Ignore invalidated extension context
    }
  }

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Control" || e.code === "ControlLeft" || e.code === "ControlRight" || e.ctrlKey) {
        report(true);
      }
    },
    true
  );

  window.addEventListener(
    "keyup",
    (e) => {
      if (e.key === "Control" || e.code === "ControlLeft" || e.code === "ControlRight") {
        report(false);
      }
    },
    true
  );

  window.addEventListener(
    "mousedown",
    () => {
      // Ctrl+Click is macOS context menu, not Ctrl+Tab
      if (ctrlDown) report(false);
    },
    true
  );
})();
