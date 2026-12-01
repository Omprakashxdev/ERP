import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ExportImportPanel } from "./export-import-panel";
import { NotificationsPanel } from "./notifications-panel";
import { AuditLogPanel } from "./audit-log-panel";
import { UserManagementPanel } from "./user-management-panel";
import { Settings, Download, Bell, Shield, Users, Network } from "lucide-react";
import { OrgChartPanel } from "./org-chart-panel";

export default async function SettingsPage() {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  const userId = session.user.id;
  const userRole = session.user.role;

  const canViewSettings = await hasPermissionWithOverrides(
    userRole,
    "settings",
    "read",
    userId
  );

  if (!canViewSettings) {
    redirect("/dashboard");
  }

  const [
    canExportImport,
    canManageNotifications,
    canViewAuditLog,
    canManageUsers,
    canEditOrgChart,
  ] = await Promise.all([
    hasPermissionWithOverrides(userRole, "exportImport", "read", userId),
    hasPermissionWithOverrides(userRole, "notifications", "read", userId),
    hasPermissionWithOverrides(userRole, "auditLog", "read", userId),
    hasPermissionWithOverrides(userRole, "userManagement", "read", userId),
    hasPermissionWithOverrides(userRole, "settings", "update", userId),
  ]);

  const canViewOrgChart = true;

  const defaultTab = canExportImport
    ? "export"
    : canManageNotifications
      ? "notifications"
      : canViewAuditLog
        ? "audit"
        : canManageUsers
          ? "users"
          : "orgchart";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-zinc-900 text-white">
          <Settings className="h-4 w-4" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
          <p className="text-sm text-zinc-500">
            Manage exports, notifications, audit logs, and users
          </p>
        </div>
      </div>

      <Tabs defaultValue={defaultTab}>
        <TabsList className="flex-wrap h-auto">
          {canExportImport && (
            <TabsTrigger value="export">
              <Download className="mr-1.5 h-3.5 w-3.5" />
              Export / Import
            </TabsTrigger>
          )}
          {canManageNotifications && (
            <TabsTrigger value="notifications">
              <Bell className="mr-1.5 h-3.5 w-3.5" />
              Notifications
            </TabsTrigger>
          )}
          {canViewAuditLog && (
            <TabsTrigger value="audit">
              <Shield className="mr-1.5 h-3.5 w-3.5" />
              Audit Log
            </TabsTrigger>
          )}
          {canManageUsers && (
            <TabsTrigger value="users">
              <Users className="mr-1.5 h-3.5 w-3.5" />
              Users
            </TabsTrigger>
          )}
          {canViewOrgChart && (
            <TabsTrigger value="orgchart">
              <Network className="mr-1.5 h-3.5 w-3.5" />
              Org Chart
            </TabsTrigger>
          )}
        </TabsList>

        {canExportImport && (
          <TabsContent value="export">
            <Card className="shadow-sm">
              <CardContent className="p-4">
                <ExportImportPanel />
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {canManageNotifications && (
          <TabsContent value="notifications">
            <Card className="shadow-sm">
              <CardContent className="p-4">
                <NotificationsPanel />
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {canViewAuditLog && (
          <TabsContent value="audit">
            <Card className="shadow-sm">
              <CardContent className="p-4">
                <AuditLogPanel />
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {canManageUsers && (
          <TabsContent value="users">
            <Card className="shadow-sm">
              <CardContent className="p-4">
                <UserManagementPanel />
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {canViewOrgChart && (
          <TabsContent value="orgchart">
            <Card className="shadow-sm">
              <CardContent className="p-4">
                <OrgChartPanel canEdit={canEditOrgChart} />
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
