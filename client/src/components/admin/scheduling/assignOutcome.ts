/** What a bulk assign did, in the admin's words. `skipped` are users the server left alone because something else was updating them. */
export function assignOutcome(
  requested: number,
  assigned: number,
  skipped: string[],
  policyName: string,
): { title: string; description?: string; incomplete: boolean } {
  const people = (n: number) => `${n} user${n === 1 ? "" : "s"}`;
  const notes: string[] = [];
  if (skipped.length) {
    notes.push(
      `${people(skipped.length)} ${skipped.length === 1 ? "is" : "are"} being updated right now and ${skipped.length === 1 ? "was" : "were"} skipped. Assign again to retry.`,
    );
  }
  const unknown = requested - assigned - skipped.length;
  if (unknown > 0) {
    notes.push(`${people(unknown)} could not be found on Brainstorm and ${unknown === 1 ? "was" : "were"} left out.`);
  }
  return {
    title: `Assigned ${people(assigned)} to ${policyName}`,
    description: notes.length ? notes.join(" ") : undefined,
    incomplete: skipped.length > 0,
  };
}
