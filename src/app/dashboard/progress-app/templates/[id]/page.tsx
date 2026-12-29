import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { isProgressClientViewer } from "@/lib/progress-access";
import { getProgressTemplateById } from "@/lib/actions/progress-activity";
import { serialize } from "@/lib/utils";
import { TemplateWorkspace } from "@/components/progress-workspace/template-workspace";

export const metadata = {
  title: "Template — Progress App — SAEC ERP",
};

interface ChecklistUsage {
  id: string;
  templateVersion: number;
  assignedAt: string | Date;
  room: {
    id: string;
    roomName: string;
    flat: {
      flatNumber: string;
      floor: {
        floorIdentifier: string;
        wing: { code: string; site: { siteName: string } };
      };
    };
  };
  _count: { activities: number };
}

export default async function TemplateDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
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

  const { id } = await params;
  // Client View-Only users never see edit / create / upload controls.
  const canManage =
    !(await isProgressClientViewer(session.user)) &&
    (await hasPermissionWithOverrides(session.user.role, "progressApp", "create", session.user.id));

  const result = await getProgressTemplateById(id);
  if (!result.success || !result.data) {
    notFound();
  }

  const template = result.data as {
    id: string;
    name: string;
    description?: string | null;
    version: number;
    isActive: boolean;
    createdAt: string | Date;
    items: unknown[];
    checklists: ChecklistUsage[];
  };

  return (
    <TemplateWorkspace
      template={
        serialize({
          id: template.id,
          name: template.name,
          description: template.description,
          version: template.version,
          isActive: template.isActive,
        }) as never
      }
      items={serialize(template.items) as never[]}
      checklists={serialize(template.checklists) as never[]}
      canManage={canManage}
    />
  );
}
