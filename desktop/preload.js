const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("unspoilt", {
  get: () => ipcRenderer.invoke("get"), save: (s) => ipcRenderer.invoke("save", s),
  open: (n) => ipcRenderer.send("open", n), back: () => ipcRenderer.send("back"),
  report: () => ipcRenderer.invoke("report"), onTab: (f) => ipcRenderer.on("tab", (_e, n) => f(n))
});
