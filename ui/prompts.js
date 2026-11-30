// Settings > "Prompts salvos": text the user keeps to drop into the message box (src/store.rs
// holds it). Using one is in app.js (the "/" menu and the composer button). Nothing here reaches
// a model until the user sends the message the text ended up in.
"use strict";

const promptRows = $("#prompt-rows");
let promptEditing = null; // id being edited, "new", or null

function promptEditor(p) {
  const box = make("div", "prompt-edit");
  const name = make("input");
  name.type = "text";
  name.value = p?.name ?? "";
  name.maxLength = 60;
  name.placeholder = "Nome";
  name.setAttribute("aria-label", "Nome do prompt");
  const body = make("textarea");
  body.rows = 4;
  body.value = p?.body ?? "";
  body.placeholder = "Texto que vai para a caixa de mensagem";
  body.setAttribute("aria-label", "Texto do prompt");
  const bar = make("div", "prompt-edit-bar");
  const err = make("span", "prompt-err");
  const cancel = make("button", "btn sm", "Cancelar");
  const save = make("button", "btn sm primary", "Salvar");
  cancel.type = save.type = "button";
  cancel.addEventListener("click", () => { promptEditing = null; renderPrompts(); });
  save.addEventListener("click", async () => {
    try {
      await invoke("prompt_save", { id: p?.id ?? null, name: name.value, body: body.value });
    } catch (e) {
      err.textContent = String(e);
      return;
    }
    promptEditing = null;
    await loadPrompts();
    renderPrompts();
  });
  bar.append(err, cancel, save);
  box.append(name, body, bar);
  queueMicrotask(() => name.focus());
  return box;
}

function promptRow(p) {
  const wrap = make("div", "prompt-item");
  const row = make("div", "s-row");
  const text = make("div", "prompt-text");
  text.append(make("div", "s-name", p.name), make("div", "s-sub prompt-snippet", p.body));
  const acts = make("div", "prompt-acts");
  const edit = make("button", "btn sm", "Editar");
  const del = make("button", "btn sm", "Apagar");
  edit.type = del.type = "button";
  edit.addEventListener("click", () => { promptEditing = p.id; renderPrompts(); });
  // Two clicks, so a stray one does not delete it; the second has to come within 3 seconds.
  let armed = 0;
  del.addEventListener("click", async () => {
    if (!armed) {
      del.textContent = "Apagar mesmo?";
      armed = setTimeout(() => { armed = 0; del.textContent = "Apagar"; }, 3000);
      return;
    }
    clearTimeout(armed);
    try { await invoke("prompt_delete", { id: p.id }); } catch (e) { toast(String(e)); }
    await loadPrompts();
    renderPrompts();
  });
  acts.append(edit, del);
  row.append(text, acts);
  wrap.append(row);
  if (promptEditing === p.id) wrap.append(promptEditor(p));
  return wrap;
}

async function renderPrompts() {
  const rows = promptList.map(promptRow);
  if (!rows.length && promptEditing !== "new") rows.push(make("div", "s-row prompt-empty", "Nenhum prompt salvo."));
  const add = make("div", "prompt-item");
  if (promptEditing === "new") add.append(promptEditor(null));
  else {
    const b = make("button", "btn sm", "Novo prompt");
    b.type = "button";
    b.addEventListener("click", () => { promptEditing = "new"; renderPrompts(); });
    const row = make("div", "s-row");
    row.append(b);
    add.append(row);
  }
  promptRows.replaceChildren(...rows, add);
}

loadPrompts().then(renderPrompts);
