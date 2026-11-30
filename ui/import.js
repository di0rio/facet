// Settings > Import chats: conversations the user had in Claude Code or Codex come into the
// history (src/import.rs). They continue in their original folder, where they left off.
// Uses globals from app.js and agents.js.
"use strict";

(() => {
  const card = $("#import-card");
  if (!card) return;
  const state = { agent: "claude", list: null, picked: new Set(), loading: false, q: "" };

  const folder = (p) => (p ? p.split(/[\\/]/).filter(Boolean).pop() : t.importer.noFolder);
  const day = (ms) => new Date(ms).toLocaleDateString(LOCALE_TAG, { day: "numeric", month: "short", year: "numeric" });

  async function load() {
    state.loading = true;
    state.list = null;
    state.picked.clear();
    render();
    try {
      state.list = await invoke("import_list", { agent: state.agent });
    } catch (e) {
      state.list = [];
      toast(String(e));
    }
    state.loading = false;
    render();
  }

  async function run(btn) {
    const sessions = [...state.picked];
    if (!sessions.length) return;
    btn.setAttribute("aria-disabled", "true");
    btn.textContent = t.importer.importing;
    try {
      const n = await invoke("import_run", { agent: state.agent, sessions });
      toast(t.importer.done({ n }));
      await load();
    } catch (e) {
      toast(String(e));
      render();
    }
  }

  function render() {
    const head = el("div", "s-row imp-head");
    const tabs = el("div", "mini-tabs");
    tabs.setAttribute("role", "tablist");
    for (const [id, name] of [["claude", "Claude Code"], ["codex", "Codex"]]) {
      const b = el("button", "", name);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(state.agent === id));
      b.addEventListener("click", () => {
        if (state.agent === id) return;
        state.agent = id;
        if (state.list) load();
        else render();
      });
      tabs.append(b);
    }
    head.append(tabs, button(state.list ? t.importer.refresh : t.importer.find, load, { cls: "sm", disabled: state.loading }));
    const kids = [head];

    if (state.loading) kids.push(el("p", "s-row imp-empty", t.importer.searching));
    else if (state.list && !state.list.length) kids.push(el("p", "s-row imp-empty", t.importer.none));
    else if (state.list) {
      const search = el("input", "imp-q");
      search.type = "text";
      search.placeholder = t.importer.filter;
      search.setAttribute("aria-label", t.importer.filter);
      search.value = state.q;
      search.addEventListener("input", () => {
        state.q = search.value;
        drawRows();
      });
      const rows = el("div", "imp-list");
      const foot = el("div", "s-row imp-foot");
      const count = el("span", "s-sub");
      const go = button("", run, { cls: "sm primary" });
      const all = el("button", "btn sm link", t.importer.selectAll);
      all.type = "button";
      const shown = () => state.list.filter((c) => !state.q || `${c.title} ${c.cwd ?? ""}`.toLowerCase().includes(state.q.toLowerCase()));
      const sync = () => {
        const n = state.picked.size;
        count.textContent = t.importer.selected({ n });
        go.textContent = t.importer.import({ n });
        go.setAttribute("aria-disabled", String(!n));
      };
      all.addEventListener("click", () => {
        const open = shown().filter((c) => !c.imported);
        const every = open.every((c) => state.picked.has(c.session));
        for (const c of open) every ? state.picked.delete(c.session) : state.picked.add(c.session);
        drawRows();
      });
      function drawRows() {
        rows.replaceChildren(...shown().map((c) => {
          const row = el("label", "imp-row");
          const box = el("input");
          box.type = "checkbox";
          box.disabled = c.imported;
          box.checked = c.imported || state.picked.has(c.session);
          box.addEventListener("change", () => {
            box.checked ? state.picked.add(c.session) : state.picked.delete(c.session);
            sync();
          });
          const text = el("span", "imp-text");
          text.append(el("span", "imp-title", c.title), el("span", "imp-meta", `${folder(c.cwd)} · ${day(c.updated)}`));
          if (c.cwd) text.lastChild.dataset.tip = c.cwd;
          row.append(box, text);
          if (c.imported) row.append(el("span", "pill", t.importer.inFacet));
          return row;
        }));
        sync();
      }
      foot.append(count, el("span", "imp-actions"));
      foot.lastChild.append(all, go);
      drawRows();
      kids.push(search, rows, foot);
    }
    card.replaceChildren(...kids);
  }

  render();
})();
