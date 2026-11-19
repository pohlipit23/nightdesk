import { useEffect } from "react";

export function useRouteAnnouncer(pageName: string): void {
  useEffect(() => {
    document.title = `${pageName} - Night Desk`;
    document.querySelector<HTMLElement>("h1")?.focus();
  }, [pageName]);
}
