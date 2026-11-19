const REFERENCES = ["aria-labelledby", "aria-describedby", "aria-controls", "aria-owns", "aria-activedescendant", "aria-errormessage", "aria-details", "aria-flowto"];

// Ids are generated per render, so references are compared by first appearance, not by value.
export function ariaSignature(root: Element): string[] {
  const ids = new Map<string, string>();
  const normalise = (value: string) =>
    value
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => {
        if (!ids.has(id)) ids.set(id, `#${ids.size}`);
        return ids.get(id);
      })
      .join(" ");
  return [root, ...root.querySelectorAll("*")].map((el) => {
    const attrs = [...el.attributes]
      .filter((a) => a.name === "role" || a.name.startsWith("aria-"))
      .map((a) => `${a.name}=${REFERENCES.includes(a.name) ? normalise(a.value) : a.value}`)
      .sort();
    return `${el.tagName.toLowerCase()}[${attrs.join(",")}]`;
  });
}
