// xterm and its addons in a chunk of their own: a third of the app's code, for a panel that most
// launches never open. Only terminals.ts loads it.
export { CanvasAddon } from "@xterm/addon-canvas";
export { FitAddon } from "@xterm/addon-fit";
export { Terminal } from "@xterm/xterm";
