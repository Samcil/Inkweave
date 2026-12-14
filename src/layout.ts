const classes = {
  dots: "iw-note-dots",
  ruled: "iw-note-ruled",
  grid: "iw-note-grid",
};

export type Layout = "default" | keyof typeof classes;
const owned = new Set(Object.values(classes));

// processFrontMatter passes a mutable object. Validate the entire property
// before changing it, because a malformed value may contain unrelated data.
export function setLayout(
  properties: Record<string, unknown>,
  layout: Layout,
): void {
  const current = properties.cssclasses;
  const values =
    current === undefined ? [] : Array.isArray(current) ? current : [current];
  if (!values.every((value) => typeof value === "string"))
    throw Error(
      "The cssclasses property must be a class name or a list of class names.",
    );

  let removed = false;
  const kept = values.flatMap((value: string) => {
    // Also support scalar, space-separated class lists from older notes.
    const tokens = value.split(/[\s,]+/);
    if (!tokens.some((token) => owned.has(token))) return [value];
    removed = true;
    return tokens.filter((token) => token && !owned.has(token));
  });
  if (layout === "default" && !removed) return;
  if (layout !== "default") kept.push(classes[layout]);
  if (kept.length) properties.cssclasses = kept;
  else delete properties.cssclasses;
}
