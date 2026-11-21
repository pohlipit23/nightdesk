// The frozen hall of the Hall_Stage (R07.5.1, R07.5.9): a presentational copy of the hall the guest opened a door
// of, built from the held run (never a live results scene), laid over the page where the hall stood. It is
// `aria-hidden` and `inert`, issues no request, plays no cue and holds no focus; the only effects it has are
// the move's cap and one listener for a resize, which cuts the move (its place no longer fits the window). The hall plays the camera move itself (hall.css) because it is mounted with a door open and
// a direction; the copy ends when the last animation does or at WALK_IN_MAX_MS.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useFrightView } from "../../theme/fright";
import { WALK_IN_MAX_MS } from "../property/walk-timing";
import { Hall } from "./hall";
import { HallCameraContext, HallFrozenLayoutContext } from "./hall-camera";
import type { CameraDirection, FrozenLayout } from "./hall-camera";
import { hallBoxFits, peekHallBox } from "./hall-box";
import { statusLine } from "./hotel-text";
import type { HeldRun } from "./types";
import "./hall-stage.css";

export interface HeldHallPreviewProps {
  held: HeldRun;
  /** The room's hotel: with the held run's key it names the entry whose remembered place the copy takes. */
  propertyId: string;
  /** Nights of the stay, for the wall tallies (the hall draws them). */
  nights: number;
  direction: CameraDirection;
  /** Called once when the move has ended, whichever way it ended. */
  onDone(): void;
}

const noop = () => undefined;
const noopAsync = () => Promise.resolve();

export default function HeldHallPreview({ held, propertyId, nights, direction, onDone }: HeldHallPreviewProps) {
  const { motion } = useFrightView();
  // Where the live hall stood when this entry's door was opened; read once, as the copy mounts. A place measured in
  // another window size is not where the hall is now: the copy then fills the window, as with no place at all.
  const box = useMemo(() => {
    const remembered = peekHallBox({ key: held.key, propertyId });
    return remembered !== null && hallBoxFits(remembered) ? remembered : null;
  }, [held.key, propertyId]);
  const ended = useRef(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  const finish = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    done.current();
  }, []);

  // The move's own cap (R07.5.4), and a cut if motion is turned down in the middle of it.
  useEffect(() => {
    const id = window.setTimeout(finish, WALK_IN_MAX_MS);
    return () => window.clearTimeout(id);
  }, [finish]);
  // The copy's own fade is the last animation of the move. The hall's parts end theirs too, and their events rise
  // to here, so only the copy's own end counts. A native listener: it does not depend on the browser's event name.
  const copy = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = copy.current;
    if (el === null) return;
    const onEnd = (event: Event) => {
      if (event.target === el) finish();
    };
    el.addEventListener("animationend", onEnd);
    return () => el.removeEventListener("animationend", onEnd);
  }, [finish]);
  useEffect(() => {
    if (motion === "reduced") finish();
  }, [motion, finish]);
  // The window changed size or turned while the copy is up (a rotation, a resize): the place it was measured in is
  // not where the live hall is now, and on the way back the copy would jump to the new hall's place when it goes.
  // So the move is cut: it ends at once and the copy is not drawn any more.
  const [dropped, setDropped] = useState(false);
  useEffect(() => {
    if (box === null) return;
    const onResize = () => {
      if (hallBoxFits(box)) return;
      setDropped(true);
      finish();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [box, finish]);

  const hotels = useMemo(() => held.run.hotels.slice(0, held.shown), [held]);
  const current = held.currentDoor;
  const hotel = hotels[current];
  // The tilt and the track's lag are the live hall's at the start of the move in. On the way back the move ends
  // where the restored hall begins (no tilt, a settled track), so the copy carries neither.
  const frame =
    box === null
      ? undefined
      : ({
          "--box-top": `${box.top}px`,
          "--box-left": `${box.left}px`,
          "--box-width": `${box.width}px`,
          "--box-height": `${box.height}px`,
          ...(direction === "in"
            ? { "--hall-tilt-x": box.tiltX, "--hall-tilt-y": box.tiltY, "--hall-track-lag": `${box.trackLag}px` }
            : {}),
        } as CSSProperties);
  // The way in lays the hall out as the live one stood (its waiting slots, its creep); the way back is drawn as
  // the restored hall will be, from the held run.
  const layout = useMemo<FrozenLayout | null>(
    () => (box === null || direction !== "in" ? null : { waiting: box.waiting, creep: box.creep }),
    [box, direction],
  );

  if (dropped || typeof document === "undefined" || hotel === undefined) return null;
  return createPortal(
    <div ref={copy} data-slot="held-hall" data-direction={direction} data-boxed={box === null ? undefined : ""} aria-hidden="true" inert>
      <div data-part="frame" style={frame}>
        <HallCameraContext.Provider value={direction}>
          <HallFrozenLayoutContext.Provider value={layout}>
            <Hall
              hotels={hotels}
              lit={Math.min(held.run.lit, hotels.length)}
              current={current}
              status="stopped"
              statusLine={statusLine(current, hotels.length, hotel)}
              listFocused={false}
              opened={current}
              cut
              progress={held.run.progress}
              searchKey={held.key}
              nights={nights}
              canShowMore={false}
              onShowMore={noopAsync}
              onWalkTo={noop}
              onOpen={noop}
            />
          </HallFrozenLayoutContext.Provider>
        </HallCameraContext.Provider>
      </div>
    </div>,
    document.body,
  );
}
