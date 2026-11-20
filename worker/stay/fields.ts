// FieldDef helpers shared by the stay service and the partner body builders: which keys a scope asks for, which are
// required, and the value map cut down to exactly those keys (R06.5.6).
import { RESERVED_TRAVELER_KEYS, type Contact, type FieldDef, type FieldScope } from "../../shared/schemas/stay";
import { contactEmailKey, isEmailAddress } from "../../shared/stay-rules";

/**
 * The saved contact's email address for the view: the value of the contact field the normalized options mark as the
 * email (by type, else by key), when it holds an address. Null with no fields, no contact or no such value.
 */
export function contactEmail(fields: readonly FieldDef[] | null, contact: Contact | null): string | null {
  if (fields === null || contact === null) return null;
  const key = contactEmailKey(fields);
  const value = key === null || !Object.hasOwn(contact.values, key) ? undefined : contact.values[key];
  // Saved values are trimmed; the email rule refuses any space, so an address is returned exactly as stored.
  return typeof value === "string" && isEmailAddress(value) ? value : null;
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
