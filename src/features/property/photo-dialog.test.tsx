import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({ view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { photoCopy } from "./copy";
import { PhotoDialog, returnTarget } from "./photo-dialog";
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
  { presentation: "full", scenery: "changing", motion: "full" },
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

  it("returns focus to the opener it was given, even when the press did not focus it", async () => {
    function Unfocused() {
      const [open, setOpen] = useState<Photo | null>(null);
      const [opener, setOpener] = useState<HTMLElement | null>(null);
      return (
        <>
          <button type="button" ref={setOpener}>
            {photoCopy.fullSize}
          </button>
          <button type="button" onClick={() => setOpen(photo)}>
            Elsewhere
          </button>
          <PhotoDialog photo={open} opener={opener} onClose={() => setOpen(null)} />
        </>
      );
    }
    render(<Unfocused />);
    await userEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: photoCopy.fullSize })).toHaveFocus();
  });

  it("falls back to the viewer rendition, then to a neutral box, when the large one fails", async () => {
    render(<PhotoDialog photo={photo} onClose={() => undefined} />);
    const dialog = await screen.findByRole("dialog");
    fireEvent.error(dialog.querySelector("img")!);
    expect(dialog.querySelector("img")).toHaveAttribute("src", photo.src);
    fireEvent.error(dialog.querySelector("img")!);
    expect(dialog.querySelector("img")).toBeNull();
    expect(dialog.querySelector('[data-part="full-empty"]')).toBeInTheDocument();
    expect(screen.getByRole("button", { name: photoCopy.close })).toBeInTheDocument();
  });

  it("sends focus to the page heading when the opener has gone", () => {
    document.body.innerHTML = '<article data-slot="room-door"><h1 tabindex="-1">Hotel</h1><div inert><button>x</button></div></article>';
    const gone = document.createElement("button");
    expect(returnTarget(gone)).toBe(document.querySelector("h1"));
    expect(returnTarget(document.querySelector("[inert] button"))).toBe(document.querySelector("h1"));
    const live = document.body.appendChild(document.createElement("button"));
    expect(returnTarget(live)).toBe(live);
    document.body.innerHTML = "";
  });

  it("renders nothing while no photograph is chosen", () => {
    render(<PhotoDialog photo={null} onClose={() => undefined} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
