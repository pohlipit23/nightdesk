import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as Sdk from "@ui-sdk/react/field";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { describe, expect, it, vi } from "vitest";
import { ariaSignature } from "./aria-signature";
import { Field, FieldDescription, FieldError, FieldLabel } from "./field";
import { Input, InputClear, InputGroup } from "./input";

describe("Field and Input", () => {
  it("names the input from the label and describes it", () => {
    render(
      <Field>
        <FieldLabel>Email address</FieldLabel>
        <Input type="email" />
        <FieldDescription>We send the confirmation here.</FieldDescription>
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "Email address" });
    expect(input).toHaveAccessibleDescription("We send the confirmation here.");
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("reports an invalid field and shows the error", () => {
    render(
      <Field invalid>
        <FieldLabel>Email address</FieldLabel>
        <Input type="email" />
        <FieldError match>Enter an address like name@example.com.</FieldError>
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "Email address" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Enter an address like name@example.com.")).toBeInTheDocument();
  });

  it("types a value and clears it", async () => {
    const onChange = vi.fn();
    render(
      <InputGroup>
        <Input aria-label="Place" onChange={onChange} />
        <InputClear aria-label="Clear place" />
      </InputGroup>,
    );
    const input = screen.getByRole("textbox", { name: "Place" });
    await userEvent.type(input, "Lisbon");
    expect(input).toHaveValue("Lisbon");
    await userEvent.click(screen.getByRole("button", { name: "Clear place" }));
    expect(input).toHaveValue("");
  });

  it("keeps the SDK ARIA", () => {
    const wrapped = render(
      <Field>
        <FieldLabel>Name</FieldLabel>
        <Input />
        <FieldDescription>Plain.</FieldDescription>
      </Field>,
    );
    const a = ariaSignature(wrapped.container);
    wrapped.unmount();
    const bare = render(
      <Sdk.Field>
        <Sdk.FieldLabel>Name</Sdk.FieldLabel>
        <SdkInput />
        <Sdk.FieldDescription>Plain.</Sdk.FieldDescription>
      </Sdk.Field>,
    );
    expect(ariaSignature(bare.container)).toEqual(a);
  });
});
