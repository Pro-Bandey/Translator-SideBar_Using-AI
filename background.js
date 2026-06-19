/**
 * Translator SideBar - Background System Broker (Service Worker)
 */

const DEFAULT_PREFERENCES = {
  "options.engine": "builtin",
  "options.trigger": true,
  "options.enter": true,
  "options.store": false,
  "sidebar.color": "#333333",
  "sidebar.font": 14,
  "language.source": "eng_Latn",
  "language.target": "fra_Latn",
  "options.device": "wasm",
  "sidebar.text": "",
  "sidebar.theme": "light",
  "options.permission": false
};

let activeSidebarPort = null;

// Configure Chrome to open the sidebar when the action toolbar icon is clicked
if (chrome.sidePanel && typeof chrome.sidePanel.setPanelBehavior === "function") {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) => {
      console.error("Failed to set panel behavior:", error);
    });
}

// Initialize Storage with system defaults upon installation
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(null, (existing) => {
    const initializedData = { ...DEFAULT_PREFERENCES };
    for (const key in DEFAULT_PREFERENCES) {
      if (existing[key] !== undefined) {
        initializedData[key] = existing[key];
      }
    }
    chrome.storage.local.set(initializedData);
  });
});

// Manage connections with active instances of the Sidebar
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "sidebar") {
    activeSidebarPort = port;

    // Cleanup port tracking when the sidebar panel is closed
    port.onDisconnect.addListener(() => {
      activeSidebarPort = null;
    });
  }
});

// Handle incoming control signals across system boundaries
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || !request.path) return;

  // Process triggers originating from target pages
  if (request.path === "page-to-background") {
    if (request.method === "translate" && request.data) {
      chrome.storage.local.get(["options.trigger"], (settings) => {
        const isTriggerActive = settings["options.trigger"] !== false;

        // Forward selected text payload to open sidebar instances
        if (activeSidebarPort) {
          activeSidebarPort.postMessage({
            path: "background-to-sidebar",
            method: "translate",
            data: {
              text: request.data.data,
              trigger: isTriggerActive
            }
          });
        }
      });
    }
  }

  // Process triggers originating from the Options workspace
  if (request.path === "options-to-background") {
    if (request.method === "get" && request.data) {
      chrome.storage.local.get([request.data], (result) => {
        const value = result[request.data] !== undefined ? result[request.data] : DEFAULT_PREFERENCES[request.data];
        chrome.runtime.sendMessage({
          path: "background-to-options",
          method: "set",
          data: { pref: request.data, value: value }
        }).catch(() => {
          // Swallow inactive channel exceptions safely
        });
      });
    }

    if (request.method === "changed" && request.data) {
      const { pref, value } = request.data;
      const update = {};
      update[pref] = value;

      chrome.storage.local.set(update, () => {
        // Trigger page refresh across sub-systems on configuration adjustments
        if (pref === "options.engine" || pref === "language.source" || pref === "language.target" || pref === "options.device") {
          broadcastToSubsystems("reload");
        } else {
          // Push updated configurations to live sidebar sessions
          pushConfigurationToSidebar();
        }
      });
    }
  }

  // Process triggers originating from the Sidebar panel workspace
  if (request.path === "sidebar-to-background") {
    if (request.method === "load") {
      pushConfigurationToSidebar();
    }

    if (request.method === "input" && request.data !== undefined) {
      chrome.storage.local.get(["options.store"], (settings) => {
        if (settings["options.store"]) {
          chrome.storage.local.set({ "sidebar.text": request.data });
        }
      });
    }

    if (request.method === "theme" && request.data) {
      chrome.storage.local.set({ "sidebar.theme": request.data });
    }

    if (request.method === "permission" && request.data !== undefined) {
      chrome.storage.local.set({ "options.permission": request.data });
    }

    if (request.method === "options") {
      chrome.runtime.openOptionsPage();
    }

    if (request.method === "support" || request.method === "donation") {
      chrome.tabs.create({ url: "https://Pro-Bandey.github.com/Projects/?Pro=Translator-SideBar_Using-AI" });
    }
  }

  // Keep messaging state alive dynamically
  return false;
});

/**
 * Retrieve, structure, and dispatch standard settings payload to active sidebars
 */
function pushConfigurationToSidebar() {
  if (!activeSidebarPort) return;

  chrome.storage.local.get(null, (stored) => {
    const activePayload = {
      engine: stored["options.engine"] || DEFAULT_PREFERENCES["options.engine"],
      trigger: stored["options.trigger"] !== false,
      enter: stored["options.enter"] !== false,
      store: stored["options.store"] || DEFAULT_PREFERENCES["options.store"],
      color: stored["sidebar.color"] || DEFAULT_PREFERENCES["sidebar.color"],
      font: stored["sidebar.font"] || DEFAULT_PREFERENCES["sidebar.font"],
      source: stored["language.source"] || DEFAULT_PREFERENCES["language.source"],
      target: stored["language.target"] || DEFAULT_PREFERENCES["language.target"],
      device: stored["options.device"] || DEFAULT_PREFERENCES["options.device"],
      text: stored["sidebar.text"] || DEFAULT_PREFERENCES["sidebar.text"],
      theme: stored["sidebar.theme"] || DEFAULT_PREFERENCES["sidebar.theme"],
      permission: stored["options.permission"] || DEFAULT_PREFERENCES["options.permission"]
    };

    activeSidebarPort.postMessage({
      path: "background-to-sidebar",
      method: "storage",
      data: activePayload
    });
  });
}

/**
 * Signal synchronized updates to options page and sidebar UI contexts
 */
function broadcastToSubsystems(methodName) {
  if (activeSidebarPort) {
    activeSidebarPort.postMessage({
      path: "background-to-sidebar",
      method: methodName
    });
  }
  chrome.runtime.sendMessage({
    path: "background-to-options",
    method: methodName
  }).catch(() => {
    // Suppress context boundary errors
  });
}