// The composer's popovers (model, project, usage): Base UI places them, moves the focus in and
// back to the trigger, and closes them on Esc, on an outside click and when Tab leaves.
import { Popover } from "@base-ui/react/popover";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { cx } from "../../lib/format";
import { usePaneLook } from "../Pane";

export function Pop(props: {
  paneKey: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  trigger: ReactElement;
  label: string;
  className: string;
  align: "start" | "end";
  anchor?: ComponentProps<typeof Popover.Positioner>["anchor"];
  popup?: Pick<ComponentProps<typeof Popover.Popup>, "ref" | "initialFocus" | "finalFocus">;
  children: ReactNode;
}) {
  // Drawn at the end of the page, outside its pane: it takes the pane's colours along.
  const look = usePaneLook(props.paneKey);
  return (
    <Popover.Root open={props.open} onOpenChange={props.setOpen}>
      <Popover.Trigger render={props.trigger} />
      <Popover.Portal keepMounted>
        <Popover.Positioner
          className="bu-pos"
          data-agent={look}
          side="top"
          align={props.align}
          sideOffset={10}
          anchor={props.anchor}
          // Short of height it scrolls; it does not go and stand beside its button.
          collisionAvoidance={{ fallbackAxisSide: "none" }}
        >
          <Popover.Popup className={cx("menu glass", props.className)} aria-label={props.label} {...props.popup}>
            {props.children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
