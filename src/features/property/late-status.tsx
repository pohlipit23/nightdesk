// A polite live region that is on the page before its words are. Screen readers announce what changes in a
// live region that is already there, and generally not what a region holds when it first appears, so a region
// that mounts with its message (the door's first "Checking the rooms", or an outcome on a door that has just
// changed its layout) mounts empty and takes its words one commit later. Once mounted, its words change as
// they come, and each change is announced.
import { useEffect, useState } from "react";
import type { ComponentPropsWithoutRef } from "react";

export type LateStatusProps = Omit<ComponentPropsWithoutRef<"div">, "role">;

export function LateStatus({ children, ...rest }: LateStatusProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the second commit is the point: the region is in the DOM empty first, and its words arrive as a change a screen reader announces.
    setMounted(true);
  }, []);
  return (
    <div role="status" {...rest}>
      {mounted ? children : null}
    </div>
  );
}

export default LateStatus;
