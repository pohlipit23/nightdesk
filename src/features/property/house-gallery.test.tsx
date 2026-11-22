import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const state = vi.hoisted(() => ({ view: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

import { photoCopy, photosOf } from "./copy";
import { HouseGallery } from "./house-gallery";
import type { HouseGalleryProps } from "./house-gallery";
import type { Photo } from "./types";

const photos = (count: number): Photo[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    src: `https://img.test/${i + 1}-md.jpg`,
    fullSrc: `https://img.test/${i + 1}-lg.jpg`,
    thumbSrc: `https://img.test/${i + 1}-sm.jpg`,
    alt: "",
    caption: null,
  }));

function Gallery({ count, ...props }: { count: number } & Partial<HouseGalleryProps>) {
  const [open, setOpen] = useState(props.open ?? false);
  return (
    <HouseGallery
      name="Alder Quay Hotel"
      photos={photos(count)}
      page={1}
      onPage={() => undefined}
      hasMore={false}
      onNeedMore={() => undefined}
      onFailed={() => undefined}
      onFullSize={() => undefined}
      {...props}
      open={open}
      onOpenChange={(next) => {
        props.onOpenChange?.(next);
        setOpen(next);
      }}
    />
  );
}

beforeEach(() => {
  state.view = { presentation: "full", scenery: "changing", motion: "full" };
});

describe("HouseGallery", () => {
  it("stands the neutral placeholder in for no photographs, with no mosaic and no disclosure", () => {
    const { container } = render(<Gallery count={0} />);
    expect(container.querySelector('[data-part="placeholder"]')).toBeInTheDocument();
    expect(container.querySelector('[data-slot="photo-mosaic"]')).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows the mosaic first, and no disclosure while every photograph is in it", () => {
    render(<Gallery count={6} />);
    expect(screen.getAllByRole("button")).toHaveLength(6);
    expect(screen.queryByRole("button", { name: photoCopy.browseAll })).toBeNull();
    expect(screen.queryByRole("region", { name: photosOf("Alder Quay Hotel") })).toBeNull();
  });

  it("offers every photograph when the mosaic cannot hold them all", async () => {
    render(<Gallery count={9} />);
    const button = screen.getByRole("button", { name: photoCopy.browseAll });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: photosOf("Alder Quay Hotel") })).toBeNull();
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: photosOf("Alder Quay Hotel") })).toBeInTheDocument();
    // The viewer holds all nine thumbnails, not only the two the mosaic left out.
    expect(screen.getByRole("group", { name: photoCopy.thumbs }).querySelectorAll("button")).toHaveLength(9);
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: photosOf("Alder Quay Hotel") })).toBeNull();
  });

  it("offers every photograph when a later image page exists, though the mosaic is whole", () => {
    render(<Gallery count={4} hasMore />);
    expect(screen.getByRole("button", { name: photoCopy.browseAll })).toBeInTheDocument();
  });

  it("controls the viewer it opens", async () => {
    render(<Gallery count={9} />);
    const button = screen.getByRole("button", { name: photoCopy.browseAll });
    await userEvent.click(button);
    const id = button.getAttribute("aria-controls");
    expect(id).not.toBeNull();
    expect(document.getElementById(id!)).toContainElement(screen.getByRole("region", { name: photosOf("Alder Quay Hotel") }));
  });

  it("keeps an open viewer, and its button, when photographs are removed until the mosaic holds the rest", () => {
    render(<Gallery count={5} open />);
    expect(screen.getByRole("button", { name: photoCopy.browseAll })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: photosOf("Alder Quay Hotel") })).toBeInTheDocument();
  });

  it("passes a pressed tile on as a full size request", async () => {
    const onFullSize = vi.fn();
    render(<Gallery count={3} onFullSize={onFullSize} />);
    await userEvent.click(screen.getAllByRole("button")[1]!);
    expect(onFullSize).toHaveBeenCalledTimes(1);
    expect((onFullSize.mock.calls[0]![0] as Photo).id).toBe("p2");
  });
});
