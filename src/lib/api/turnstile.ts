import { SESSION_ACTION } from "../../../shared/turnstile";
interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
      appearance?: "always" | "execute" | "interaction-only";
      retry?: "auto" | "never";
    },
  ): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptPromise: Promise<TurnstileApi> | null = null;

function loadScript(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const el = document.createElement("script");
    el.src = SCRIPT_SRC;
    el.async = true;
    el.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile_missing")));
    el.onerror = () => {
      scriptPromise = null;
      reject(new Error("turnstile_blocked"));
    };
    document.head.appendChild(el);
  });
  return scriptPromise;
}

export async function getTurnstileToken(siteKey: string): Promise<string> {
  const api = await loadScript();
  return new Promise<string>((resolve, reject) => {
    const container = document.createElement("div");
    container.setAttribute("data-slot", "turnstile");
    document.body.appendChild(container);
    const cleanup = (id: string) => {
      api.remove(id);
      container.remove();
    };
    const widgetId = api.render(container, {
      sitekey: siteKey,
      action: SESSION_ACTION,
      appearance: "interaction-only",
      // The error callback removes the widget, so Turnstile's own auto-retry would throw "Nothing to reset".
      retry: "never",
      callback: (token) => {
        cleanup(widgetId);
        resolve(token);
      },
      "error-callback": () => {
        cleanup(widgetId);
        reject(new Error("turnstile_failed"));
      },
      "expired-callback": () => {
        cleanup(widgetId);
        reject(new Error("turnstile_expired"));
      },
    });
  });
}

