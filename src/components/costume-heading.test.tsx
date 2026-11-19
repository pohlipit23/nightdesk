import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import CostumeHeading from "./costume-heading";

describe("CostumeHeading", () => {
  it("shows the costume wording and the plain meaning in one heading", () => {
    render(<CostumeHeading costume="Skeletons in the closet" plain="Taxes and fees" />);
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent("Skeletons in the closet");
    expect(heading).toHaveTextContent("Taxes and fees");
    expect(screen.getByText("Taxes and fees")).toBeVisible();
  });

  it("takes a heading level", () => {
    render(<CostumeHeading costume="The curse clause" plain="Cancellation policy" level={3} />);
    expect(screen.getByRole("heading", { level: 3 })).toBeInTheDocument();
  });
});
