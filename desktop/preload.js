const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("unspoilt", {
  get: () => ipcRenderer.invoke("get"), save: (s) => ipcRenderer.invoke("save", s),
  open: (n) => ipcRenderer.send("open", n), home: () => ipcRenderer.send("home"), back: () => ipcRenderer.send("back"),
  login: () => ipcRenderer.send("login"),
  report: () => ipcRenderer.invoke("report"), onTab: (f) => ipcRenderer.on("tab", (_e, n, google) => f(n, google))
});
