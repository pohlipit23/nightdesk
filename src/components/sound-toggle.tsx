import { Toggle } from "@ui-sdk/react/toggle";
import { useId } from "react";
import { useSound } from "../sound/use-sound";
import "./header-controls.css";

export const SILENT_AT_LIGHTS_ON = "Silent at Lights On. The dot on the i in Night Desk turns the lights off.";
export const SOUND_UNAVAILABLE = "Sound unavailable";

export default function SoundToggle() {
  const { pressed, silentHere, status, toggle } = useSound();
  const noteId = useId();
  const note = status === "unavailable" ? SOUND_UNAVAILABLE : silentHere ? SILENT_AT_LIGHTS_ON : null;
  return (
    <>
      <Toggle
        aria-label="Sound"
        pressed={pressed}
        onPressedChange={() => toggle()}
        disabled={note !== null}
        focusableWhenDisabled
        aria-describedby={note ? noteId : undefined}
      >
        Sound
      </Toggle>
      {/* Always mounted, so a change of status is announced; the note itself is only there when there is one. */}
      <span data-part="sound-live" role="status">
        {note ? (
          <span id={noteId} data-slot="sound-note">
            {note}
          </span>
        ) : null}
      </span>
    </>
  );
}
