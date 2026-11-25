/**
 * Tender follow-up tasks are created with titles of the form
 * "<action> — <tenderName>" (see task-linking.ts). In the Edit Tender
 * dialog the tender name is redundant context — and with a 1,000-char
 * name it makes every row unreadably long. Strip the trailing suffix
 * so the panel shows just the action label.
 *
 * Handles the em dash (" — "), en dash (" – "), and plain hyphen (" - ")
 * separators, and leaves titles that don't end with the suffix untouched.
 */
export function formatLinkedTaskDisplayTitle(
  taskTitle: string,
  tenderName: string | null | undefined
): string {
  const title = taskTitle ?? "";
  const name = (tenderName ?? "").trim();
  if (!name) return title;
  for (const sep of [" — ", " – ", " - "]) {
    const suffix = `${sep}${name}`;
    if (title.endsWith(suffix)) {
      return title.slice(0, title.length - suffix.length);
    }
  }
  return title;
}
