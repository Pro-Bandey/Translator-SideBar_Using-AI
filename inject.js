(() => {
  let changeDebounceTimeout = null;

  document.addEventListener("selectionchange", () => {
    clearTimeout(changeDebounceTimeout);

    changeDebounceTimeout = setTimeout(() => {
      const activeSelection = window.getSelection();
      if (!activeSelection) return;

      const formattedText = activeSelection.toString().trim();

      if (formattedText.length > 0) {
        chrome.runtime.sendMessage({
          path: "page-to-background",
          method: "translate",
          data: { data: formattedText }
        }).catch(() => {
        });
      }
    }, 300);
  });
})();