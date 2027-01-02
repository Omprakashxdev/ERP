import { prisma } from "@/lib/prisma";
import { hasPermissionWithOverrides } from "@/lib/authz";

export async function registerRecipients() {
  const [staff, users] = await Promise.all([
    prisma.staff.findMany({
      where: { isActive: true },
      select: { id: true, name: true, employeeCode: true, previousEmployeeCode: true, email: true },
      orderBy: { name: "asc" },
    }),
    prisma.user.findMany({ where: { isActive: true }, select: { id: true, email: true, role: true } }),
  ]);
  const linked = await Promise.all(staff.map(async ({ email, ...person }) => {
    const key = email?.toLowerCase();
    const matches = key && staff.filter(s => s.email?.toLowerCase() === key).length === 1
      ? users.filter(u => u.email.toLowerCase() === key) : [];
    const login = matches.length === 1 ? matches[0] : null;
    const accessible = login && await hasPermissionWithOverrides(login.role, "inOutRegister", "read", login.id)
      && await hasPermissionWithOverrides(login.role, "notifications", "read", login.id);
    return { ...person, userId: accessible ? login.id : null, restricted: !!login && !accessible };
  }));
  return linked.map(person => ({
    ...person,
    blocked: person.restricted || (!person.userId && linked.some(other =>
      other.userId && other.name.trim().toLowerCase() === person.name.trim().toLowerCase())),
  }));
}

export type Recipients = Awaited<ReturnType<typeof registerRecipients>>;

export function validateRecipients(directory: Recipients, ids: string[]) {
  for (const id of ids) {
    const person = directory.find(s => s.id === id);
    if (!person || person.blocked) {
      throw new Error("Recipient inactive, missing access or has a login-linked namesake. Verify employee code and login before assigning.");
    }
  }
}

export function importRecipient(directory: Recipients, raw: unknown, data: Record<string, unknown>, warn: (message: string) => void) {
  const key = String(raw ?? "").trim().toLowerCase();
  delete data.actionSuggestedStaffId;
  if (!key) return;
  const matches = directory.filter(s => [s.name, s.employeeCode, s.previousEmployeeCode]
    .some(value => value?.trim().toLowerCase() === key));
  if (matches.length !== 1 || matches[0].blocked) {
    warn("Unknown or ambiguous actionSuggestedStaff; left blank. Use a verified employee code.");
    return;
  }
  data.actionSuggestedStaffId = matches[0].id;
  if (!matches[0].userId) warn("actionSuggestedStaff has no linked login; no in-app alert.");
}
