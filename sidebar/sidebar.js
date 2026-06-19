/**
 * Translator SideBar - Sidebar Controller
 */

const background = {
  port: null,
  message: {},

  receive(id, callback) {
    if (id) {
      this.message[id] = callback;
    }
  },

  send(id, data) {
    if (id) {
      chrome.runtime.sendMessage({
        method: id,
        data: data,
        path: "sidebar-to-background"
      }, () => {
        return chrome.runtime.lastError;
      });
    }
  },

  connect(port) {
    chrome.runtime.onMessage.addListener(this.listener.bind(this));
    if (port) {
      this.port = port;
      this.port.onMessage.addListener(this.listener.bind(this));
      this.port.onDisconnect.addListener(() => {
        this.port = null;
      });
    }
  },

  listener(e) {
    if (e && e.path === "background-to-sidebar") {
      const callback = this.message[e.method];
      if (callback && typeof callback === "function") {
        callback(e.data);
      }
    }
  }
};

// Polyfill mapping between Chrome experimental built-in Translation API specs
const translatorEngine = window.Translator || (self.translation && self.translation.createTranslator ? {
  availability: async (opt) => {
    try {
      const status = await self.translation.canTranslate({
        sourceLanguage: opt.sourceLanguage,
        targetLanguage: opt.targetLanguage
      });
      if (status === "readily") return "available";
      if (status === "after-download") return "downloadable";
      return "unavailable";
    } catch (err) {
      return "unavailable";
    }
  },
  create: async (opt) => {
    return await self.translation.createTranslator({
      sourceLanguage: opt.sourceLanguage,
      targetLanguage: opt.targetLanguage
    });
  }
} : null);

