import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({ view: { presentation: "full", scenery: "still", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { photoCopy } from "./copy";
import { PhotoDialog } from "./photo-dialog";
import type { Photo } from "./types";

const photo: Photo = {
  id: "a",
  src: "https://img.test/a-md.jpg",
  fullSrc: "https://img.test/a-lg.jpg",
  thumbSrc: "https://img.test/a-sm.jpg",
  alt: "The house from the street",
  caption: "The house from the street",
};

function Opener() {
  const [open, setOpen] = useState<Photo | null>(null);
  return (
    <>
      <button type="button" onClick={() => setOpen(photo)}>
        {photoCopy.fullSize}
      </button>
      <PhotoDialog photo={open} onClose={() => setOpen(null)} />
    </>
  );
}

const views: FrightView[] = [
  { presentation: "full", scenery: "changing", motion: "full" },
  { presentation: "full", scenery: "still", motion: "full" },
  { presentation: "plain", scenery: "none", motion: "reduced" },
];

beforeEach(() => {
  vi.useRealTimers();
});

describe("PhotoDialog", () => {
  it("shows the whole photograph at its large size, titled by its caption", async () => {
    render(<Opener />);
    await userEvent.click(screen.getByRole("button", { name: photoCopy.fullSize }));
    const dialog = await screen.findByRole("dialog", { name: "The house from the street" });
    const img = dialog.querySelector("img")!;
    expect(img).toHaveAttribute("src", photo.fullSrc);
    expect(img).toHaveAttribute("alt", photo.alt);
  });

  it("closes on Escape and returns focus to the opener", async () => {
    render(<Opener />);
    const opener = screen.getByRole("button", { name: photoCopy.fullSize });
    await userEvent.click(opener);
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it("closes on Close and returns focus to the opener", async () => {
    render(<Opener />);
    const opener = screen.getByRole("button", { name: photoCopy.fullSize });
    await userEvent.click(opener);
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: photoCopy.close }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it.each(views)("never grades, masks or draws over the photograph (%o)", async (view) => {
    state.view = view;
    render(<PhotoDialog photo={photo} onClose={() => undefined} />);
    const dialog = await screen.findByRole("dialog");
    const img = dialog.querySelector("img")!;
    expect(img.getAttribute("style")).toBeNull();
    expect(dialog.querySelector("clipPath, [data-part='edge'], [data-frame]")).toBeNull();
    expect(img.closest('[data-frame="gashes"]')).toBeNull();
    // The photograph sits alone in its box.
    expect(img.parentElement?.children).toHaveLength(1);
  });

  it("renders nothing while no photograph is chosen", () => {
    render(<PhotoDialog photo={null} onClose={() => undefined} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
