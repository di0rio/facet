// The project folder a chat works in, and the one the sidebar is showing (`scope`).
import { invoke } from "../lib/api";
import { prefs } from "../lib/storage";
import { addNotice, newChat } from "./actions";
import { type Project, recents, setPane } from "./panes";
import { ensureTrust } from "./trust";
import { setCollapsed, ui } from "./ui";

const MAX_PROJECTS = 8;
export function remember(p: Project) {
  prefs.set(
    "facet.projects",
    JSON.stringify([p, ...recents().filter((r) => r.path !== p.path)].slice(0, MAX_PROJECTS)),
  );
}

/** The folder at `path` once the user trusts it, or null; a folder that is gone says so in the pane. */
export async function folder(paneKey: number, path: string): Promise<Project | null> {
  try {
    const info = await invoke<Project>("project_info", { path });
    if (!(await ensureTrust(info.path))) return null;
    remember(info);
    return info;
  } catch (e) {
    prefs.set("facet.projects", JSON.stringify(recents().filter((r) => r.path !== path)));
    addNotice(paneKey, String(e));
    return null;
  }
}

/** The system's folder picker. */
export async function pickFolder(paneKey: number): Promise<Project | null> {
  try {
    const info = await invoke<Project | null>("project_pick");
    return info && (await folder(paneKey, info.path));
  } catch (e) {
    addNotice(paneKey, String(e));
    return null;
  }
}

/** Shows one project in the sidebar, or every chat (null). */
export function setScope(scope: string | null) {
  prefs.set("facet.scope", scope ?? "");
  ui.setState({ scope });
}

export function startIn(paneKey: number, project: Project) {
  newChat(paneKey);
  setPane(paneKey, { mode: "code", project, dir: project.path });
}

/** "New chat": in the project the sidebar is showing, when it is showing one. */
export async function startChat(paneKey: number) {
  const { scope } = ui.getState();
  if (!scope) return newChat(paneKey);
  const project = await folder(paneKey, scope);
  if (project) return startIn(paneKey, project);
  // The folder is gone or not trusted: a plain chat, not a button that does nothing.
  setScope(null);
  newChat(paneKey);
}

/** The rail's "+": a folder never used here opens on a new chat in it. */
export async function addProject(paneKey: number) {
  const project = await pickFolder(paneKey);
  if (!project) return;
  setScope(project.path);
  setCollapsed(false);
  startIn(paneKey, project);
}
