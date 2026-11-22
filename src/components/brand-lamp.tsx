import { setFrightLevel, useFrightLevel } from "../theme/fright";
import "./brand-lamp.css";

export const LAMP_NAME_LIGHTS_ON = "Lights on, plain list, no motion";
export const LAMP_NAME_LIGHTS_OFF = "Lights off, the hall";

/**
 * The brand, and the one control that moves the fright level: a lamp on the dot of the i in "Night Desk".
 *
 * The i is a dotless i (U+0131) and a real button sits over where its dot goes, so the control hides in plain
 * sight and stays first-class for the keyboard and for a screen reader. The button's name says what it will
 * do: "Lights on, plain list, no motion" while the hall is showing, "Lights off, the hall" while the list is. Lights On
 * is the documented way to stop the motion, since the OS reduced-motion setting is ignored (owner ruling, 2026-11-22). The name
 * already says the next action, so there is no aria-pressed: a toggle state beside it would make a reader say
 * "Lights off, the hall, pressed". The dot is lit by data-on, a styling hook only. The plain letters are
 * aria-hidden and a visually hidden "Night Desk" stands in for them, because a reader would otherwise say
 * "N, dotless i, ght".
 */
export default function BrandLamp() {
  const lightsOn = useFrightLevel() === "lights-on";
  return (
    <span data-part="brand">
      <span data-part="brand-plain">Night Desk</span>
      <span aria-hidden="true">N</span>
      <span data-part="brand-i">
        <span aria-hidden="true">{"ı"}</span>
        <button
          type="button"
          data-slot="brand-lamp"
          data-on={lightsOn ? "" : undefined}
          aria-label={lightsOn ? LAMP_NAME_LIGHTS_OFF : LAMP_NAME_LIGHTS_ON}
          onClick={() => setFrightLevel(lightsOn ? "witching-hour" : "lights-on")}
        />
      </span>
      <span aria-hidden="true">ght Desk</span>
    </span>
  );
}