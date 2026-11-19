import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Progress, ProgressIndicator, ProgressLabel, ProgressTrack, ProgressValue } from "./progress";

describe("Progress", () => {
  it("keeps role progressbar with its name and value", () => {
    render(
      <Progress value={40}>
        <ProgressLabel>Search progress</ProgressLabel>
        <ProgressValue />
        <ProgressTrack>
          <ProgressIndicator />
        </ProgressTrack>
      </Progress>,
    );
    const bar = screen.getByRole("progressbar", { name: "Search progress" });
    expect(bar).toHaveAttribute("aria-valuenow", "40");
  });

  it("has no value while indeterminate", () => {
    render(
      <Progress>
        <ProgressLabel>Search progress</ProgressLabel>
        <ProgressTrack>
          <ProgressIndicator />
        </ProgressTrack>
      </Progress>,
    );
    expect(screen.getByRole("progressbar", { name: "Search progress" })).not.toHaveAttribute("aria-valuenow");
  });
});
