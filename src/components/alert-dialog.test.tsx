import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog";

function Example({ onOpenChange }: { onOpenChange?: (open: boolean, details: { returnValue?: unknown }) => void }) {
  return (
    <AlertDialog onOpenChange={onOpenChange}>
      <AlertDialogTrigger>Cancel booking</AlertDialogTrigger>
      <AlertDialogBackdrop />
      <AlertDialogContent>
        <AlertDialogTitle>Cancel this booking?</AlertDialogTitle>
        <AlertDialogDescription>Free cancellation until 12 Dec, 23:59.</AlertDialogDescription>
        <AlertDialogClose>Keep booking</AlertDialogClose>
        <AlertDialogClose value="confirm">Cancel booking</AlertDialogClose>
      </AlertDialogContent>
    </AlertDialog>
  );
}

describe("AlertDialog", () => {
  it("opens as an alert dialog with its name", async () => {
    render(<Example />);
    await userEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    expect(await screen.findByRole("alertdialog", { name: "Cancel this booking?" })).toBeInTheDocument();
  });

  it("keeps the booking on the cancel answer and returns focus to the trigger", async () => {
    const onOpenChange = vi.fn();
    render(<Example onOpenChange={onOpenChange} />);
    const trigger = screen.getByRole("button", { name: "Cancel booking" });
    await userEvent.click(trigger);
    await userEvent.click(await screen.findByRole("button", { name: "Keep booking" }));
    await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    const [open, details] = onOpenChange.mock.calls.at(-1) ?? [];
    expect(open).toBe(false);
    expect(details?.returnValue).not.toBe("confirm");
    expect(trigger).toHaveFocus();
  });

  it("reports the confirm answer", async () => {
    const onOpenChange = vi.fn();
    render(<Example onOpenChange={onOpenChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel booking" }));
    await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalled());
    expect(onOpenChange.mock.calls.at(-1)?.[1]?.returnValue).toBe("confirm");
  });
});


