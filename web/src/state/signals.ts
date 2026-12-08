// One-off nudges from the chat logic to the components that act on them: focus the message box,
// flash the composer's rim, open the folder picker. Not state: nothing is kept after it fires.
// `key` is the pane (-1: the whole window).
import { useEffect, useRef } from "react";

type Handler = (arg?: unknown) => void;
const handlers = new Map<string, Set<Handler>>();

export function signal(key: number, name: string, arg?: unknown) {
  for (const h of handlers.get(`${key}:${name}`) ?? []) h(arg);
}

export function onSignal(key: number, name: string, h: Handler) {
  const k = `${key}:${name}`;
  let set = handlers.get(k);
  if (!set) {
    set = new Set();
    handlers.set(k, set);
  }
  set.add(h);
  return () => {
    set.delete(h);
  };
}

/** Subscribes for the component's life; the latest `h` always runs. */
export function useSignal(key: number, name: string, h: Handler) {
  const ref = useRef(h);
  ref.current = h;
  useEffect(() => onSignal(key, name, (a) => ref.current(a)), [key, name]);
}
