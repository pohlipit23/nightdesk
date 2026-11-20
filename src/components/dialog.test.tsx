import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as Sdk from "@ui-sdk/react/dialog";
import { describe, expect, it, vi } from "vitest";
import { ariaSignature } from "./aria-signature";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./dialog";

function Example() {
  return (
    <Dialog>
      <DialogTrigger>View photograph</DialogTrigger>
      <DialogBackdrop />
      <DialogContent>
        <DialogTitle>Photograph</DialogTitle>
        <DialogDescription>The whole photograph, ungraded.</DialogDescription>
      </DialogContent>
    </Dialog>
  );
}

describe("Dialog", () => {
  it("opens with its name and always has a close control that returns focus", async () => {
    render(<Example />);
    const trigger = screen.getByRole("button", { name: "View photograph" });
    await userEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Photograph" });
    expect(dialog).toHaveAccessibleDescription("The whole photograph, ungraded.");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("omits the built-in close control when the caller supplies its own", async () => {
    render(
      <Dialog>
        <DialogTrigger>View photograph</DialogTrigger>
        <DialogBackdrop />
        <DialogContent withoutClose>
          <DialogTitle>Photograph</DialogTitle>
          <DialogClose>Back to the room</DialogClose>
        </DialogContent>
      </Dialog>,
    );
    await userEvent.click(screen.getByRole("button", { name: "View photograph" }));
    await screen.findByRole("dialog", { name: "Photograph" });
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Back to the room" })).toHaveLength(1);
  });
  it("closes with Escape", async () => {
    render(<Example />);
    await userEvent.click(screen.getByRole("button", { name: "View photograph" }));
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps the SDK ARIA on the dialog", async () => {
    const wrapped = render(<Example />);
    await userEvent.click(wrapped.getByRole("button", { name: "View photograph" }));
    const a = ariaSignature(await wrapped.findByRole("dialog")).slice(0, 1);
    wrapped.unmount();
    const bare = render(
      <Sdk.Dialog>
        <Sdk.DialogTrigger>View photograph</Sdk.DialogTrigger>
        <Sdk.DialogBackdrop />
        <Sdk.DialogContent>
          <Sdk.DialogTitle>Photograph</Sdk.DialogTitle>
          <Sdk.DialogDescription>The whole photograph, ungraded.</Sdk.DialogDescription>
        </Sdk.DialogContent>
      </Sdk.Dialog>,
    );
    await userEvent.click(bare.getByRole("button", { name: "View photograph" }));
    expect(ariaSignature(await bare.findByRole("dialog")).slice(0, 1)).toEqual(a);
  });
});
