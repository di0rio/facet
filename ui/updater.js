// Auto-update via GitHub Releases. Never blocks the app: every failure ends in a message.
(() => {
  const T = window.__TAURI__;
  // A once-a-day check missed releases published right after it (the draft is not "latest" yet),
  // so check on every launch and again every few hours while the app stays open.
  const RECHECK = 6 * 36e5;
  const NOT_CONFIGURED = t.updater.notConfigured;
  let pending = null; // Update found by check()
  let dismissed = null; // version the user closed the banner for; not shown again this session
  let busy = false;
  let notice = null; // last status, replayed when the Sobre panel mounts

  const banner = document.createElement("div");
  banner.className = "update-banner glass";
  banner.hidden = true;
  banner.setAttribute("role", "status");
  const bannerText = document.createElement("span");
  const bannerBtn = document.createElement("button");
  bannerBtn.type = "button";
  bannerBtn.textContent = t.updater.restart;
  const bannerClose = document.createElement("button");
  bannerClose.type = "button";
  bannerClose.className = "update-x";
  bannerClose.setAttribute("aria-label", t.updater.later);
  bannerClose.dataset.tip = t.updater.later;
  bannerClose.innerHTML = '<svg><use href="#w-close"/></svg>';
  bannerClose.addEventListener("click", () => {
    dismissed = pending?.version ?? null;
    banner.hidden = true;
  });
  banner.append(bannerText, bannerBtn, bannerClose);
  document.body.append(banner);

  const listeners = new Set();
  const emit = (msg) => {
    notice = msg;
    listeners.forEach((f) => f(msg));
  };

  const configured = () => T.core.invoke("updater_configured").catch(() => false);

  async function check({ silent } = {}) {
    if (busy) return;
    if (!(await configured())) {
      if (!silent) emit(NOT_CONFIGURED);
      return;
    }
    try {
      if (!silent) emit(t.updater.checking);
      pending = await T.updater.check();
      if (pending) {
        bannerText.textContent = t.updater.available({ version: pending.version });
        // A manual check always shows it; the timer respects a close.
        if (!silent || pending.version !== dismissed) banner.hidden = false;
        emit(`${t.updater.available({ version: pending.version })}.`);
      } else if (!silent) emit(t.updater.latest);
    } catch (e) {
      if (!silent) emit(t.updater.checkFailed);
      console.warn("updater:", e);
    }
  }

  async function install() {
    if (!pending || busy) return;
    busy = true;
    bannerBtn.disabled = true;
    // Closing would only hide it: the download goes on and the app restarts out of nowhere.
    bannerClose.hidden = true;
    let total = 0, done = 0;
    try {
      await pending.downloadAndInstall((ev) => {
        if (ev.event === "Started") total = ev.data.contentLength || 0;
        else if (ev.event === "Progress") {
          done += ev.data.chunkLength;
          bannerText.textContent = `${t.updater.downloading}${total ? ` ${Math.round((done / total) * 100)}%` : ""}`;
        } else if (ev.event === "Finished") bannerText.textContent = t.updater.installing;
      });
      bannerText.textContent = t.updater.restarting;
      await T.process.relaunch();
    } catch (e) {
      console.warn("updater:", e);
      busy = false;
      bannerBtn.disabled = false;
      bannerClose.hidden = false;
      bannerText.textContent = t.updater.failed;
      emit(t.updater.installFailed);
    }
  }
  bannerBtn.addEventListener("click", install);

  // Sobre panel: the settings screen calls facetUpdater.mount(el) to get the button and status line.
  function mount(el) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = t.updater.check;
    const out = document.createElement("span");
    out.setAttribute("role", "status");
    el.append(btn, out);
    btn.addEventListener("click", () => check());
    const show = (m) => { out.textContent = m || ""; };
    listeners.add(show);
    show(notice);
    configured().then((ok) => { if (!ok) show(NOT_CONFIGURED); });
  }
  window.facetUpdater = { check, mount };

  // A few seconds after launch so it never competes with startup. Panes (iframes) skip it: the
  // main window already shows the banner.
  if (window.top === window) {
    setTimeout(() => check({ silent: true }), 5000);
    setInterval(() => { if (!busy) check({ silent: true }); }, RECHECK);
  }
})();
