/**
 * Translator SideBar - Options Page Controller
 */

const background = {
  message: {},

  receive(id, callback) {
    if (id) {
      this.message[id] = callback;
    }
  },

  send(id, data) {
    chrome.runtime.sendMessage({
      method: id,
      data: data,
      path: "options-to-background"
    }, () => {
      return chrome.runtime.lastError;
    });
  },

  connect() {
    chrome.runtime.onMessage.addListener((request) => {
      if (request && request.path === "background-to-options") {
        const callback = this.message[request.method];
        if (callback && typeof callback === "function") {
          callback(request.data);
        }
      }
    });
  }
};

const config = {
  prefElements: {},

  reload() {
    document.location.reload();
  },

  set(o) {
    if (o.pref === "options.engine") {
      document.documentElement.setAttribute("engine", o.value);

      const offlineRadio = document.getElementById("offline");
      const builtinRadio = document.getElementById("builtin");

      if (offlineRadio) offlineRadio.checked = (o.value === "offline");
      if (builtinRadio) builtinRadio.checked = (o.value === "builtin");
    } else {
      const binder = config.prefElements[o.pref];
      if (binder) {
        binder.value = o.value;
      }
    }
  },

  connectElement(elem) {
    if (!elem) return null;

    let bindingAttribute = "value";
    if (elem.type === "checkbox") {
      bindingAttribute = "checked";
    }

    const pref = elem.getAttribute("data-pref");

    // Request current preference state on connect
    background.send("get", pref);

    elem.addEventListener("change", function () {
      background.send("changed", {
        pref: pref,
        value: this[bindingAttribute]
      });
    });

    return {
      get value() {
        return elem[bindingAttribute];
      },
      set value(val) {
        if (elem.type === "file") return;
        elem[bindingAttribute] = val;
      }
    };
  },

  async load() {
    background.connect();

    const builtinRadio = document.getElementById("builtin");
    const offlineRadio = document.getElementById("offline");
    const sourceSelect = document.querySelector("select[data-pref='language.source']");
    const targetSelect = document.querySelector("select[data-pref='language.target']");
    const targetPrefs = [...document.querySelectorAll("*[data-pref]")];

    try {
      // Dynamic loading of languages mapping list
      const response = await fetch(chrome.runtime.getURL("options/languages.json"));
      const languages = await response.json();

      if (sourceSelect && targetSelect) {
        for (const name in languages) {
          const sourceOption = document.createElement("option");
          const targetOption = document.createElement("option");

          sourceOption.textContent = name;
          sourceOption.value = languages[name];
          targetOption.textContent = name;
          targetOption.value = languages[name];

          sourceSelect.appendChild(sourceOption);
          targetSelect.appendChild(targetOption);
        }
      }
    } catch (err) {
      // Handle asset load failures safely
    }

    if (offlineRadio) {
      offlineRadio.addEventListener("change", (e) => {
        if (e.target.checked) {
          background.send("changed", {
            value: "offline",
            pref: "options.engine"
          });
        }
      });
    }

    if (builtinRadio) {
      builtinRadio.addEventListener("change", (e) => {
        if (e.target.checked) {
          background.send("changed", {
            value: "builtin",
            pref: "options.engine"
          });
        }
      });
    }

    // Connect form inputs dynamically to background listeners
    targetPrefs.forEach((elem) => {
      const pref = elem.getAttribute("data-pref");
      config.prefElements[pref] = config.connectElement(elem);
    });

    background.send("get", "options.engine");
    window.removeEventListener("load", config.load, false);
  }
};

background.receive("set", config.set);
background.receive("reload", config.reload);

window.addEventListener("load", config.load, false);