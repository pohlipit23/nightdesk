import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

vi.stubGlobal("__TURNSTILE_SITE_KEY__", "1x00000000000000000000AA");
vi.stubGlobal("__APP_VERSION__", "test");

afterEach(() => cleanup());
