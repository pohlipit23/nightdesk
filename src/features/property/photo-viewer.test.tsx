import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({ view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { photoCopy } from "./copy";
import { altOf, NEAR_END, PhotoViewer, photoFromImage, photoFromUrl } from "./photo-viewer";
import type { Photo, PhotoViewerProps } from "./types";

const FULL: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const PLAIN: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };

const photos: Photo[] = [
  { id: "a", src: "https://img.test/a-md.jpg", fullSrc: "https://img.test/a-lg.jpg", thumbSrc: "https://img.test/a-sm.jpg", alt: "", caption: "The house from the street" },
  { id: "b", src: "https://img.test/b-md.jpg", fullSrc: "https://img.test/b-lg.jpg", thumbSrc: "https://img.test/b-sm.jpg", alt: "", caption: null },
  { id: "c", src: "https://img.test/c-md.jpg", fullSrc: "https://img.test/c-lg.jpg", thumbSrc: "https://img.test/c-sm.jpg", alt: "", caption: "The breakfast room" },
];

type Overrides = Partial<PhotoViewerProps> & { initialPhotos?: Photo[] };

function Gallery({ initialPhotos = photos, page: firstPage, ...props }: Overrides) {
  const [page, setPage] = useState(firstPage ?? 1);
  const [list, setList] = useState(initialPhotos);
  return (
    <PhotoViewer
      galleryKey="house"
      name="Alder Quay Hotel"
      photos={list}
      page={page}
      onPage={setPage}
      hasMore={false}
      onNeedMore={() => undefined}
      onFullSize={() => undefined}
      {...props}
      onFailed={(id) => {
        props.onFailed?.(id);
        setList((ps) => ps.filter((p) => p.id !== id));
      }}
    />
  );
}

beforeEach(() => {
  state.view = FULL;
  vi.useRealTimers();
});

describe("PhotoViewer", () => {
  it("keeps the loaded photographs and offers a retry when the next page failed", async () => {
    const onRetryMore = vi.fn();
    render(<Gallery hasMore moreFailed onRetryMore={onRetryMore} />);
    expect(screen.getByRole("status")).toHaveTextContent(photoCopy.moreFailed);
    expect(within(screen.getByRole("group", { name: photoCopy.thumbs })).getAllByRole("button")).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: photoCopy.retryMore }));
    expect(onRetryMore).toHaveBeenCalledTimes(1);
  });
  it("shows no retry when no page failed", () => {
    render(<Gallery hasMore onRetryMore={() => undefined} />);
    expect(screen.queryByRole("button", { name: photoCopy.retryMore })).toBeNull();
  });
  it("names the gallery, its controls and every thumbnail", () => {
    render(<Gallery />);
    expect(screen.getByRole("region", { name: "Photos of Alder Quay Hotel" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: photoCopy.previous })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: photoCopy.next })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: photoCopy.fullSize })).toBeInTheDocument();
    const strip = screen.getByRole("group", { name: photoCopy.thumbs });
    const thumbs = within(strip).getAllByRole("button");
    expect(thumbs.map((t) => t.getAttribute("aria-label"))).toEqual(["Photograph 1, The house from the street", "Photograph 2", "Photograph 3, The breakfast room"]);
    expect(thumbs.map((t) => t.getAttribute("aria-pressed"))).toEqual(["true", "false", "false"]);
  });

  it("sets alt to the caption, else Photo N of the name, and loads every photograph after the first lazily", () => {
    render(<Gallery />);
    const slides = document.querySelectorAll<HTMLImageElement>('[data-part="photo"] img');
    expect([...slides].map((img) => img.alt)).toEqual(["The house from the street", "Photo 2 of Alder Quay Hotel", "The breakfast room"]);
    expect([...slides].map((img) => img.getAttribute("loading"))).toEqual(["eager", "lazy", "lazy"]);
    expect([...slides].map((img) => img.getAttribute("src"))).toEqual(photos.map((p) => p.src));
    expect(screen.getByRole("button", { name: "Full size, Photo 2 of Alder Quay Hotel" })).toBeInTheDocument();
    for (const img of document.querySelectorAll<HTMLImageElement>('[data-part="thumb"] img')) expect(img.alt).toBe("");
  });

  it("has no autoplay and no play toggle", () => {
    render(<Gallery />);
    expect(document.querySelector('[data-slot="carousel-play-toggle"]')).toBeNull();
    expect(screen.queryByRole("button", { name: /play|pause|stop/i })).toBeNull();
    expect(document.querySelector('[data-slot="carousel"]')).not.toHaveAttribute("data-playing");
  });

  it("shows Photograph N, and of M only once the last page said there is no more", () => {
    const { rerender } = render(<PhotoViewer galleryKey="house" name="H" photos={photos} page={2} onPage={() => undefined} hasMore onNeedMore={() => undefined} onFailed={() => undefined} onFullSize={() => undefined} />);
    expect(document.querySelector('[data-part="caption"] b')).toHaveTextContent("Photograph 2");
    expect(document.querySelector('[data-part="caption"]')).not.toHaveTextContent("of 3");
    rerender(<PhotoViewer galleryKey="house" name="H" photos={photos} page={2} onPage={() => undefined} hasMore={false} onNeedMore={() => undefined} onFailed={() => undefined} onFullSize={() => undefined} />);
    expect(document.querySelector('[data-part="caption"] b')).toHaveTextContent("Photograph 2 of 3");
  });

  it("a thumbnail shows its photograph", async () => {
    render(<Gallery />);
    await userEvent.click(screen.getByRole("button", { name: "Photograph 3, The breakfast room" }));
    expect(screen.getByRole("button", { name: "Photograph 3, The breakfast room" })).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector('[data-part="caption"]')).toHaveTextContent("The breakfast room");
  });

  it("asks for the next image page once when the current photograph is within 3 of the last loaded one", () => {
    const many = Array.from({ length: 8 }, (_, i) => photoFromUrl(`https://img.test/${i}.jpg`));
    const onNeedMore = vi.fn();
    const props = { galleryKey: "house", name: "H", onPage: () => undefined, hasMore: true, onNeedMore, onFailed: () => undefined, onFullSize: () => undefined };
    const { rerender } = render(<PhotoViewer {...props} photos={many} page={1} />);
    expect(onNeedMore).not.toHaveBeenCalled();
    rerender(<PhotoViewer {...props} photos={many} page={8 - NEAR_END} />);
    expect(onNeedMore).toHaveBeenCalledTimes(1);
    rerender(<PhotoViewer {...props} photos={many} page={6} />);
    rerender(<PhotoViewer {...props} photos={many} page={7} />);
    expect(onNeedMore).toHaveBeenCalledTimes(1);
    const more = [...many, ...Array.from({ length: 4 }, (_, i) => photoFromUrl(`https://img.test/x${i}.jpg`))];
    rerender(<PhotoViewer {...props} photos={more} page={7} />);
    expect(onNeedMore).toHaveBeenCalledTimes(1);
    rerender(<PhotoViewer {...props} photos={more} page={9} />);
    expect(onNeedMore).toHaveBeenCalledTimes(2);
    rerender(<PhotoViewer {...props} hasMore={false} photos={more} page={12} />);
    expect(onNeedMore).toHaveBeenCalledTimes(2);
  });

  it("drops a photograph that fails to load and keeps the numbering contiguous", () => {
    const onFailed = vi.fn();
    render(<Gallery onFailed={onFailed} />);
    fireEvent.error(document.querySelector<HTMLImageElement>('img[src="https://img.test/a-md.jpg"]')!);
    expect(onFailed).toHaveBeenCalledWith("a");
    const slides = document.querySelectorAll<HTMLImageElement>('[data-part="photo"] img');
    expect([...slides].map((img) => img.alt)).toEqual(["Photo 1 of Alder Quay Hotel", "The breakfast room"]);
    expect(screen.getAllByRole("button", { name: /^Photograph \d/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Photograph 1", "Photograph 2, The breakfast room"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the photograph on show when an earlier one fails", async () => {
    render(<Gallery page={2} />);
    fireEvent.error(document.querySelector<HTMLImageElement>('img[src="https://img.test/a-md.jpg"]')!);
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Photograph 1" })).toHaveAttribute("aria-pressed", "true"));
    expect(document.querySelector('[data-part="caption"]')).toHaveTextContent("Photograph 1 of 2");
  });

  it("keeps the page when the parent hands over a fresh list with the same photographs", () => {
    const onPage = vi.fn();
    const props = { galleryKey: "house", name: "H", hasMore: false, onNeedMore: () => undefined, onFailed: () => undefined, onFullSize: () => undefined, onPage };
    const { rerender } = render(<PhotoViewer {...props} photos={photos} page={1} />);
    rerender(<PhotoViewer {...props} photos={photos.map((p) => ({ ...p }))} page={3} />);
    expect(onPage).not.toHaveBeenCalled();
  });

  it("moves focus to the nearest thumbnail when the focused one is removed", async () => {
    render(<Gallery />);
    const third = screen.getByRole("button", { name: "Photograph 3, The breakfast room" });
    third.focus();
    fireEvent.error(document.querySelector<HTMLImageElement>('img[src="https://img.test/c-md.jpg"]')!);
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Photograph 2" })).toHaveFocus());
  });

  it("falls back to the slide rendition when only a thumbnail fails", () => {
    const onFailed = vi.fn();
    render(<Gallery onFailed={onFailed} />);
    const thumb = document.querySelector<HTMLImageElement>('img[src="https://img.test/b-sm.jpg"]')!;
    fireEvent.error(thumb);
    expect(onFailed).not.toHaveBeenCalled();
    const again = screen.getByRole("button", { name: "Photograph 2" }).querySelector("img")!;
    expect(again).toHaveAttribute("src", "https://img.test/b-md.jpg");
    fireEvent.error(again);
    expect(screen.getByRole("button", { name: "Photograph 2" }).querySelector("img")).toBeNull();
    expect(onFailed).not.toHaveBeenCalled();
  });

  it("settles on the last photograph when the current one is removed", () => {
    const onPage = vi.fn();
    render(<PhotoViewer galleryKey="house" name="H" photos={photos.slice(0, 2)} page={3} onPage={onPage} hasMore={false} onNeedMore={() => undefined} onFailed={() => undefined} onFullSize={() => undefined} />);
    expect(onPage).toHaveBeenCalledWith(2);
  });

  it("shows a neutral placeholder with no error when there are no photographs", () => {
    render(<Gallery initialPhotos={[]} />);
    const placeholder = document.querySelector('[data-part="placeholder"]');
    expect(placeholder).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelectorAll("img")).toHaveLength(0);
    expect(screen.queryByRole("region")).toBeNull();
    expect(document.querySelector('[data-slot="photo-viewer"]')?.textContent).toBe("");
  });

  it("frames the photograph with gashes and puts nothing over its box", () => {
    render(<Gallery />);
    const viewer = document.querySelector('[data-slot="photo-viewer"]')!;
    expect(viewer).toHaveAttribute("data-frame", "gashes");
    const frame = viewer.querySelector('[data-slot="photo-frame"]')!;
    // Inside the frame: only the raw edge (behind, aria-hidden), the clip defs and the viewport.
    expect([...frame.children].map((c) => c.getAttribute("data-part") ?? c.getAttribute("data-slot"))).toEqual(["edge", "gash-defs", "gashes"]);
    expect(frame.querySelector('[data-part="edge"]')).toHaveAttribute("aria-hidden", "true");
    expect(frame.querySelectorAll("clipPath")).toHaveLength(2);
    expect(frame.querySelectorAll("clipPath path")).toHaveLength(8);
    const viewport = frame.querySelector<HTMLElement>('[data-slot="carousel-viewport"]')!;
    const gash = frame.querySelectorAll("clipPath")[0]!.id;
    expect(viewport.style.getPropertyValue("--gash-clip")).toBe(`url(#${gash})`);
    // Each slide holds the photograph's button and image, nothing else.
    for (const item of viewport.querySelectorAll('[data-slot="carousel-item"]')) {
      expect(item.children).toHaveLength(1);
      expect(item.firstElementChild?.children).toHaveLength(1);
    }
    // Captions and controls are outside the frame.
    expect(frame.contains(screen.getByRole("button", { name: photoCopy.fullSize }))).toBe(false);
    expect(frame.contains(document.querySelector('[data-part="caption"]'))).toBe(false);
  });

  it("shows whole, unclipped photographs at Lights On", () => {
    state.view = PLAIN;
    render(<Gallery />);
    const viewer = document.querySelector('[data-slot="photo-viewer"]')!;
    expect(viewer).toHaveAttribute("data-frame", "plain");
    expect(viewer.querySelector('[data-part="edge"]')).toBeNull();
    expect(viewer.querySelector("clipPath")).toBeNull();
    expect(viewer.querySelector<HTMLElement>('[data-slot="carousel-viewport"]')!.style.getPropertyValue("--gash-clip")).toBe("");
  });

  it("keeps the current photograph and the carousel across a dial change", async () => {
    const { rerender } = render(<Gallery page={2} />);
    const region = screen.getByRole("region", { name: "Photos of Alder Quay Hotel" });
    expect(screen.getByRole("button", { name: "Photograph 2" })).toHaveAttribute("aria-pressed", "true");
    state.view = PLAIN;
    await act(async () => rerender(<Gallery page={2} />));
    expect(screen.getByRole("region", { name: "Photos of Alder Quay Hotel" })).toBe(region);
    expect(screen.getByRole("button", { name: "Photograph 2" })).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector('[data-slot="photo-viewer"]')).toHaveAttribute("data-frame", "plain");
  });

  it("hands the photograph and its opener to Full size", async () => {
    const onFullSize = vi.fn();
    render(<Gallery onFullSize={onFullSize} page={2} />);
    const button = screen.getByRole("button", { name: photoCopy.fullSize });
    await userEvent.click(button);
    expect(onFullSize).toHaveBeenCalledWith({ ...photos[1], alt: "Photo 2 of Alder Quay Hotel" }, button);
    await userEvent.click(screen.getByRole("button", { name: "Photograph 1, The house from the street" }));
    const slide = screen.getByRole("button", { name: "Full size, The house from the street" });
    await userEvent.click(slide);
    expect(onFullSize).toHaveBeenLastCalledWith({ ...photos[0], alt: "The house from the street" }, slide);
  });
});

describe("Photo builders", () => {
  it("takes md, then lg, then sm, and drops an image with no URL", () => {
    expect(photoFromImage({ id: "1", urls: { sm: "s", md: "m", lg: "l" }, caption: " Hall " })).toEqual({ id: "1", src: "m", fullSrc: "l", thumbSrc: "s", alt: "Hall", caption: "Hall" });
    expect(photoFromImage({ id: "2", urls: { lg: "l" }, caption: null })).toEqual({ id: "2", src: "l", fullSrc: "l", thumbSrc: "l", alt: "", caption: null });
    expect(photoFromImage({ id: "3", urls: {}, caption: "x" })).toBeNull();
    expect(altOf(photoFromUrl("u"), 4, "Garden Twin")).toBe("Photo 5 of Garden Twin");
  });
});
