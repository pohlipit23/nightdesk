import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ToastOutlet, toast } from "./toast";

describe("Toast", () => {
  it("shows a toast raised from anywhere", async () => {
    render(<ToastOutlet />);
    act(() => {
      toast("Price changed", { description: "The total is now 412." });
    });
    expect(await screen.findByText("Price changed")).toBeInTheDocument();
    expect(screen.getByText("The total is now 412.")).toBeInTheDocument();
  });
});
