import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({ view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { fullSizeOf, mosaicOf } from "./copy";
import { MOSAIC_MAX } from "./mosaic-layout";
import { PhotoMosaic } from "./photo-mosaic";
import type { Photo } from "./types";

const FULL: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const PLAIN: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };

const photo = (n: number): Photo => ({
  id: `p${n}`,
  src: `https://img.test/${n}-md.jpg`,
  fullSrc: `https://img.test/${n}-lg.jpg`,
  thumbSrc: `https://img.test/${n}-sm.jpg`,
  alt: "",
  // Every second photograph has a caption, so both kinds of alt text are covered.
  caption: n % 2 === 1 ? `Caption ${n}` : null,
});
const photos = (count: number): Photo[] => Array.from({ length: count }, (_, i) => photo(i + 1));

beforeEach(() => {
  state.view = FULL;
});

function mosaic(count: number, props: Partial<Parameters<typeof PhotoMosaic>[0]> = {}) {
  return render(<PhotoMosaic name="Alder Quay Hotel" photos={photos(count)} onFailed={() => undefined} onFullSize={() => undefined} {...props} />);
}

const tiles = () => [...document.querySelectorAll<HTMLElement>('[data-part="tile"]')];

describe("PhotoMosaic", () => {
  it("draws nothing for no photographs", () => {
    const { container } = mosaic(0);
    expect(container).toBeEmptyDOMElement();
  });

  it("is a group named for the hotel", () => {
    mosaic(5);
    expect(screen.getByRole("group", { name: mosaicOf("Alder Quay Hotel") })).toBeInTheDocument();
    expect(mosaicOf("Alder Quay Hotel")).toBe("Photographs of Alder Quay Hotel");
  });

  for (const [count, shown] of [
    [1, 1],
    [3, 3],
    [5, 5],
    [7, 7],
    [10, MOSAIC_MAX],
  ] as const) {
    it(`shows ${shown} tiles for ${count} photographs, one large, in the first slots, each with a photograph`, () => {
      mosaic(count);
      expect(document.querySelector('[data-slot="photo-mosaic"]')).toHaveAttribute("data-count", String(shown));
      expect(tiles()).toHaveLength(shown);
      expect(tiles().map((t) => t.dataset.area)).toEqual(["a", "b", "c", "d", "e", "f", "g"].slice(0, shown));
      expect(tiles().filter((t) => t.dataset.hero === "true")).toEqual([tiles()[0]]);
      // No frame without a photograph in it.
      for (const tile of tiles()) expect(tile.querySelectorAll("img")).toHaveLength(1);
    });
  }

  it("gives each photograph its caption as alt, else Photo N of the hotel, counting from 1 (R05.2.2)", () => {
    mosaic(4);
    expect(screen.getAllByRole("img").map((img) => img.getAttribute("alt"))).toEqual([
      "Caption 1",
      "Photo 2 of Alder Quay Hotel",
      "Caption 3",
      "Photo 4 of Alder Quay Hotel",
    ]);
  });

  it("names each tile for what it does, as the carousel's photograph does", () => {
    mosaic(2);
    expect(screen.getByRole("button", { name: fullSizeOf("Caption 1") })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: fullSizeOf("Photo 2 of Alder Quay Hotel") })).toBeInTheDocument();
  });

  it("loads the md rendition, the large photograph first and the rest lazily, each with a size hint and its own box", () => {
    mosaic(3);
    const imgs = [...document.querySelectorAll("img")];
    expect(imgs.map((i) => i.getAttribute("src"))).toEqual(["https://img.test/1-md.jpg", "https://img.test/2-md.jpg", "https://img.test/3-md.jpg"]);
    expect(imgs.map((i) => i.getAttribute("loading"))).toEqual(["eager", "lazy", "lazy"]);
    expect(imgs[0]).toHaveAttribute("fetchpriority", "high");
    expect(imgs[1]).toHaveAttribute("fetchpriority", "auto");
    for (const img of imgs) {
      expect(img).toHaveAttribute("width");
      expect(img).toHaveAttribute("height");
      expect(img).toHaveAttribute("decoding", "async");
    }
    // The large tile is hinted 4:3 at the larger size, the small ones 4:3 at the smaller.
    expect(Number(imgs[0]!.getAttribute("width"))).toBeGreaterThan(Number(imgs[1]!.getAttribute("width")));
    expect(Number(imgs[0]!.getAttribute("width")) / Number(imgs[0]!.getAttribute("height"))).toBeCloseTo(4 / 3);
    expect(Number(imgs[1]!.getAttribute("width")) / Number(imgs[1]!.getAttribute("height"))).toBeCloseTo(4 / 3);
  });

  it("opens the full size dialog's photograph for the tile pressed, with its alt, and hands over the tile", async () => {
    const onFullSize = vi.fn();
    mosaic(4, { onFullSize });
    const tile = screen.getByRole("button", { name: fullSizeOf("Photo 2 of Alder Quay Hotel") });
    await userEvent.click(tile);
    expect(onFullSize).toHaveBeenCalledTimes(1);
    expect(onFullSize).toHaveBeenCalledWith({ ...photo(2), alt: "Photo 2 of Alder Quay Hotel" }, tile);
  });

  it("opens from the keyboard: Tab reaches each tile in gallery order, Enter and Space press it", async () => {
    const onFullSize = vi.fn();
    mosaic(3, { onFullSize });
    await userEvent.tab();
    expect(tiles()[0]).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await userEvent.tab();
    expect(tiles()[1]).toHaveFocus();
    await userEvent.keyboard(" ");
    await userEvent.tab();
    expect(tiles()[2]).toHaveFocus();
    expect(onFullSize.mock.calls.map(([p]) => (p as Photo).id)).toEqual(["p1", "p2"]);
  });

  it("reports a photograph that fails to load, and closes up when the page removes it", () => {
    const onFailed = vi.fn();
    const { rerender } = mosaic(3, { onFailed });
    fireEvent.error(within(tiles()[1]!).getByRole("img"));
    expect(onFailed).toHaveBeenCalledWith("p2");
    rerender(<PhotoMosaic name="Alder Quay Hotel" photos={photos(3).filter((p) => p.id !== "p2")} onFailed={onFailed} onFullSize={() => undefined} />);
    expect(tiles().map((t) => t.dataset.area)).toEqual(["a", "b"]);
    expect(screen.getAllByRole("img").map((img) => img.getAttribute("alt"))).toEqual(["Caption 1", "Caption 3"]);
  });

  it("frames the tiles as cut from the door at Witching Hour and plainly at Lights On, with the same photographs", () => {
    const { unmount } = mosaic(5);
    expect(document.querySelector('[data-slot="photo-mosaic"]')).toHaveAttribute("data-frame", "gashes");
    const full = screen.getAllByRole("img").map((i) => i.getAttribute("alt"));
    unmount();
    state.view = PLAIN;
    mosaic(5);
    expect(document.querySelector('[data-slot="photo-mosaic"]')).toHaveAttribute("data-frame", "plain");
    expect(screen.getAllByRole("img").map((i) => i.getAttribute("alt"))).toEqual(full);
  });

  it("puts nothing inside a tile but its photograph, in the wrapper that draws the opening's rim", () => {
    mosaic(5);
    for (const tile of tiles()) {
      expect([...tile.children].map((c) => c.tagName)).toEqual(["SPAN"]);
      expect([...tile.children[0]!.children].map((c) => c.tagName)).toEqual(["IMG"]);
    }
  });

  it("clips each photograph to its own opening at Witching Hour, the look's kind of opening, and none at Lights On", () => {
    const { unmount } = mosaic(4, { peek: "scratches" });
    expect(document.querySelector('[data-slot="photo-mosaic"]')).toHaveAttribute("data-frame", "scratches");
    const clips = screen.getAllByRole("img").map((img) => img.style.clipPath);
    expect(new Set(clips).size).toBe(4);
    for (const clip of clips) {
      const id = /^url\("?#(.+?)"?\)$/.exec(clip)?.[1];
      expect(id).toBeDefined();
      const path = document.getElementById(id!);
      expect(path?.tagName.toLowerCase()).toBe("clippath");
      expect(path?.querySelectorAll("path").length).toBeGreaterThan(0);
    }
    // The clip paths are decoration, out of the accessibility tree.
    expect(document.querySelector('[data-part="peek-defs"]')).toHaveAttribute("aria-hidden", "true");
    unmount();
    state.view = PLAIN;
    mosaic(4, { peek: "scratches" });
    expect(document.querySelector('[data-part="peek-defs"]')).toBeNull();
    for (const img of screen.getAllByRole("img")) expect(img.style.clipPath).toBe("");
  });
});
