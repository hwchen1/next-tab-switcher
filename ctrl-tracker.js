(() => {
  if (window.__NEXT_TAB_CTRL_TRACKER__) return;
  window.__NEXT_TAB_CTRL_TRACKER__ = true;

  let ctrlDown = false;

  function sendCtrlState(pressed) {
    try {
      chrome.runtime.sendMessage({ type: "CTRL_STATE", pressed }, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      // Ignore invalidated extension context
    }
  }

  function report(pressed, force = false) {
    if (!force && ctrlDown === pressed) return;
    ctrlDown = pressed;
    sendCtrlState(pressed);
  }

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Control" || e.code === "ControlLeft" || e.code === "ControlRight" || e.ctrlKey) {
        report(true);
      } else if (ctrlDown && !e.ctrlKey) {
        report(false);
      }
    },
    true
  );

  window.addEventListener(
    "keyup",
    (e) => {
      if (e.key === "Control" || e.code === "ControlLeft" || e.code === "ControlRight") {
        // Always notify background on Control keyup even if pressed in a previous tab
        report(false, true);
      }
    },
    true
  );

  window.addEventListener(
    "mousedown",
    () => {
      // Ctrl+Click is macOS context menu, not Ctrl+Tab
      if (ctrlDown) report(false, true);
    },
    true
  );

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      // Reset local flag only; user may still be holding Control across tab switch
      ctrlDown = false;
    }
  });
})();
