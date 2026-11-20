/**
 * Keeps the Client and Project pickers consistent: when no client filter is
 * chosen ("All clients"), picking a project adopts that project's client so
 * the two stay synchronized. An explicitly chosen client is never overridden.
 */
export function resolveClientAfterProjectPick(
  currentClientId: string,
  pickedProjectClientId: string | null | undefined
): string {
  return !currentClientId && pickedProjectClientId
    ? pickedProjectClientId
    : currentClientId;
}
