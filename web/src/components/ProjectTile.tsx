// A project's face: the icon its own repository ships, or the start of its name.
import { useEffect, useState } from "react";
import { invoke } from "../lib/api";
import { initials } from "../lib/convs";
import { baseName, cx } from "../lib/format";

// Asked once per folder and run: an icon does not change while the app is open.
const asked = new Map<string, Promise<string | null>>();
const found = new Map<string, string | null>();
function iconOf(dir: string) {
  let p = asked.get(dir);
  if (!p) {
    p = invoke<string | null>("project_icon", { dir }).then(
      (src) => {
        found.set(dir, src);
        return src;
      },
      () => {
        asked.delete(dir); // not trusted yet: asked again by the next tile
        return null;
      },
    );
    asked.set(dir, p);
  }
  return p;
}

export function ProjectTile({ dir, small }: { dir: string; small?: boolean }) {
  const [src, setSrc] = useState(() => found.get(dir) ?? null);
  useEffect(() => {
    let live = true;
    setSrc(found.get(dir) ?? null);
    iconOf(dir).then((s) => live && setSrc(s));
    return () => {
      live = false;
    };
  }, [dir]);
  return (
    <span className={cx("tile", small && "small")} aria-hidden="true">
      {src ? <img src={src} alt="" draggable={false} onError={() => setSrc(null)} /> : initials(baseName(dir))}
    </span>
  );
}
