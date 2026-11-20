import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DescriptionSections, orderedSections } from "./description-sections";

describe("DescriptionSections", () => {
  it("puts the known keys first in their fixed order, then the others in the order received", () => {
    const sections = orderedSections({
      know_before_you_go: "Bring photo ID.",
      amenities: "A lift and a bar.",
      location: "By the harbour.",
      checkInInstructions: "Ring the bell.",
      overview: "A quiet hotel.",
      dining: "Breakfast only.",
      rooms: "Twelve rooms.",
    });
    expect(sections.map((s) => s.heading)).toEqual([
      "Overview",
      "Rooms",
      "Dining",
      "Location",
      "Amenities",
      "Know before you go",
      "Check in instructions",
    ]);
  });

  it("gives no section to a key without text", () => {
    expect(orderedSections({ overview: "", rooms: "   ", dining: "Breakfast only." }).map((s) => s.key)).toEqual(["dining"]);
  });

  it("renders headed sections with the partner's text as text, never as markup", () => {
    render(<DescriptionSections descriptions={{ overview: '<img src=x onerror="alert(1)"> <b>Bold</b> & more', rooms: "Twelve rooms." }} />);
    const headings = screen.getAllByRole("heading", { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual(["Overview", "Rooms"]);
    expect(screen.getByText('<img src=x onerror="alert(1)"> <b>Bold</b> & more')).toBeInTheDocument();
    expect(document.querySelector("img, b")).toBeNull();
  });

  it("is never fed raw HTML anywhere in the feature", () => {
    const dir = join(process.cwd(), "src/features/property");
    const offenders = readdirSync(dir)
      .filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".test.tsx") && !f.endsWith(".test.ts"))
      .filter((f) => readFileSync(join(dir, f), "utf8").includes("dangerouslySetInnerHTML"));
    expect(offenders).toEqual([]);
  });
});
