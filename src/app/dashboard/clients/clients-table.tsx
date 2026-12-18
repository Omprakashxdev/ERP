"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { createClient, updateClient, deleteClient } from "@/lib/actions/client";
import { findClientDuplicates } from "@/lib/actions/duplicates";
import { DuplicateConfirmDialog } from "@/components/duplicate-confirm-dialog";
import type { DuplicateMatch } from "@/lib/duplicate-check";
import { Plus, Pencil, Loader2, X, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ErrorBanner, useErrorHandler } from "@/components/error-handling";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import { ColumnVisibilityMenu } from "@/components/ui/column-visibility-menu";
import type { GridColumnDef } from "@/lib/column-visibility";

interface ClientContact {
  id?: string;
  name: string;
  email: string | null;
  phone: string | null;
}

interface ClientRow {
  id: string;
  name: string;
  abbreviation: string | null;
  address: string | null;
  gstNumber: string | null;
  panNumber: string | null;
  phone: string | null;
  website: string | null;
  contacts: ClientContact[];
  _count: { projects: number };
}

interface ClientsTableProps {
  clients: ClientRow[];
  canManage: boolean;
}


const CLIENT_COLUMNS: GridColumnDef[] = [
  {
    key: "client",
    label: "Client",
    locked: true
  },
  {
    key: "abbreviation",
    label: "Abbreviation"
  },
  {
    key: "address",
    label: "Address"
  },
  {
    key: "projects",
    label: "Projects"
  },
  {
    key: "contacts",
    label: "Contacts"
  },
  {
    key: "actions",
    label: "Actions",
    locked: true
  }
];
export function ClientsTable({ clients, canManage }: ClientsTableProps) {
  const router = useRouter();
  const visibility = useColumnVisibility("clients", CLIENT_COLUMNS);

  const [search, setSearch] = useState("");
  const [selectedClient, setSelectedClient] = useState<ClientRow | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ClientRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    const res = await deleteClient({ id: deleteTarget.id });
    setDeleting(false);
    if (res.success) {
      setDeleteTarget(null);
      toast.success("Client deleted");
      router.refresh();
    } else {
      setDeleteError(res.error ?? "Could not delete this client.");
    }
  }

  const filtered = clients.filter((c) =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    (c.abbreviation?.toLowerCase() ?? "").includes(search.toLowerCase())
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <Input
          placeholder="Search clients..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        <ColumnVisibilityMenu columns={CLIENT_COLUMNS} visibility={visibility} />
          {canManage && (
        <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            New client
          </Button>
        )}
      </div>

      <Card className="overflow-hidden shadow-sm">
        <div className="max-h-[60vh] overflow-auto">
          <Table className="text-xs">
            <TableHeader className="sticky top-0 z-10 bg-white">
              <TableRow className="hover:bg-transparent">
                {visibility.isVisible("client") && (
<TableHead className="whitespace-nowrap">Client</TableHead>
)}
                {visibility.isVisible("abbreviation") && (
<TableHead className="whitespace-nowrap">Abbreviation</TableHead>
)}
                {visibility.isVisible("address") && (
<TableHead className="whitespace-nowrap">Address</TableHead>
)}
                {visibility.isVisible("projects") && (
<TableHead className="whitespace-nowrap">Projects</TableHead>
)}
                {visibility.isVisible("contacts") && (
<TableHead className="whitespace-nowrap">Contacts</TableHead>
)}
                {visibility.isVisible("actions") && (
<TableHead className="whitespace-nowrap text-right">Actions</TableHead>
)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={visibility.visibleCount} className="py-8 text-center text-zinc-500">
                    No clients found.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((client) => (
                  <TableRow
                    key={client.id}
                    onClick={() => setSelectedClient(client)}
                    className="cursor-pointer hover:bg-zinc-50/70 transition-colors"
                  >
                    {visibility.isVisible("client") && (
<TableCell className="whitespace-nowrap font-medium text-zinc-900">{client.name}</TableCell>
)}
                    {visibility.isVisible("abbreviation") && (
<TableCell className="whitespace-nowrap font-mono">{client.abbreviation ?? "—"}</TableCell>
)}
                    {visibility.isVisible("address") && (
<TableCell className="max-w-xs truncate">{client.address ?? "—"}</TableCell>
)}
                    {visibility.isVisible("projects") && (
<TableCell className="whitespace-nowrap">{client._count.projects}</TableCell>
)}
                    {visibility.isVisible("contacts") && (
<TableCell className="whitespace-nowrap">
                      {client.contacts.length}
                    </TableCell>
)}
                    {visibility.isVisible("actions") && (
<TableCell
                      className="whitespace-nowrap text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {canManage && (
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedClient(client);
                            }}
                            title="Edit client"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 text-red-600 hover:text-red-700 hover:bg-red-50"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteError(null);
                              setDeleteTarget(client);
                            }}
                            title="Delete client"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </TableCell>
)}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {createOpen && (
        <ClientFormDialog
          mode="create"
          onClose={() => setCreateOpen(false)}
        />
      )}

      {deleteTarget && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setDeleteTarget(null);
              setDeleteError(null);
            }
          }}
        >
          <DialogContent className="sm:max-w-[420px]">
            <DialogHeader>
              <DialogTitle>Delete client</DialogTitle>
              <DialogDescription>
                Permanently delete &quot;{deleteTarget.name}&quot; and its saved
                contacts? Clients linked to projects or in/out register entries
                cannot be deleted.
              </DialogDescription>
            </DialogHeader>
            {deleteError && (
              <p className="text-sm text-red-600">{deleteError}</p>
            )}
            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                variant="outline"
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteError(null);
                }}
                disabled={deleting}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={handleDelete}
                disabled={deleting}
              >
                {deleting ? "Deleting…" : "Delete Client"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {selectedClient && (
        <ClientFormDialog
          mode="edit"
          client={selectedClient}
          onClose={() => setSelectedClient(null)}
          onDelete={() => {
            setDeleteError(null);
            setDeleteTarget(selectedClient);
            setSelectedClient(null);
          }}
        />
      )}
    </div>
  );
}

