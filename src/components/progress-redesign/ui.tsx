import { useState, type ReactNode } from "react";
import {
  ChevronRight,
  Ellipsis,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Check,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { colors, stateFor, type Status } from "./data";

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
    <div className="heading">
      {path && (
        <nav aria-label="Breadcrumb">
          {path.map((p, i) => (
            <span key={i}>
              {i > 0 && <ChevronRight />}
              {p}
            </span>
          ))}
        </nav>
      )}
      <div className="between">
        <div>
          <h1>{title}</h1>
          {meta && <div className="meta">{meta}</div>}
        </div>
        <div className="row">{children}</div>
      </div>
    </div>
  );
}
export function WorkspaceTabs({
  tabs,
  current,
  onChange,
  compact = false,
}: {
  tabs: string[];
  current: string;
  onChange: (val: string) => void;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "segments" : "tabs"}>
      {tabs.map((t) => (
        <button
          key={t}
          aria-pressed={t === current}
          onClick={() => onChange(t)}
        >
          {t}
        </button>
      ))}
    </div>
  );
}
export function FocusModeToggle({
  focus,
  toggle,
}: {
  focus: boolean;
  toggle: () => void;
}) {
  return (
    <button
      title="Focus mode"
      aria-label="Focus mode"
      className="icon"
      aria-pressed={focus}
      onClick={toggle}
    >
      {focus ? <PanelLeftOpen /> : <PanelLeftClose />}
    </button>
  );
}
export function StatusBadge({
  value,
}: {
  value: Status | "Active" | "Archived" | "Planned";
}) {
  const color = value in colors ? colors[value as Status] : "#475569";
  return (
    <span className="badge" style={{ color }}>
      {value === "Completed" ? <Check /> : <i />}
      {value}
    </span>
  );
}
export function ProgressBar({ value }: { value: number }) {
  return (
    <div
      className="meter"
      role="progressbar"
      aria-label="Progress"
      aria-valuenow={value}
    >
      <div
        style={{ width: `${value}%`, background: colors[stateFor(value)] }}
      />
    </div>
  );
}
export function SearchBox({
  value,
  set,
  placeholder,
}: {
  value: string;
  set: (s: string) => void;
  placeholder: string;
}) {
  return (
    <label className="search">
      <Search />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
export function More({
  items,
  label = "More actions",
}: {
  items: Record<string, () => void>;
  label?: string;
}) {
  const [open, set] = useState(false);
  return (
    <Popover open={open} onOpenChange={set}>
      <PopoverTrigger aria-label={label} title={label} className="icon">
        <Ellipsis />
      </PopoverTrigger>
      <PopoverContent align="end" className="prw menu">
        {Object.entries(items).map(([name, fn]) => (
          <button
            key={name}
            onClick={() => {
              set(false);
              fn();
            }}
          >
            {name}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
type FormProps = {
  title: string;
  close: () => void;
  submit: (form: FormData) => void;
  action: string;
  children: ReactNode;
  danger?: boolean;
};
export function ConfirmAction({
  title,
  close,
  submit,
  action,
  children,
  danger,
  drawer = false,
}: FormProps & { drawer?: boolean }) {
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={`prw prompt ${drawer ? "drawer" : ""}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(new FormData(e.currentTarget));
            close();
          }}
        >
          <div className="between">
            <DialogTitle>{title}</DialogTitle>
            <DialogClose className="icon" aria-label="Close">
              <X />
            </DialogClose>
          </div>
          <div className="fields">{children}</div>
          <footer>
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button type="submit" className={danger ? "danger" : "primary"}>
              {action}
            </button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}
export function EditorDrawer(props: FormProps) {
  return <ConfirmAction {...props} drawer />;
}
export function Field({
  name,
  label,
  value = "",
  required = false,
  type = "text",
}: {
  name: string;
  label: string;
  value?: string;
  required?: boolean;
  type?: string;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={value}
        pattern={required ? ".*\\S.*" : undefined}
      />
    </label>
  );
}
export const text = (f: FormData, key: string) =>
  String(f.get(key) ?? "").trim();
