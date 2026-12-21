// Settings controls on Base UI: the select opens the app's glass menu instead of the toolkit's
// own list (GTK on Linux), and the switch is the prism toggle.
import { Select as BaseSelect } from "@base-ui/react/select";
import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { useState } from "react";
import { prefs } from "../../lib/storage";
import { Icon } from "../Icon";

export type Choice = { value: string; label: string };

export function Select({
  value,
  choices,
  label,
  onChange,
  disabled,
  align = "end",
}: {
  value: string;
  choices: Choice[];
  label: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  /** Which edge the list shares with its button: `start` for one on the left of its row. */
  align?: "start" | "end";
}) {
  return (
    <BaseSelect.Root
      items={choices}
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        if (typeof v === "string" && v !== value) onChange(v);
      }}
    >
      <BaseSelect.Trigger className="fsel" aria-label={label}>
        <BaseSelect.Value className="fsel-label" />
        <Icon id="i-chevron" className="chev" />
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        {/* Below the trigger; above it when the window has no room below. */}
        <BaseSelect.Positioner
          className="bu-pos"
          side="bottom"
          align={align}
          sideOffset={6}
          alignItemWithTrigger={false}
        >
          <BaseSelect.Popup className="menu glass fsel-menu">
            <BaseSelect.List>
              {choices.map((c) => (
                <BaseSelect.Item key={c.value} value={c.value} className="menu-item">
                  <BaseSelect.ItemText>{c.label}</BaseSelect.ItemText>
                  <BaseSelect.ItemIndicator className="tick-wrap" keepMounted>
                    <Icon id="i-check" className="tick" />
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}

/** A switch that persists to `facet.<key>`; `def` is the state before the user touches it. */
export function PrefSwitch({
  pref,
  label,
  def = "on",
  onChange,
  disabled,
  checked: forced,
}: {
  pref: string;
  label: string;
  def?: "on" | "off";
  onChange?: (on: boolean) => void;
  disabled?: boolean;
  checked?: boolean;
}) {
  const [on, setOn] = useState(() => (prefs.get(`facet.${pref}`) ?? def) !== "off");
  return (
    <BaseSwitch.Root
      className="switch"
      aria-label={label}
      checked={forced ?? on}
      disabled={disabled}
      onCheckedChange={(v) => {
        prefs.set(`facet.${pref}`, v ? "on" : "off");
        setOn(v);
        onChange?.(v);
      }}
    />
  );
}
