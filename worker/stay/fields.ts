// FieldDef helpers shared by the stay service and the partner body builders: which keys a scope asks for, which are
// required, and the value map cut down to exactly those keys (R06.5.6).
import { RESERVED_TRAVELER_KEYS, type Contact, type FieldDef, type FieldScope } from "../../shared/schemas/stay";
import { contactEmailFields } from "../../shared/stay-rules";

// Something at something: the display check for a text field keyed as an email, whose value only passed the text
// rules (an address the strict email rule would refuse, such as o'connor@example.com, still shows).
const LOOKS_LIKE_ADDRESS = /^[^\s@]+@[^\s@]+$/;

/**
 * The saved contact's email address for the view, from the contact field the normalized options mark as the email:
 * the field typed email (its value passed the email rule when it was saved), else the first field keyed as an email
 * whose saved value looks like an address (an optional one left blank is passed over). Null with no fields, no
 * contact or no such value.
 */
export function contactEmail(fields: readonly FieldDef[] | null, contact: Contact | null): string | null {
  if (fields === null || contact === null) return null;
  for (const field of contactEmailFields(fields)) {
    const value = Object.hasOwn(contact.values, field.key) ? contact.values[field.key] : undefined;
    if (typeof value !== "string" || value.length === 0) continue;
    if (field.type === "email" || LOOKS_LIKE_ADDRESS.test(value)) return value;
  }
  return null;
}

/** The fields of one scope, in order. Traveler envelope keys are never fields. */
export function fieldsFor(fields: readonly FieldDef[], scope: FieldScope): FieldDef[] {
  return fields.filter((f) => f.scope === scope && !(scope === "traveler" && RESERVED_TRAVELER_KEYS.includes(f.key)));
}

export function fieldKeys(fields: readonly FieldDef[], scope: FieldScope): string[] {
  return fieldsFor(fields, scope).map((f) => f.key);
}

export function requiredKeys(fields: readonly FieldDef[], scope: FieldScope): string[] {
  return fieldsFor(fields, scope)
    .filter((f) => f.required)
    .map((f) => f.key);
}

/**
 * The values for the stored keys of a scope only, trimmed, with empty values left out. Keys that are not stored
 * fields (including the traveler envelope keys) never pass, whatever the caller sent.
 */
export function pickValues(
  values: Readonly<Record<string, string>>,
  fields: readonly FieldDef[],
  scope: FieldScope,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of fieldKeys(fields, scope)) {
    if (!Object.hasOwn(values, key)) continue;
    const value = values[key];
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (trimmed.length > 0) out[key] = trimmed;
  }
  return out;
}
