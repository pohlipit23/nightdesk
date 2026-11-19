import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { describe, expect, it, vi } from "vitest";
import { ariaSignature } from "./aria-signature";
import { Button } from "./button";

describe("Button", () => {
  it("has its name and calls onClick", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Knock</Button>);
    await userEvent.click(screen.getByRole("button", { name: "Knock" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("marks the primary variant and keeps the SDK ARIA", () => {
    const wrapped = render(<Button variant="primary">Pay</Button>);
    expect(wrapped.getByRole("button", { name: "Pay" })).toHaveAttribute("data-variant", "primary");
    const wrappedSignature = ariaSignature(wrapped.container);
    wrapped.unmount();
    const bare = render(<SdkButton>Pay</SdkButton>);
    expect(ariaSignature(bare.container)).toEqual(wrappedSignature);
  });

  it("ignores a second press while pending", async () => {
    let settle: () => void = () => {};
    const onClick = vi.fn(() => new Promise<void>((resolve) => (settle = resolve)));
    render(<Button onClick={onClick}>Search</Button>);
    const button = screen.getByRole("button", { name: "Search" });
    await userEvent.click(button);
    expect(button).toHaveAttribute("data-pending");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    settle();
    await vi.waitFor(() => expect(button).not.toHaveAttribute("data-pending"));
  });

  it("does not call onClick when disabled", async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Off
      </Button>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Off" }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
