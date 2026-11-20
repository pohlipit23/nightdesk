import { describe, expect, it } from "vitest";
import type { FieldDef } from "../../shared/schemas/stay";
import { fieldKeys, fieldsFor, pickValues, requiredKeys } from "./fields";

const fields: FieldDef[] = [
  { key: "title", label: "Title", scope: "traveler", required: true, type: "select", options: [{ value: "Mx", label: "Mx" }] },
  { key: "first_name", label: "Given name", scope: "traveler", required: true, type: "text" },
  { key: "nationality", label: "Country", scope: "traveler", required: false, type: "select", options: [{ value: "GB", label: "United Kingdom" }] },
  { key: "room", label: "Room", scope: "traveler", required: true, type: "text" },
  { key: "email", label: "Email address", scope: "contact", required: true, type: "email" },
  { key: "room", label: "Room", scope: "contact", required: false, type: "text" },
];

describe("field helpers", () => {
  it("splits by scope and never lists a traveler envelope key", () => {
    expect(fieldsFor(fields, "traveler").map((f) => f.key)).toEqual(["title", "first_name", "nationality"]);
    expect(fieldKeys(fields, "contact")).toEqual(["email", "room"]);
    expect(requiredKeys(fields, "traveler")).toEqual(["title", "first_name"]);
    expect(requiredKeys(fields, "contact")).toEqual(["email"]);
  });

  it("picks stored keys only, trimmed, without empty values", () => {
    expect(pickValues({ title: " Mx ", first_name: "  ", nationality: "GB", room: "4", extra: "x" }, fields, "traveler")).toEqual({
      title: "Mx",
      nationality: "GB",
    });
    expect(pickValues({ email: "a@b.cd", room: "2" }, fields, "contact")).toEqual({ email: "a@b.cd", room: "2" });
    const proto = Object.create({ email: "inherited@b.cd" }) as Record<string, string>;
    expect(pickValues(proto, fields, "contact")).toEqual({});
  });
});
