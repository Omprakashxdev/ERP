import { Eye } from "lucide-react";
import { auth } from "@/lib/auth";
import { isProgressClientViewer } from "@/lib/progress-access";

/**
 * Progress App shell — shows a calm "Client View-Only Mode" badge for
 * client logins. Edit controls are hidden by each page (canManage) and
 * every mutation is rejected server-side (withProgressPermission).
 */
export default async function ProgressAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  const clientViewOnly = session?.user ? await isProgressClientViewer(session.user) : false;
  return (
    <>
      {clientViewOnly && (
        <div className="mx-auto mb-4 flex max-w-7xl items-center gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-[15px] text-sky-900">
          <Eye className="h-5 w-5 shrink-0" aria-hidden />
          <span className="font-semibold">Client View-Only Mode</span>
          <span className="text-sky-800">
            You can browse plans, progress and photos. Changes are made by the project team.
          </span>
        </div>
      )}
      {children}
    </>
  );
}
