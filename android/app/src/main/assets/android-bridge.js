// Lets the Windows app's "My films" page run inside the Android app. Native tabs replace its header.
document.documentElement.classList.add("phone");
window.unspoilt = {
  get: async () => JSON.parse(UnspoiltApp.get()),
  save: async (s) => UnspoiltApp.save(JSON.stringify(s)),
  open: (n) => UnspoiltApp.open(n),
  login: () => UnspoiltApp.login(),
  back() {}, home() {}, report: async () => false, onTab() {}
};