const config = {
  options: {},
  metrics: null,
  translator: null,

  reload() {
    document.location.reload();
  },

  render(e) {
    const input = document.querySelector(".input");
    this.metrics = e;
    this.translator = null;

    this.options.builtin = {
      sourceLanguage: NLLB_TO_CHROME[e.source] || "en",
      targetLanguage: NLLB_TO_CHROME[e.target] || "fr"
    };

    if (e.store && e.text) {
      input.value = e.text;
    }

    // Bind custom style tokens defined by the options panel
    document.documentElement.style.setProperty("--color", e.color);
    document.documentElement.style.setProperty("--font", e.font + "px");
    document.documentElement.setAttribute("theme", e.theme || "light");

    this.action.initialize();
  },

  methods: {
    check: {
      async backend(device) {
        let supported = true;
        if (device === "webgpu") {
          const adapter = navigator.gpu ? await navigator.gpu.requestAdapter() : false;
          if (!adapter) {
            supported = false;
            window.alert("WebGPU is not supported in this browser. Please change the execution device inside options and try again.");
          } else {
            supported = adapter.features ? adapter.features.has("shader-f16") : false;
            if (!supported) {
              window.alert("Your WebGPU device does not support shader-f16. Please fall back to CPU (WASM) execution inside options.");
            }
          }
        }
        return supported;
      }
    },
    chunk: {
      async text(text, max) {
        const chunks = [];
        const hasMiu = config.translator && (typeof config.translator.measureInputUsage === "function");

        if (!text || typeof text !== "string" || max <= 0) {
          return chunks;
        }

        if (text.length <= max) {
          return [text];
        }

        if (hasMiu) {
          try {
            const total = await config.translator.measureInputUsage(text);
            if (total <= max) return [text];
            const count = Math.ceil(total / max);
            const chars = Math.floor(text.length / count);

            for (let i = 0; i < text.length;) {
              const end = text.lastIndexOf('.', i + chars);
              const index = end > i ? end + 1 : i + chars;
              chunks.push(text.slice(i, index));
              i = index;
            }
            return chunks;
          } catch (err) {
            // Fall back to standard boundary partition constraints on processing failure
          }
        }

        let i = 0;
        while (i < text.length) {
          let end = Math.min(i + max, text.length);
          let slice = text.slice(i, end);
          let boundary = Math.max(slice.lastIndexOf('.'), slice.lastIndexOf('!'), slice.lastIndexOf('?'));

          if (boundary !== -1 && boundary !== 0) {
            end = i + boundary + 1;
          } else {
            const whitespace = slice.lastIndexOf(' ');
            if (whitespace !== -1 && whitespace !== 0) {
              end = i + whitespace;
            }
          }

          if (end === i) {
            end = Math.min(i + max, text.length);
          }

          chunks.push(text.slice(i, end).trim());
          i = end;
        }
        return chunks;
      }
    }
  },

  load() {
    const input = document.querySelector(".input");
    const themeBtn = document.getElementById("theme");
    const optionsBtn = document.getElementById("options");
    const downloadBtn = document.getElementById("download");
    const translateBtn = document.getElementById("translate");

    translateBtn.addEventListener("click", config.action.translate.bind(config.action));
    optionsBtn.addEventListener("click", () => background.send("options"));

    input.addEventListener("keydown", (e) => {
      if (config.metrics && config.metrics.enter) {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          config.action.translate();
        }
      }
    });

    themeBtn.addEventListener("click", () => {
      let current = document.documentElement.getAttribute("theme");
      const nextTheme = current === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("theme", nextTheme);
      background.send("theme", nextTheme);
    });

    downloadBtn.addEventListener("click", async () => {
      if (translatorEngine) {
        const availability = await translatorEngine.availability(config.options.builtin);
        if (availability === "downloadable") {
          try {
            document.documentElement.removeAttribute("downloadable");
            config.action.result({ loading: "Initializing download, please wait..." });

            await translatorEngine.create({
              sourceLanguage: config.options.builtin.sourceLanguage,
              targetLanguage: config.options.builtin.targetLanguage,
              monitor(m) {
                m.addEventListener("downloadprogress", (e) => {
                  if (e) {
                    if (e.loaded === e.total) {
                      config.action.result({ loading: "Download completed successfully. Refreshing layout..." });
                      window.setTimeout(() => {
                        document.location.reload();
                      }, 2000);
                    } else {
                      const currentProgress = ((e.loaded / e.total) * 100).toFixed(2);
                      config.action.result({ progress: `Downloading language package: ${currentProgress}%` });
                    }
                  }
                });
              }
            });
          } catch (err) {
            config.action.result({ error: err.message || "Failed to download translator dependencies." });
          }
        }
      } else {
        document.documentElement.removeAttribute("downloadable");
        config.action.result({ error: "Built-in Translation API is unsupported inside this environment." });
      }
    });

    background.send("load");
    window.removeEventListener("load", config.load, false);
    document.documentElement.removeAttribute("downloadable");
    config.action.result({ loading: "Connecting components..." });
  },

  action: {
    input(e) {
      const input = document.querySelector(".input");
      if (e.trigger) {
        input.value = e.text;
        this.translate();
      }
    },

    result(e) {
      const result = document.querySelector(".result");
      const container = document.querySelector(".container");
      const fallbackMsg = "A processing error has occurred. Please try again.";

      const value = e.ready || e.loading || e.translation || e.error || e.progress || e.log || fallbackMsg;

      let status = "success";
      if ("loading" in e || "progress" in e || "log" in e) {
        status = "loading";
      } else if ("error" in e) {
        status = "error";
      }

      result.value = value;
      result.scrollTop = result.scrollHeight;
      container.setAttribute("status", status);
    },

    async translate() {
      const input = document.querySelector(".input");
      background.send("input", input.value);

      if (!input.value.trim()) {
        this.result({ error: "Please enter text inside the input card above to start." });
        return;
      }

      this.result({ loading: "Executing translate pipeline..." });

      if (config.translator) {
        if (config.metrics.engine === "builtin") {
          try {
            this.result({ log: "Translating, please wait..." });
            let translation = "";
            const textArray = await config.methods.chunk.text(input.value, 4096);

            for (let i = 0; i < textArray.length; i++) {
              const text = textArray[i];
              const stream = await config.translator.translateStreaming(text);
              for await (const chunk of stream) {
                translation += chunk;
                this.result({ translation: translation });
              }
            }
          } catch (err) {
            this.result({ error: err.message || "Built-in model execution exception occurred." });
          }
        } else if (config.metrics.engine === "offline") {
          try {
            this.result({ log: "Translating, please wait..." });
            let translation = "";
            const textArray = await config.methods.chunk.text(input.value, 1024);

            for (let i = 0; i < textArray.length; i++) {
              const text = textArray[i];
              const output = await config.translator(text, {
                src_lang: config.metrics.source,
                tgt_lang: config.metrics.target
              });

              if (output && output[0]) {
                translation += output[0].translation_text;
                this.result({ translation: translation });
              } else {
                this.result({ error: "Unable to retrieve offline pipeline output." });
              }
            }
          } catch (err) {
            this.result({ error: err.message || "Local execution pipeline error." });
          }
        } else {
          this.result({ error: "Select a valid Translation Engine from settings." });
        }
      } else {
        this.result({ error: "Translation environment is not ready yet. Please wait..." });
      }
    },

    async initialize() {
      document.documentElement.removeAttribute("downloadable");
      this.result({ loading: "Initializing engine context..." });

      if (config.metrics.engine === "builtin") {
        try {
          if (translatorEngine) {
            const availability = await translatorEngine.availability(config.options.builtin);
            if (availability === "downloading") {
              this.result({ log: "Translator installation in progress..." });
            } else if (availability === "downloadable") {
              document.documentElement.setAttribute("downloadable", "");
              this.result({ error: `Requires download of language assets for pairing: (${config.options.builtin.sourceLanguage} > ${config.options.builtin.targetLanguage}). Press the Download button in the toolbar.` });
            } else if (availability === "available") {
              this.result({ log: "Mounting Chrome local Translation engine..." });
              config.translator = await translatorEngine.create(config.options.builtin);
              this.result({ ready: "Built-in translator is active. Ready to process text." });
            } else {
              this.result({ error: `Built-in pairing combination: (${config.options.builtin.sourceLanguage} > ${config.options.builtin.targetLanguage}) is unsupported.` });
            }
          } else {
            this.result({ error: "Built-in Translation API is unsupported inside this browser framework." });
          }
        } catch (err) {
          this.result({ error: err.message || "Failed to initialize built-in translate engine." });
        }
      } else if (config.metrics.engine === "offline") {
        const supported = await config.methods.check.backend(config.metrics.device);
        if (supported) {
          const remote = {
            progress: {
              name: {}, size: {}, percent: {}, current: {}, order: []
            },
            id: "Xenova/nllb-200-distilled-600M",
            permission: "Local translation engine requires access initialization parameters to initialize NLLB-200 weights.\n\nTo allow download of resources, press OK."
          };

          const isPermissionGranted = config.metrics.permission || window.confirm(remote.permission);
          if (isPermissionGranted) {
            background.send("permission", isPermissionGranted);

            try {
              this.result({ log: "Loading library packages..." });
              const module = await import(chrome.runtime.getURL("/sidebar/vendor/transformers.js"));

              module.env.useBrowserCache = true;
              module.env.allowLocalModels = false;
              module.env.allowRemoteModels = true;
              module.env.backends.onnx.wasm.simd = true;
              module.env.backends.onnx.logLevel = "error";
              module.env.backends.onnx.wasm.proxy = true;
              module.env.backends.onnx.wasm.numThreads = navigator.hardwareConcurrency || 4;

              module.env.backends.onnx.wasm.wasmPaths = {
                "mjs": chrome.runtime.getURL("/sidebar/vendor/wasm/ort-wasm-simd-threaded.jsep.mjs"),
                "wasm": chrome.runtime.getURL("/sidebar/vendor/wasm/ort-wasm-simd-threaded.jsep.wasm")
              };

              class PipelineSingleton {
                static instance = null;
                static async getInstance(progress = null) {
                  if (this.instance === null) {
                    this.instance = module.pipeline("translation", remote.id, {
                      progress_callback: progress,
                      device: config.metrics.device,
                      dtype: config.metrics.device === "webgpu" ? "fp16" : "q8"
                    });
                  }
                  return this.instance;
                }
              }

              this.result({ log: "Initializing execution pipeline..." });

              config.translator = await PipelineSingleton.getInstance((e) => {
                if (e.status === "progress") {
                  const maxDisplayLines = 8;
                  const key = btoa(e.file);
                  const name = e.file.replace("onnx/", "");

                  if (!remote.progress.current[key]) {
                    remote.progress.order.push(key);
                  }

                  remote.progress.name[key] = name;
                  remote.progress.size[key] = (e.total / (1024 * 1024)).toFixed(1);
                  remote.progress.percent[key] = ((e.loaded / e.total) * 100).toFixed(1);
                  remote.progress.current[key] = `Loading ${remote.progress.name[key]} (${remote.progress.size[key]} MB) ${remote.progress.percent[key]}%`;

                  this.result({
                    progress: remote.progress.order
                      .map(id => remote.progress.current[id])
                      .slice(-1 * maxDisplayLines)
                      .join("\n")
                  });
                } else {
                  this.result({ log: `${e.file || e.task || "Engine"}: ${e.status}` });
                }
              });

              this.result({ ready: "Local Translation Pipeline is fully loaded and active." });
            } catch (err) {
              this.result({ error: err.message || "Failed to initialize standard local execution context." });
            }
          } else {
            this.result({ error: "Local pipeline weights downoad cancelled by user." });
          }
        }
      } else {
        this.result({ error: "Select a valid Translation Engine inside settings." });
      }
    }
  }
};

background.receive("reload", config.reload.bind(config));
background.receive("storage", config.render.bind(config));
background.receive("result", config.action.result.bind(config.action));
background.receive("translate", config.action.input.bind(config.action));
background.connect(chrome.runtime.connect({ name: "sidebar" }));

window.addEventListener("load", config.load, false);