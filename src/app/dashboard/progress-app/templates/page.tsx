import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { isProgressClientViewer } from "@/lib/progress-access";
import { getProgressTemplates } from "@/lib/actions/progress-activity";
import { serialize } from "@/lib/utils";
import { TemplatesWorkspace } from "@/components/progress-workspace/templates-workspace";

export const metadata = {
  title: "Checklist Templates — Progress App — SAEC ERP",
};

export default async function ProgressTemplatesPage() {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  if (
    !(await hasPermissionWithOverrides(
      session.user.role,
      "progressApp",
      "read",
      session.user.id
    ))
  ) {
    redirect("/dashboard");
  }
  // Client View-Only users never see edit / create / upload controls.
  const canManage =
    !(await isProgressClientViewer(session.user)) &&
    (await hasPermissionWithOverrides(session.user.role, "progressApp", "create", session.user.id));

  const result = await getProgressTemplates();
  const templates = result.success ? (result.data ?? []) : [];

  return (
    <TemplatesWorkspace
      rows={serialize(templates) as never[]}
      canManage={canManage}
    />
  );
}
