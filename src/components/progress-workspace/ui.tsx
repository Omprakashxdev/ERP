"use client";

import { useState, type ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  statusBadgeTone,
  progressBarColor,
} from "@/lib/progress-workspace";
import { Check, ChevronRight, Ellipsis, Loader2, Search, X } from "lucide-react";
import "./workspace.css";

/* ─────────────────────────── Header & tabs ────────────────────────── */

export function WorkspaceHeader({
  path,
  title,
  meta,
  children,
}: {
  path?: ReactNode[];
  title: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="pw-heading">
      {path && (
        <nav className="pw-breadcrumb" aria-label="Breadcrumb">
          {path.map((p, i) => (
            <span key={i} className="pw-row" style={{ gap: 6 }}>
              {i > 0 && <ChevronRight className="h-3.5 w-3.5" />}
              {p}
            </span>
          ))}
        </nav>
      )}
      <div className="pw-between">
        <div className="min-w-0">
          <h1 className="pw-h1">{title}</h1>
          {meta && <div className="pw-meta">{meta}</div>}
        </div>
        {children && <div className="pw-row">{children}</div>}
      </div>
    </div>
  );
}

export function WorkspaceTabs({
  tabs,
  current,
  onChange,
}: {
  tabs: Array<{ key: string; label: ReactNode }>;
  current: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="pw-tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={t.key === current}
          onClick={() => onChange(t.key)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/* ─────────────────────── Status badge & meter ─────────────────────── */

export function StatusBadge({
  value,
  label,
}: {
  /** Site status enum (ACTIVE…) or activity label ("Ongoing"…). */
  value: string;
  label?: string;
}) {
  const tone = statusBadgeTone(value);
  return (
    <span className="pw-badge" style={{ color: tone.color }} data-tone={tone.tone}>
      {tone.tone === "completed" ? <Check /> : <i />}
      {label ?? value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
    </span>
  );
}

export function ProgressBar({
  value,
  className = "",
}: {
  value: number | null | undefined;
  className?: string;
}) {
  return (
    <div
      className={`pw-meter ${className}`}
      role="progressbar"
      aria-valuenow={value ?? 0}
      aria-label="Progress"
    >
      <div
        style={{
          width: `${Math.min(100, Math.max(0, value ?? 0))}%`,
          background: progressBarColor(value),
        }}
      />
    </div>
  );
}

/* ───────────────────────── Toolbar helpers ────────────────────────── */

export function SearchBox({
  value,
  onChange,
  placeholder,
  width,
}: {
  value: string;
  onChange: (s: string) => void;
  placeholder: string;
  width?: number;
}) {
  return (
    <label className="pw-search" style={width ? { maxWidth: width } : undefined}>
      <Search />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export interface MenuItem {
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
  danger?: boolean;
}

export function MoreMenu({
  items,
  label = "More actions",
}: {
  items: MenuItem[];
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={label} title={label} className="pw-icon-btn">
        <Ellipsis />
      </PopoverTrigger>
      <PopoverContent align="end" className="pw-menu">
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            className={item.danger ? "danger" : ""}
            onClick={() => {
              setOpen(false);
              item.onSelect();
            }}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/* ─────────────────────── Confirm action dialog ────────────────────── */

export function ConfirmAction({
  open,
  title,
  description,
  confirmLabel,
  danger,
  busy,
  error,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent showCloseButton={false} className="pw-prompt">
        <div className="pw-prompt-head">
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </div>
        {children && <div className="pw-prompt-body">{children}</div>}
        {error && (
          <p className="pw-field-err" style={{ padding: "0 20px 8px" }}>
            {error}
          </p>
        )}
        <div className="pw-prompt-foot">
          <button type="button" className="pw-btn" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className={danger ? "pw-btn-danger" : "pw-btn-primary"}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy && <Loader2 className="animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ────────────────────────── Editor drawer ─────────────────────────── */

/**
 * Right-side 420–480px slide-over with a sticky footer. When `dirty` is
 * set, closing asks for confirmation first (unsaved-changes guard).
 */
export function EditorDrawer({
  open,
  onClose,
  title,
  description,
  dirty,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  dirty?: boolean;
  /** ReactNode, or a render function receiving the guard-aware close. */
  footer?: ReactNode | ((requestClose: () => void) => ReactNode);
  children: ReactNode;
}) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const requestClose = () => (dirty ? setConfirmDiscard(true) : onClose());
  return (
    <Dialog open={open} onOpenChange={(o) => !o && requestClose()}>
      <DialogContent showCloseButton={false} className="pw-drawer">
        <div className="pw-drawer-head">
          <div>
            <DialogTitle className="text-lg">{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </div>
          <button type="button" className="pw-icon-btn" aria-label="Close" onClick={requestClose}>
            <X />
          </button>
        </div>
        <div className="pw-drawer-body">{children}</div>
        {footer && (
          <div className="pw-drawer-foot">
            {typeof footer === "function" ? footer(requestClose) : footer}
          </div>
        )}
        <ConfirmAction
          open={confirmDiscard}
          title="Discard changes?"
          confirmLabel="Discard"
          danger
          onConfirm={() => {
            setConfirmDiscard(false);
            onClose();
          }}
          onCancel={() => setConfirmDiscard(false)}
        >
          Your unsaved changes will be lost.
        </ConfirmAction>
      </DialogContent>
    </Dialog>
  );
}
