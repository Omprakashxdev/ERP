"use client";

import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  CalendarDays,
  Car,
  ClipboardList,
  FileText,
  Hammer,
  HardHat,
  Landmark,
  LayoutDashboard,
  Box,
  ArrowLeftRight,
  Settings,
  Sparkles,
  Bell,
  Shield,
  Download,
  ReceiptText,
  CheckSquare,
  BarChart3,
  Users,
  Database,
} from "lucide-react";
import { useRouter } from "next/navigation";

const navigationItems = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Fund Flow", href: "/dashboard/fund-flow", icon: Landmark, resource: "fundFlow" },
  { label: "Agency Bills", href: "/dashboard/due-bills", icon: FileText, resource: "dueBills" },
  { label: "Consultancy Bills", href: "/dashboard/contractor-bills", icon: FileText, resource: "contractorBills" },
  { label: "WIP", href: "/dashboard/wip", icon: Hammer, resource: "wip" },
  { label: "Clients", href: "/dashboard/masters?tab=clients", icon: Users, resource: "clientManagement" },
  { label: "Masters", href: "/dashboard/masters", icon: Database, resource: "masters" },
  { label: "Contractors", href: "/dashboard/contractors", icon: HardHat, resource: "contractors" },
  { label: "Tenders", href: "/dashboard/tenders", icon: ClipboardList, resource: "tenders" },
  { label: "Payment Schedules", href: "/dashboard/payment-schedules", icon: CalendarDays, resource: "paymentSchedules" },
  { label: "Vehicle Log Book", href: "/dashboard/vehicle-log-book", icon: Car, resource: "vehicleLogBook" },
  { label: "Property", href: "/dashboard/property", icon: Box, resource: "assets" },
  { label: "In-Out Register", href: "/dashboard/in-out-register", icon: ArrowLeftRight, resource: "inOutRegister" },
  { label: "TADA Bills", href: "/dashboard/tada-bills", icon: ReceiptText, resource: "tadaBills" },
  { label: "Tasks", href: "/dashboard/tasks", icon: CheckSquare, resource: "taskManagement" },
  { label: "Reports", href: "/dashboard/reports", icon: BarChart3, resource: "reports" },
  { label: "Settings", href: "/dashboard/settings", icon: Settings, resource: "settings" },
];

const settingsToolItems = [
  { label: "Open Settings", icon: Settings, resource: "settings" },
  { label: "Export / Import data", icon: Download, resource: "exportImport" },
  { label: "Notification rules", icon: Bell, resource: "notifications" },
  { label: "View audit log", icon: Shield, resource: "auditLog" },
];

export function CommandPalette({
  access,
}: {
  access?: Record<string, string[]>;
}) {
  const canSee = (resource?: string) =>
    !resource || !access || (access[resource] ?? []).includes("read");
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Type a command or search…" />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        <CommandGroup heading="Navigation">
          {navigationItems.filter((item) => canSee(item.resource)).map((item) => {
            const Icon = item.icon;
            return (
              <CommandItem
                key={item.href}
                onSelect={() => {
                  router.push(item.href);
                  setOpen(false);
                }}
              >
                <Icon className="mr-2 h-4 w-4" />
                {item.label}
              </CommandItem>
            );
          })}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="AI">
          <CommandItem
            onSelect={() => {
              router.push("/dashboard/fund-flow");
              setOpen(false);
            }}
          >
            <Sparkles className="mr-2 h-4 w-4" />
            Generate Fund Flow insight
          </CommandItem>
          <CommandItem
            onSelect={() => {
              router.push("/dashboard/due-bills");
              setOpen(false);
            }}
          >
            <Sparkles className="mr-2 h-4 w-4" />
            Generate Agency Bills insight
          </CommandItem>
          <CommandItem
            onSelect={() => {
              router.push("/dashboard/wip");
              setOpen(false);
            }}
          >
            <Sparkles className="mr-2 h-4 w-4" />
            Generate WIP insight
          </CommandItem>
          <CommandItem
            onSelect={() => {
              router.push("/dashboard/contractors");
              setOpen(false);
            }}
          >
            <Sparkles className="mr-2 h-4 w-4" />
            Generate Contractors insight
          </CommandItem>
          <CommandItem
            onSelect={() => {
              router.push("/dashboard/tenders");
              setOpen(false);
            }}
          >
            <Sparkles className="mr-2 h-4 w-4" />
            Generate Tenders insight
          </CommandItem>
          <CommandItem
            onSelect={() => {
              router.push("/dashboard/payment-schedules");
              setOpen(false);
            }}
          >
            <Sparkles className="mr-2 h-4 w-4" />
            Generate Payment Schedules insight
          </CommandItem>
          <CommandItem
            onSelect={() => {
              router.push("/dashboard/vehicle-log-book");
              setOpen(false);
            }}
          >
            <Sparkles className="mr-2 h-4 w-4" />
            Generate Vehicle Log Book insight
          </CommandItem>
          <CommandItem
            onSelect={() => {
              router.push("/dashboard/property");
              setOpen(false);
            }}
          >
            <Sparkles className="mr-2 h-4 w-4" />
            Generate Assets insight
          </CommandItem>
          <CommandItem
            onSelect={() => {
              router.push("/dashboard/in-out-register");
              setOpen(false);
            }}
          >
            <Sparkles className="mr-2 h-4 w-4" />
            Generate In-Out Register insight
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        {settingsToolItems.filter((item) => canSee(item.resource)).length > 0 && (
        <CommandGroup heading="Settings & Tools">
          {settingsToolItems
            .filter((item) => canSee(item.resource))
            .map((item) => {
              const Icon = item.icon;
              return (
                <CommandItem
                  key={item.label}
                  onSelect={() => {
                    router.push("/dashboard/settings");
                    setOpen(false);
                  }}
                >
                  <Icon className="mr-2 h-4 w-4" />
                  {item.label}
                </CommandItem>
              );
            })}
        </CommandGroup>
      )}
      </CommandList>
    </CommandDialog>
  );
}
