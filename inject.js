/**
 * Translator SideBar - Content Script Injector
 */

(() => {
  let changeDebounceTimeout = null;

  // Track selection change notifications with light debounce wrappers
  document.addEventListener("selectionchange", () => {
    clearTimeout(changeDebounceTimeout);
    
    changeDebounceTimeout = setTimeout(() => {
      const activeSelection = window.getSelection();
      if (!activeSelection) return;

      const formattedText = activeSelection.toString().trim();
      
      // Dispatch payload to system service worker if criteria are satisfied
      if (formattedText.length > 0) {
        chrome.runtime.sendMessage({
          path: "page-to-background",
          method: "translate",
          data: { data: formattedText }
        }).catch(() => {
          // Swallow failures silently to handle context invalidation gracefully
        });
      }
    }, 300);
  });
})();