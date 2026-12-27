// What a chip group holds after a tap (components/ui/ChoiceGroup.tsx). Pure, so it is tested in node.

/** Pick-one: the tapped value alone. Pick-any: the tapped value is added, or removed if it was there. */
export function nextSelection<V extends string>(selected: readonly V[], tapped: V, multiple: boolean): V[] {
  if (!multiple) return [tapped];
  return selected.includes(tapped) ? selected.filter((value) => value !== tapped) : [...selected, tapped];
}
