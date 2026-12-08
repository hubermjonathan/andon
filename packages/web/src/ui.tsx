import { type ComponentProps, type ReactNode, useEffect, useState } from "react";

const paths = {
  inbox: [
    "M22 12h-6l-2 3h-4l-2-3H2",
    "M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z",
  ],
  users: [
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2",
    "M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
    "M22 21v-2a4 4 0 0 0-3-3.87",
    "M16 3.13a4 4 0 0 1 0 7.75",
  ],
  search: ["M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z", "m21 21-4.3-4.3"],
  plus: ["M5 12h14", "M12 5v14"],
  right: ["m9 18 6-6-6-6"],
  down: ["m6 9 6 6 6-6"],
  left: ["m15 18-6-6 6-6"],
  arrow: ["M5 12h14", "m12 5 7 7-7 7"],
  x: ["M18 6 6 18", "m6 6 12 12"],
  external: ["M15 3h6v6", "M10 14 21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"],
  gear: ["M20 7h-9", "M14 17H5", "M17 14a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", "M7 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"],
  tag: [
    "M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z",
    "M7.5 7.5h.01",
  ],
  clock: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M12 6v6l4 2"],
  out: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "m16 17 5-5-5-5", "M21 12H9"],
  plug: ["M12 22v-5", "M9 8V2", "M15 8V2", "M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"],
};

export type IconName = keyof typeof paths;

export function Icon({ name, className = "size-3.5" }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`flex-none fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round] ${className}`}
    >
      {paths[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 flex-none fill-current">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

const buttons = {
  default: "border-border bg-popover shadow-xs/5 hover:bg-hover",
  primary: "border-primary bg-primary text-primary-foreground shadow-xs/10 hover:opacity-90",
  ghost: "border-transparent hover:bg-hover",
};

export const button = (variant: keyof typeof buttons = "default", className = "") =>
  `inline-flex h-7 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 font-medium text-[13px] disabled:opacity-50 ${buttons[variant]} ${className}`;

export function Button({
  variant,
  className,
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof buttons }) {
  return <button type="button" {...props} className={button(variant, className)} />;
}

export const nav = (on: boolean) =>
  `flex h-7.5 items-center gap-2 rounded-lg px-2 ${on ? "bg-selected font-medium" : "hover:bg-hover"}`;

export const field =
  "rounded-lg border border-input bg-background px-2.5 text-[13px] shadow-xs/5 outline-none focus:border-primary focus:ring-3 focus:ring-primary/20";

export function Avatar({ login }: { login: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-grid size-5 flex-none place-items-center rounded-full bg-primary/15 font-semibold text-[10px] text-primary uppercase"
    >
      {login[0]}
    </span>
  );
}

export const levels = [
  { priority: 0, label: "Review now", hint: "Drop everything. Review it now." },
  { priority: 1, label: "Within a few hours", hint: "Review it within a few working hours." },
  { priority: 2, label: "Today or tomorrow", hint: "Review it today or tomorrow." },
  { priority: 3, label: "Backlog", hint: "Review it when the queue is clear." },
] as const;

const colors = ["priority-0", "priority-1", "priority-2", "priority-3"];
const color = (priority: number | null) => (priority === null ? "" : (colors[priority] ?? ""));

export function PriorityBadge({ priority }: { priority: number | null }) {
  return (
    <span
      className={`inline-flex h-5 flex-none items-center rounded px-1.5 font-medium text-xs ${priority === null ? "priority-3 font-normal" : color(priority)}`}
    >
      {priority === null ? "Unset" : `P${priority}`}
    </span>
  );
}

const group = "inline-flex w-max gap-0.5 rounded-lg border bg-background p-0.5";

const segment = (on: boolean, tint = "") =>
  `h-6 rounded-md px-2 font-medium text-xs ${on ? `bg-popover text-foreground shadow-xs ring-1 ring-border ${tint}` : "text-muted-foreground hover:text-foreground"}`;

export function PriorityPicker({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (priority: number | undefined) => void;
}) {
  const option = (priority: number | null, label: string) => (
    <button
      type="button"
      key={label}
      aria-pressed={value === priority}
      onClick={() => onChange(priority ?? undefined)}
      className={segment(value === priority, color(priority))}
    >
      {label}
    </button>
  );
  return (
    <div className={group}>
      {option(null, "Unset")}
      {levels.map(({ priority }) => option(priority, `P${priority}`))}
    </div>
  );
}

type TogglesProps<T> = {
  label: string;
  options: T[];
  value: T[];
  onChange: (value: T[]) => void;
};

export function Toggles<T>({
  label,
  options,
  value,
  onChange,
  name = String,
  tint,
}: TogglesProps<T> & { name?: (option: T) => string; tint?: (option: T) => string }) {
  return (
    <fieldset aria-label={label} className={group}>
      {options.map((option) => {
        const on = value.includes(option);
        return (
          <button
            type="button"
            key={String(option)}
            aria-pressed={on}
            onClick={() => onChange(options.filter((other) => (other === option ? !on : value.includes(other))))}
            className={segment(on, tint?.(option))}
          >
            {name(option)}
          </button>
        );
      })}
    </fieldset>
  );
}

export const PriorityToggles = (props: TogglesProps<number>) => (
  <Toggles {...props} name={(priority) => `P${priority}`} tint={color} />
);

export function Section({
  title,
  description,
  error,
  children,
}: {
  title: string;
  description: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <section className="max-w-170">
      <h2 className="mb-0.5 font-semibold text-sm">{title}</h2>
      <p className="mb-2.5 text-muted-foreground text-xs">{description}</p>
      <div className="divide-y overflow-hidden rounded-xl border bg-card">{children}</div>
      {error && <p className="mt-2 text-destructive text-xs">{error}</p>}
    </section>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <div className="flex min-h-12 items-center gap-3 px-3.5 py-2.5">{children}</div>;
}

export function Label({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="min-w-0 flex-1">
      <div>{title}</div>
      {hint && <div className="text-muted-foreground text-xs">{hint}</div>}
    </div>
  );
}

export function age(iso: string) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  return `${Math.round(minutes / 60 / 24)}d`;
}

export type Route = { team?: string; settings?: string };

const parse = (path: string): Route => {
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "settings") return { settings: parts.slice(1).join("/") };
  const [teams, team, settings, ...section] = parts;
  if (teams !== "teams" || !team) return {};
  return settings === "settings" ? { team, settings: section.join("/") } : { team };
};

export function navigate(path: string) {
  history.pushState(null, "", path);
  dispatchEvent(new PopStateEvent("popstate"));
}

export function useRoute() {
  const [route, setRoute] = useState(() => parse(location.pathname));
  useEffect(() => {
    const changed = () => setRoute(parse(location.pathname));
    addEventListener("popstate", changed);
    return () => removeEventListener("popstate", changed);
  }, []);
  return route;
}

export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={to}
      className={className}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}
