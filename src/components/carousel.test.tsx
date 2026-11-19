import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, CarouselViewport } from "./carousel";

describe("Carousel", () => {
  it("is named and has named previous and next controls", async () => {
    render(
      <Carousel aria-label="Photographs">
        <CarouselViewport>
          <CarouselContent>
            <CarouselItem>One</CarouselItem>
            <CarouselItem>Two</CarouselItem>
          </CarouselContent>
        </CarouselViewport>
        <CarouselPrevious>Previous photograph</CarouselPrevious>
        <CarouselNext>Next photograph</CarouselNext>
      </Carousel>,
    );
    expect(screen.getByRole("region", { name: "Photographs" })).toBeInTheDocument();
    expect(screen.getAllByRole("group")).toHaveLength(2);
    const next = screen.getByRole("button", { name: "Next photograph" });
    await userEvent.click(next);
    expect(screen.getByRole("button", { name: "Previous photograph" })).toBeInTheDocument();
  });
});
