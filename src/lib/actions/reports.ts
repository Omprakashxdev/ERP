"use server";

import { withPermission, audit, ActionResult } from "./wrapper";
import { hasPermissionWithOverrides } from "@/lib/authz";
import {
  runReport as runReportEngine,
  ReportFilterParams,
  resourceForReportId,
} from "@/lib/reports";
import { resolveTadaScope } from "@/lib/tada-visibility";

export async function runReportAction(
  reportId: string,
  params?: ReportFilterParams
): Promise<ActionResult<{ columns: string[]; rows: Record<string, unknown>[]; summary?: Record<string, number> }>> {
  return withPermission("reports", "read", async (user) => {
    const resource = resourceForReportId(reportId);
    if (!resource) {
      throw new Error("Unknown report");
    }
    if (
      !(await hasPermissionWithOverrides(user.role, resource, "read", user.id))
    ) {
      throw new Error("Forbidden");
    }
    const tada = reportId.startsWith("tada-") ? await resolveTadaScope(user) : null;
    const result = await runReportEngine(reportId, params, { tada });
    await audit(user.id, "read", "Report", reportId, { groupBy: params?.groupBy, clientId: params?.clientId, staffId: params?.staffId });
    return result;
  });
}
