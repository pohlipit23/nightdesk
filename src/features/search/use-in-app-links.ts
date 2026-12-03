// The links inside a destination article are plain markup (the static page's string), so the router does not see
// them. A plain left click on one of our own paths is handed to the router instead of reloading the app.
import { useEffect } from "react";
import type { RefObject } from "react";
import { useNavigate } from "react-router";
import { inAppPath } from "./destination-search";

export function useInAppLinks(ref: RefObject<HTMLElement | null>): void {
  const navigate = useNavigate();
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const onClick = (event: MouseEvent) => {
      const path = inAppPath(event);
      if (path === null) return;
      event.preventDefault();
      void navigate(path);
    };
    root.addEventListener("click", onClick);
    return () => root.removeEventListener("click", onClick);
  }, [ref, navigate]);
}
