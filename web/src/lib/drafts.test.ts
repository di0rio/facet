import { expect, test } from "bun:test";

const store = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, v),
  removeItem: (k: string) => store.delete(k),
};
const { saveDrafts, savedDraft } = await import("./drafts");

test("a draft is saved per conversation and cleared when sent", () => {
  saveDrafts({ 0: { draft: "oi", openId: "a" } }, { 0: { draft: "", openId: "a" } });
  expect(savedDraft("a")).toBe("oi");
  // Opening another conversation restores its draft: that must not overwrite either one.
  saveDrafts({ 0: { draft: "", openId: "b" } }, { 0: { draft: "oi", openId: "a" } });
  expect(savedDraft("a")).toBe("oi");
  expect(savedDraft("b")).toBe("");
  // Sent: the composer empties and the saved draft goes.
  saveDrafts({ 0: { draft: "", openId: "a" } }, { 0: { draft: "oi", openId: "a" } });
  expect(store.has("facet.draft.a")).toBe(false);
  saveDrafts({ 1: { draft: "novo", openId: null } }, { 1: { draft: "", openId: null } });
  expect(savedDraft(null)).toBe("novo");
});
