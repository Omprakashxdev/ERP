import { isProgressClientViewer } from "@/lib/progress-access";
import { withPermission, type ActionResult, type SessionUser } from "./wrapper";

export const CLIENT_VIEW_ONLY_ERROR =
  "Client View-Only Mode — you can browse progress but cannot make changes.";

/**
 * withPermission for the Progress App with Client View-Only enforcement:
 * every non-read action is rejected for a user whose only progress
 * assignments are CLIENT ones. The UI hides edit controls for such users;
 * this is the server-side guarantee.
 */
export function withProgressPermission<T>(
  actionName: "create" | "update" | "delete",
  fn: (user: SessionUser) => Promise<T>
): Promise<ActionResult<T>> {
  return withPermission("progressApp", actionName, async (user) => {
    if (await isProgressClientViewer(user)) throw new Error(CLIENT_VIEW_ONLY_ERROR);
    return fn(user);
  });
}