function ClientFormDialog({
  mode,
  client,
  onClose,
  onDelete,
}: {
  mode: "create" | "edit";
  client?: ClientRow;
  onClose: () => void;
  onDelete?: () => void;
}) {
  const router = useRouter();
  const isEdit = mode === "edit";
  const [submitting, setSubmitting] = useState(false);
  const [dupMatches, setDupMatches] = useState<DuplicateMatch[] | null>(null);
  const { error, setError, askAi, askingAi, aiResponse } = useErrorHandler();

  const [form, setForm] = useState({
    name: client?.name ?? "",
    abbreviation: client?.abbreviation ?? "",
    address: client?.address ?? "",
    gstNumber: client?.gstNumber ?? "",
    panNumber: client?.panNumber ?? "",
    phone: client?.phone ?? "",
    website: client?.website ?? "",
    contacts: client?.contacts?.length ? client.contacts : [{ name: "", email: "", phone: "" }],
  });

  function updateField<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function updateContact(index: number, patch: Partial<ClientContact>) {
    setForm((prev) => ({
      ...prev,
      contacts: prev.contacts.map((c, i) => (i === index ? { ...c, ...patch } : c)),
    }));
  }

  function addContact() {
    setForm((prev) => ({ ...prev, contacts: [...prev.contacts, { name: "", email: "", phone: "" }] }));
  }

  function removeContact(index: number) {
    setForm((prev) => ({ ...prev, contacts: prev.contacts.filter((_, i) => i !== index) }));
  }

  async function handleSubmit(e?: React.FormEvent, skipDupCheck = false) {
    e?.preventDefault();
    setSubmitting(true);
    setError(null);

    const contacts = form.contacts
      .filter((c) => c.name.trim())
      .map((c) => ({
        ...c,
        email: c.email?.trim() || null,
        phone: c.phone?.trim() || null,
      }));

    const payload = {
      name: form.name.trim(),
      abbreviation: form.abbreviation.trim() || null,
      address: form.address.trim() || null,
      gstNumber: form.gstNumber.trim() || null,
      panNumber: form.panNumber.trim() || null,
      phone: form.phone.trim() || null,
      website: form.website.trim() || null,
      contacts,
    };

    try {
      if (!skipDupCheck) {
        const dup = await findClientDuplicates({
          name: form.name,
          excludeId: isEdit ? client!.id : undefined,
        });
        if (dup.success && (dup.data?.matches.length ?? 0) > 0) {
          setDupMatches(dup.data!.matches);
          setSubmitting(false);
          return;
        }
      }
      const res = isEdit
        ? await updateClient({ id: client!.id, ...payload } as never)
        : await createClient(payload as never);

      if (!res.success) {
        setError(res.error ?? "Failed to save client");
        toast.error(res.error ?? "Failed to save client");
        return;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "An unexpected error occurred.";
      setError(msg);
      toast.error(msg);
      return;
    } finally {
      setSubmitting(false);
    }

    toast.success(mode === "create" ? "Client created successfully" : "Client updated successfully");
    router.refresh();
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit client" : "New client"}</DialogTitle>
          <DialogDescription>
            {isEdit ? "Update client details and contacts." : "Add a new client to the master list."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col overflow-hidden">
          <div className="max-h-[60vh] overflow-y-auto space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs">Client name</Label>
              <Input
                value={form.name}
                onChange={(e) => updateField("name", e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Abbreviation</Label>
                <Input
                  value={form.abbreviation}
                  onChange={(e) => updateField("abbreviation", e.target.value)}
                  maxLength={8}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Address</Label>
                <Input
                  value={form.address}
                  onChange={(e) => updateField("address", e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">GST Number</Label>
                <Input
                  value={form.gstNumber}
                  onChange={(e) => updateField("gstNumber", e.target.value)}
                  maxLength={15}
                  placeholder="22AAAAA0000A1Z5"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">PAN Number</Label>
                <Input
                  value={form.panNumber}
                  onChange={(e) => updateField("panNumber", e.target.value)}
                  maxLength={10}
                  placeholder="AAAAA0000A"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Phone</Label>
                <Input
                  value={form.phone}
                  onChange={(e) => updateField("phone", e.target.value)}
                  placeholder="Phone number"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Website</Label>
                <Input
                  value={form.website}
                  onChange={(e) => updateField("website", e.target.value)}
                  placeholder="https://example.com"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Contacts</Label>
                <Button type="button" size="sm" variant="outline" onClick={addContact}>
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Add
                </Button>
              </div>
              {form.contacts.map((contact, index) => (
                <div key={index} className="grid grid-cols-[1fr,1fr,1fr,auto] gap-2 items-end">
                  <Input
                    placeholder="Name"
                    value={contact.name}
                    onChange={(e) => updateContact(index, { name: e.target.value })}
                  />
                  <Input
                    placeholder="Email"
                    value={contact.email ?? ""}
                    onChange={(e) => updateContact(index, { email: e.target.value })}
                  />
                  <Input
                    placeholder="Phone"
                    value={contact.phone ?? ""}
                    onChange={(e) => updateContact(index, { phone: e.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => removeContact(index)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-red-500" />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <ErrorBanner error={error} onAskAi={(e) => askAi(e, mode === "create" ? "Creating client" : "Editing client")} askingAi={askingAi} aiResponse={aiResponse} />

          <div className="flex items-center justify-between gap-2 pt-3">
            {isEdit && onDelete ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={onDelete}
                disabled={submitting}
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Delete Client
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                {isEdit ? "Save Changes" : "Create Client"}
              </Button>
            </div>
          </div>
        </form>
        <DuplicateConfirmDialog
          open={dupMatches !== null}
          matches={dupMatches ?? []}
          entityLabel="client"
          saving={submitting}
          onCancel={() => setDupMatches(null)}
          onConfirm={() => {
            setDupMatches(null);
            void handleSubmit(undefined, true);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
