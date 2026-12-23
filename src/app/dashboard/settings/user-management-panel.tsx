"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  getUsers,
  updateUserRole,
  toggleUserActive,
} from "@/lib/actions/audit-log";
import {
  createUser,
  getPendingRegistrations,
  approveRegistration,
  rejectRegistration,
  getRegionsForForm,
  getStaffForForm,
} from "@/lib/actions/user-management";
import {
  getUserModulePermissions,
  setUserModulePermission,
  setAllUserModulePermissions,
  type UserModulePermissionRow,
} from "@/lib/actions/permissions";
import {
  MODULE_ACCESS_GROUPS,
  REPORTS_RESOURCE,
  detectAccessPreset,
  presetToActions,
  buildAccessSummary,
} from "@/lib/module-access-ui";
import {
  Users,
  Loader2,
  UserCheck,
  UserX,
  UserPlus,
  CheckCircle,
  XCircle,
  Clock,
  Pencil,
} from "lucide-react";
import { toast } from "sonner";

interface UserRow {
  id: string;
  email: string;
  name: string | null;
  role: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  _count?: { modulePermissions: number };
}

interface RegistrationRow {
  id: string;
  name: string;
  email: string;
  employeeCode: string | null;
  designation: string | null;
  region: { name: string } | null;
  reportingManager: { name: string; designation: string | null } | null;
  createdAt: Date;
}

interface RegionOption {
  id: string;
  name: string;
}

interface StaffOption {
  id: string;
  name: string;
  designation: string | null;
}

export function UserManagementPanel() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [registrations, setRegistrations] = useState<RegistrationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<RegistrationRow | null>(null);

  const [cuName, setCuName] = useState("");
  const [cuEmail, setCuEmail] = useState("");
  const [cuPassword, setCuPassword] = useState("");
  const [cuRole, setCuRole] = useState("STAFF");
  const [cuDesignation, setCuDesignation] = useState("");
  const [cuRegionId, setCuRegionId] = useState("");
  const [cuManagerId, setCuManagerId] = useState("");
  const [cuLoading, setCuLoading] = useState(false);
  const [regions, setRegions] = useState<RegionOption[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectLoading, setRejectLoading] = useState(false);

  const [editTarget, setEditTarget] = useState<UserRow | null>(null);
  const [moduleRows, setModuleRows] = useState<UserModulePermissionRow[]>([]);
  const [moduleLoading, setModuleLoading] = useState(false);
  const [moduleSaving, setModuleSaving] = useState<string | null>(null);
  const [editRoleSaving, setEditRoleSaving] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [bulkConfirm, setBulkConfirm] = useState<null | "off" | "reset">(null);
  const [bulkSaving, setBulkSaving] = useState(false);

  async function openEditUser(user: UserRow) {
    setEditTarget(user);
    setModuleRows([]);
    setModuleLoading(true);
    setShowAdvanced(false);
    setBulkConfirm(null);
    const res = await getUserModulePermissions(user.id);
    if (res.success && res.data) {
      setModuleRows(res.data.modules);
    } else {
      toast.error(res.error ?? "Failed to load module access");
      setEditTarget(null);
    }
    setModuleLoading(false);
  }

  async function handleEditRoleChange(newRole: string) {
    if (!editTarget || newRole === editTarget.role) return;
    setEditRoleSaving(true);
    try {
      const res = await updateUserRole(
        editTarget.id,
        newRole as "ADMIN" | "MANAGER" | "STAFF" | "AUDITOR"
      );
      if (!res.success) {
        toast.error(res.error ?? "Failed to update role");
        return;
      }
      setEditTarget({ ...editTarget, role: newRole });
      const refreshed = await getUserModulePermissions(editTarget.id);
      if (refreshed.success && refreshed.data) {
        setModuleRows(refreshed.data.modules);
      }
      fetchAll();
    } catch {
      toast.error("Failed to update role");
    } finally {
      setEditRoleSaving(false);
    }
  }

  async function handleModuleChange(
    resource: string,
    allowedActions: string[] | null
  ) {
    if (!editTarget) return;
    setModuleSaving(resource);
    try {
      const res = await setUserModulePermission(
        editTarget.id,
        resource,
        allowedActions
      );
      if (res.success) {
        toast.success("Module access updated");
        const refreshed = await getUserModulePermissions(editTarget.id);
        if (refreshed.success && refreshed.data) {
          setModuleRows(refreshed.data.modules);
        }
        fetchAll();
      } else {
        toast.error(res.error ?? "Failed to update module access");
      }
    } catch {
      toast.error("Failed to update module access");
    } finally {
      setModuleSaving(null);
    }
  }

  async function handleBulkAccess(kind: "off" | "reset") {
    if (!editTarget) return;
    if (bulkConfirm !== kind) {
      setBulkConfirm(kind);
      return;
    }
    setBulkConfirm(null);
    setBulkSaving(true);
    try {
      const res = await setAllUserModulePermissions(
        editTarget.id,
        kind === "off" ? [] : null
      );
      if (res.success) {
        toast.success(
          kind === "off"
            ? "All modules turned off for this user"
            : "Module access reset to role defaults"
        );
        const refreshed = await getUserModulePermissions(editTarget.id);
        if (refreshed.success && refreshed.data) {
          setModuleRows(refreshed.data.modules);
        }
        fetchAll();
      } else {
        toast.error(res.error ?? "Failed to update module access");
      }
    } catch {
      toast.error("Failed to update module access");
    } finally {
      setBulkSaving(false);
    }
  }

  const fetchAll = useCallback(async () => {
    setLoading(true);
    const [usersRes, regRes, regionsRes, staffRes] = await Promise.all([
      getUsers(),
      getPendingRegistrations(),
      getRegionsForForm(),
      getStaffForForm(),
    ]);
    if (usersRes.success && usersRes.data) setUsers(usersRes.data as UserRow[]);
    if (regRes.success && regRes.data) setRegistrations(regRes.data as RegistrationRow[]);
    if (regionsRes.success && regionsRes.data) setRegions(regionsRes.data as RegionOption[]);
    if (staffRes.success && staffRes.data) setStaff(staffRes.data as StaffOption[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  async function handleRoleChange(userId: string, newRole: string) {
    setActionLoading(`role-${userId}`);
    try {
      const res = await updateUserRole(userId, newRole as "ADMIN" | "MANAGER" | "STAFF" | "AUDITOR");
      if (!res.success) {
        toast.error(res.error ?? "Failed to update role");
        return;
      }
      fetchAll();
    } catch {
      toast.error("Failed to update role");
    } finally {
      setActionLoading(null);
    }
  }

  async function handleToggleActive(userId: string) {
    setActionLoading(`toggle-${userId}`);
    try {
      const res = await toggleUserActive(userId);
      if (!res.success) {
        toast.error(res.error ?? "Failed to toggle user status");
        return;
      }
      fetchAll();
    } catch {
      toast.error("Failed to toggle user status");
    } finally {
      setActionLoading(null);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setCuLoading(true);
    try {
      const res = await createUser({
        name: cuName,
        email: cuEmail,
        password: cuPassword,
        role: cuRole as "ADMIN" | "MANAGER" | "STAFF" | "AUDITOR",
        designation: cuDesignation || undefined,
        regionId: cuRegionId || undefined,
        reportingManagerId: cuManagerId || undefined,
      });
      if (res.success) {
        toast.success("User created successfully");
        setCreateOpen(false);
        setCuName(""); setCuEmail(""); setCuPassword(""); setCuRole("STAFF");
        setCuDesignation(""); setCuRegionId(""); setCuManagerId("");
        fetchAll();
      } else {
        toast.error(res.error ?? "Failed to create user");
      }
    } catch {
      toast.error("Failed to create user");
    } finally {
      setCuLoading(false);
    }
  }

  async function handleApprove(regId: string, role: string = "STAFF") {
    setActionLoading(`approve-${regId}`);
    try {
      const res = await approveRegistration(regId, role as "ADMIN" | "MANAGER" | "STAFF" | "AUDITOR");
      if (res.success) {
        toast.success("Registration approved — user account created");
        fetchAll();
      } else {
        toast.error(res.error ?? "Failed to approve registration");
      }
    } catch {
      toast.error("Failed to approve registration");
    } finally {
      setActionLoading(null);
    }
  }

  async function handleReject(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget) return;
    setRejectLoading(true);
    try {
      const res = await rejectRegistration(rejectTarget.id, rejectReason || undefined);
      if (res.success) {
        toast.success("Registration rejected");
        setRejectTarget(null);
        setRejectReason("");
        fetchAll();
      } else {
        toast.error(res.error ?? "Failed to reject registration");
      }
    } catch {
      toast.error("Failed to reject registration");
    } finally {
      setRejectLoading(false);
    }
  }

  function roleColor(role: string): string {
    switch (role) {
      case "ADMIN": return "text-purple-700 bg-purple-50";
      case "MANAGER": return "text-blue-700 bg-blue-50";
      case "STAFF": return "text-zinc-600 bg-zinc-50";
      case "AUDITOR": return "text-amber-700 bg-amber-50";
      default: return "text-zinc-600 bg-zinc-50";
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-medium text-zinc-700">User Management</h3>
          <p className="text-xs text-zinc-500">
            Manage user accounts, roles, and registration approvals.
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <UserPlus className="mr-1.5 h-3.5 w-3.5" />
          Create User
        </Button>
      </div>

      {registrations.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-amber-600" />
            <h4 className="text-sm font-medium text-amber-700">
              Pending Registration Approvals ({registrations.length})
            </h4>
          </div>
          <Card className="overflow-hidden border-amber-200 shadow-sm">
            <div className="max-h-[40vh] overflow-auto">
              <Table className="text-xs">
                <TableHeader className="sticky top-0 z-10 bg-white">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="whitespace-nowrap">Name</TableHead>
                    <TableHead className="whitespace-nowrap">Email</TableHead>
                    <TableHead className="whitespace-nowrap">Emp Code</TableHead>
                    <TableHead className="whitespace-nowrap">Designation</TableHead>
                    <TableHead className="whitespace-nowrap">Region</TableHead>
                    <TableHead className="whitespace-nowrap">Reporting To</TableHead>
                    <TableHead className="whitespace-nowrap">Requested</TableHead>
                    <TableHead className="whitespace-nowrap text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {registrations.map((reg) => (
                    <TableRow key={reg.id}>
                      <TableCell className="font-medium">{reg.name}</TableCell>
                      <TableCell className="whitespace-nowrap">{reg.email}</TableCell>
                      <TableCell className="whitespace-nowrap">{reg.employeeCode ?? "—"}</TableCell>
                      <TableCell className="whitespace-nowrap">{reg.designation ?? "—"}</TableCell>
                      <TableCell className="whitespace-nowrap">{reg.region?.name ?? "—"}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {reg.reportingManager?.name ?? "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-zinc-500">
                        {new Date(reg.createdAt).toLocaleDateString("en-IN")}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 p-0"
                            onClick={() => handleApprove(reg.id, "STAFF")}
                            disabled={actionLoading === `approve-${reg.id}`}
                            title="Approve as Staff"
                          >
                            {actionLoading === `approve-${reg.id}` ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 p-0"
                            onClick={() => setRejectTarget(reg)}
                            title="Reject"
                          >
                            <XCircle className="h-3.5 w-3.5 text-red-500" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        </div>
      )}

      <Card className="overflow-hidden shadow-sm">
        {loading ? (
          <CardContent className="flex items-center justify-center py-12">
            <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
          </CardContent>
        ) : users.length === 0 ? (
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Users className="h-10 w-10 text-zinc-300" />
            <p className="mt-2 text-sm text-zinc-500">No users found.</p>
          </CardContent>
        ) : (
          <div className="max-h-[50vh] overflow-auto">
            <Table className="text-xs">
              <TableHeader className="sticky top-0 z-10 bg-white">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="whitespace-nowrap">Name</TableHead>
                  <TableHead className="whitespace-nowrap">Email</TableHead>
                  <TableHead className="whitespace-nowrap">Role</TableHead>
                  <TableHead className="whitespace-nowrap">Status</TableHead>
                  <TableHead className="whitespace-nowrap">Last login</TableHead>
                  <TableHead className="whitespace-nowrap text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="font-medium">{user.name ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">{user.email}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <Select
                          value={user.role}
                          onValueChange={(v) => handleRoleChange(user.id, v ?? user.role)}
                        >
                          <SelectTrigger className="h-7 min-h-[36px] w-28" size="sm" aria-label={`Role for ${user.name}`}>
                            <span className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${roleColor(user.role)}`}>
                              {user.role}
                            </span>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ADMIN">Admin</SelectItem>
                            <SelectItem value="MANAGER">Manager</SelectItem>
                            <SelectItem value="STAFF">Staff</SelectItem>
                            <SelectItem value="AUDITOR">Auditor</SelectItem>
                          </SelectContent>
                        </Select>
                        {(user._count?.modulePermissions ?? 0) > 0 && (
                          <Badge
                            variant="outline"
                            className="text-xs text-zinc-500"
                            title="Has custom module overrides"
                          >
                            Custom
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant={user.isActive ? "secondary" : "outline"}>
                        {user.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-zinc-500">
                      {user.lastLoginAt
                        ? new Date(user.lastLoginAt).toLocaleDateString("en-IN")
                        : "Never"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 p-0"
                          onClick={() => openEditUser(user)}
                          title="Edit user & module access"
                        >
                          <Pencil className="h-3.5 w-3.5 text-blue-600" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 p-0"
                          onClick={() => handleToggleActive(user.id)}
                          disabled={actionLoading === `toggle-${user.id}`}
                          title={user.isActive ? "Deactivate user" : "Activate user"}
                        >
                          {actionLoading === `toggle-${user.id}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : user.isActive ? (
                            <UserX className="h-3.5 w-3.5 text-red-500" />
                          ) : (
                            <UserCheck className="h-3.5 w-3.5 text-emerald-500" />
                          )}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      {createOpen && (
        <Dialog open onOpenChange={(open) => !open && setCreateOpen(false)}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Create New User</DialogTitle>
              <DialogDescription>
                Create a user account and staff profile. The user will be able to log in immediately.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreateUser} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Full Name *</Label>
                  <Input value={cuName} onChange={(e) => setCuName(e.target.value)} required />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Email *</Label>
                  <Input type="email" value={cuEmail} onChange={(e) => setCuEmail(e.target.value)} required />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Password *</Label>
                  <Input type="password" value={cuPassword} onChange={(e) => setCuPassword(e.target.value)} required minLength={8} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Role</Label>
                  <Select value={cuRole} onValueChange={(v) => setCuRole(v ?? "STAFF")}>
                    <SelectTrigger className="w-full" size="sm" aria-label="Select role">
                      <SelectValue placeholder="Select role" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ADMIN">Admin</SelectItem>
                      <SelectItem value="MANAGER">Manager</SelectItem>
                      <SelectItem value="STAFF">Staff</SelectItem>
                      <SelectItem value="AUDITOR">Auditor</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Employee Code</Label>
                  <div className="flex h-8 items-center rounded-md border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-500">
                    Automatically generated when saved
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Designation</Label>
                  <Input value={cuDesignation} onChange={(e) => setCuDesignation(e.target.value)} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Region</Label>
                  <Select value={cuRegionId} onValueChange={(v) => setCuRegionId(v ?? "")}>
                    <SelectTrigger className="w-full" size="sm" aria-label="Select region">
                      <SelectValue placeholder="Select region">
                        {(value: string) =>
                          regions.find((r) => r.id === value)?.name ?? "Select region"
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {regions.map((r) => (
                        <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Reporting Manager</Label>
                  <Select value={cuManagerId} onValueChange={(v) => setCuManagerId(v ?? "")}>
                    <SelectTrigger className="w-full" size="sm">
                      <SelectValue placeholder="Select manager">
                        {(value: string) => {
                          const s = staff.find((x) => x.id === value);
                          if (!s) return "Select manager";
                          return s.designation ? `${s.name} (${s.designation})` : s.name;
                        }}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {staff.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}{s.designation ? ` (${s.designation})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setCreateOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={cuLoading}>
                  {cuLoading && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  Create User
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {rejectTarget && (
        <Dialog open onOpenChange={(open) => !open && setRejectTarget(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Reject Registration</DialogTitle>
              <DialogDescription>
                Reject registration request from {rejectTarget.name} ({rejectTarget.email})
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleReject} className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">Reason (optional)</Label>
                <Textarea
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Reason for rejection..."
                  rows={3}
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setRejectTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="destructive" size="sm" disabled={rejectLoading}>
                  {rejectLoading && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  Reject
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {editTarget && (
        <Dialog open onOpenChange={(open) => !open && setEditTarget(null)}>
          <DialogContent className="sm:max-w-4xl">
            <DialogHeader>
              <DialogTitle>Edit User</DialogTitle>
              <DialogDescription>
                Update account details and override module access for this
                user only.
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-2 gap-3 rounded-md border border-zinc-200 bg-zinc-50/50 p-3">
              <div className="space-y-1">
                <Label className="text-xs">Name</Label>
                <div className="flex h-8 items-center rounded-md border border-zinc-200 bg-white px-3 text-xs">
                  {editTarget.name ?? "—"}
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Email</Label>
                <div className="flex h-8 items-center rounded-md border border-zinc-200 bg-white px-3 text-xs">
                  {editTarget.email}
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Role</Label>
                <Select
                  value={editTarget.role}
                  onValueChange={(v) => handleEditRoleChange(v ?? editTarget.role)}
                  disabled={editRoleSaving}
                >
                  <SelectTrigger className="h-8 w-full" size="sm" aria-label={`Role for ${editTarget.name}`}>
                    <span className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${roleColor(editTarget.role)}`}>
                      {editRoleSaving ? "Saving…" : editTarget.role}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ADMIN">Admin</SelectItem>
                    <SelectItem value="MANAGER">Manager</SelectItem>
                    <SelectItem value="STAFF">Staff</SelectItem>
                    <SelectItem value="AUDITOR">Auditor</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Status</Label>
                <div className="flex h-8 items-center">
                  <Badge variant={editTarget.isActive ? "secondary" : "outline"}>
                    {editTarget.isActive ? "Active" : "Inactive"}
                  </Badge>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-medium text-zinc-700">
                  Module Access
                </h3>
                <p className="text-xs text-zinc-500">
                  Defaults come from the {editTarget.role} role. Changes here
                  apply to this user only.
                </p>
              </div>
              {editTarget.role === "ADMIN" ? (
                <p className="rounded-md border border-purple-200 bg-purple-50 px-3 py-2 text-xs text-purple-700">
                  Admins always have full access to every module — overrides do
                  not apply.
                </p>
              ) : moduleLoading ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
                </div>
              ) : (
                <>
                  {(() => {
                    const reportsRow = moduleRows.find(
                      (r) => r.resource === REPORTS_RESOURCE
                    );
                    const reportsOn =
                      reportsRow?.effective.includes("read") ?? false;
                    const opsFinance = new Set([
                      ...MODULE_ACCESS_GROUPS[0].resources,
                      ...MODULE_ACCESS_GROUPS[1].resources,
                    ]);
                    const anyOpsOn = moduleRows.some(
                      (m) => opsFinance.has(m.resource) && m.effective.includes("read")
                    );
                    return (
                      <>
                        <label className="flex cursor-pointer items-start gap-3 rounded-md border-2 border-teal-200 bg-teal-50/60 p-3">
                          <input
                            type="checkbox"
                            className="mt-0.5 h-5 w-5 shrink-0 accent-teal-600"
                            checked={reportsOn}
                            disabled={moduleSaving === REPORTS_RESOURCE}
                            onChange={(e) =>
                              handleModuleChange(
                                REPORTS_RESOURCE,
                                e.target.checked ? ["read"] : []
                              )
                            }
                          />
                          <span>
                            <span className="block text-[15px] font-medium text-zinc-800">
                              Allow user to view Reports &amp; Dashboard Summary
                              for their assigned modules
                            </span>
                            <span className="block text-xs text-zinc-500">
                              Reports automatically show only the modules
                              enabled below.
                            </span>
                          </span>
                        </label>
                        {!reportsOn && anyOpsOn && (
                          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                            Reports is currently OFF — turn it ON above if this
                            user needs to view reports for these modules.
                          </p>
                        )}
                      </>
                    );
                  })()}

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      className="h-10 px-3 text-sm text-red-700 border-red-200 hover:bg-red-50"
                      disabled={bulkSaving}
                      onClick={() => handleBulkAccess("off")}
                    >
                      {bulkSaving ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : bulkConfirm === "off" ? (
                        "Are you sure? Click again"
                      ) : (
                        "Turn Off All Modules"
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      className="h-10 px-3 text-sm"
                      disabled={bulkSaving}
                      onClick={() => handleBulkAccess("reset")}
                    >
                      {bulkSaving ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : bulkConfirm === "reset" ? (
                        "Are you sure? Click again"
                      ) : (
                        "Reset to Role Defaults"
                      )}
                    </Button>
                    <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm text-zinc-600">
                      <input
                        type="checkbox"
                        className="h-5 w-5 accent-teal-600"
                        checked={showAdvanced}
                        onChange={(e) => setShowAdvanced(e.target.checked)}
                      />
                      Show Advanced Controls (C/R/U/D/A)
                    </label>
                  </div>

                  <div className="max-h-[45vh] space-y-5 overflow-auto rounded-md border border-zinc-200 p-3">
                    {MODULE_ACCESS_GROUPS.map((group) => (
                      <div key={group.key}>
                        <div className="mb-2">
                          <h5 className="text-[15px] font-semibold text-zinc-800">
                            {group.title}
                          </h5>
                          <p className="text-xs text-zinc-500">{group.blurb}</p>
                        </div>
                        <Table className="text-sm">
                          <TableBody>
                            {group.resources.map((res) => {
                              const m = moduleRows.find(
                                (r) => r.resource === res
                              );
                              if (!m) return null;
                              const preset = detectAccessPreset(
                                m.effective,
                                res
                              );
                              const saving = moduleSaving === res;
                              return (
                                <TableRow key={res}>
                                  <TableCell className="align-top">
                                    <div className="text-[14px] font-medium text-zinc-800">
                                      {m.label}
                                    </div>
                                    <div className="text-xs text-zinc-500">
                                      {m.effective.length === 0
                                        ? "No access"
                                        : m.effective.join(", ")}
                                      {m.override !== null && (
                                        <span className="ml-1 text-teal-700">
                                          (custom override)
                                        </span>
                                      )}
                                    </div>
                                  </TableCell>
                                  <TableCell className="align-top">
                                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                                      {(
                                        [
                                          ["none", "No Access"],
                                          ["view", "View Only"],
                                          ["full", "Full Access"],
                                        ] as const
                                      ).map(([p, label]) => {
                                        const active = preset === p;
                                        const color =
                                          p === "none"
                                            ? "border-red-500 bg-red-50 text-red-700"
                                            : p === "view"
                                              ? "border-blue-500 bg-blue-50 text-blue-700"
                                              : "border-green-600 bg-green-50 text-green-700";
                                        return (
                                          <button
                                            key={p}
                                            type="button"
                                            disabled={saving}
                                            onClick={() => {
                                              const next = presetToActions(
                                                p,
                                                res
                                              );
                                              const same =
                                                next.length ===
                                                  m.roleDefault.length &&
                                                next.every((a) =>
                                                  m.roleDefault.includes(a)
                                                );
                                              handleModuleChange(
                                                res,
                                                same ? null : next
                                              );
                                            }}
                                            className={`min-h-[40px] min-w-[92px] rounded-md border-2 px-3 text-[14px] font-medium transition-colors disabled:opacity-50 ${
                                              active
                                                ? color
                                                : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300"
                                            }`}
                                          >
                                            {saving ? "…" : label}
                                          </button>
                                        );
                                      })}
                                      {preset === "custom" && (
                                        <Badge
                                          variant="secondary"
                                          className="text-xs"
                                        >
                                          Custom
                                        </Badge>
                                      )}
                                      {m.override !== null && (
                                        <button
                                          type="button"
                                          className="px-2 text-xs text-zinc-500 underline hover:text-zinc-700"
                                          disabled={saving}
                                          onClick={() =>
                                            handleModuleChange(res, null)
                                          }
                                        >
                                          Reset
                                        </button>
                                      )}
                                    </div>
                                    {showAdvanced && (
                                      <div className="mt-1.5 flex items-center justify-end gap-1">
                                        {[
                                          "create",
                                          "read",
                                          "update",
                                          "delete",
                                          "admin",
                                        ].map((action) => {
                                          const on =
                                            m.effective.includes(action);
                                          return (
                                            <button
                                              key={action}
                                              type="button"
                                              title={action}
                                              disabled={saving}
                                              onClick={() => {
                                                const next = on
                                                  ? m.effective.filter(
                                                      (a) => a !== action
                                                    )
                                                  : [...m.effective, action];
                                                const same =
                                                  next.length ===
                                                    m.roleDefault.length &&
                                                  next.every((a) =>
                                                    m.roleDefault.includes(a)
                                                  );
                                                handleModuleChange(
                                                  res,
                                                  same ? null : next
                                                );
                                              }}
                                              className={`h-6 w-6 rounded border text-[9px] font-semibold uppercase transition-colors disabled:opacity-50 ${
                                                on
                                                  ? "border-teal-600 bg-teal-600 text-white"
                                                  : "border-zinc-300 bg-white text-zinc-500 hover:border-zinc-400"
                                              }`}
                                            >
                                              {action[0]}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-[14px] text-zinc-700">
                    <span className="font-medium">Summary: </span>
                    {buildAccessSummary(
                      editTarget.name ?? editTarget.email,
                      moduleRows
                    )}
                  </div>
                </>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
