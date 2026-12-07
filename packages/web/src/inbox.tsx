import type { Output } from "@prq/contract";
import { type ReactNode, useState } from "react";
import { call, useCall } from "./api.ts";
import { DepositDialog } from "./dialogs.tsx";
import {
  age,
  Button,
  button,
  field,
  GitHubMark,
  Icon,
  levels,
  navigate,
  PriorityBadge,
  PriorityPicker,
} from "./ui.tsx";

type Deposit = Output<"deposit">;

const groups = [
  ...levels.map(({ priority, label }) => ({ key: String(priority), title: `P${priority} · ${label}`, priority })),
  { key: "unset", title: "Not prioritized", priority: null },
];

const matches = (deposit: Deposit, query: string) =>
  [deposit.title, `${deposit.repo}#${deposit.number}`, deposit.author, deposit.note, deposit.category].some((text) =>
    text?.toLowerCase().includes(query.toLowerCase()),
  );

export function Inbox({ team, teams }: { team?: string; teams: string[] }) {
  const inbox = useCall("inbox", team ? { team } : {});
  const categories = useCall("team", team ? { team } : null).data?.categories.map((c) => c.name) ?? [];
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [selected, setSelected] = useState<number>();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({ "3": true });
  const [depositing, setDepositing] = useState(false);
  const shown = (inbox.data ?? []).filter((d) => matches(d, query) && (!category || d.category === category));
  const chosen = inbox.data?.find((d) => d.id === selected);
  return (
    <>
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 flex-none items-center gap-2 border-b pr-3 pl-4">
          <h1 className="font-medium text-sm">{team ?? "My inbox"}</h1>
          {inbox.data && (
            <span className="inline-flex h-4.5 items-center rounded border px-1.5 text-muted-foreground text-xs">
              {inbox.data.length} waiting
            </span>
          )}
          <span className="flex-1" />
          {team && (
            <Button
              variant="ghost"
              className="w-7 px-0"
              aria-label="Team settings"
              onClick={() => navigate(`/teams/${team}/settings`)}
            >
              <Icon name="gear" />
            </Button>
          )}
          <Button variant="primary" onClick={() => setDepositing(true)}>
            <Icon name="plus" />
            Deposit
          </Button>
        </header>
        <div className="flex gap-2 border-b px-3 py-2.5">
          <label className={`${field} flex h-7 flex-1 items-center gap-1.5`}>
            <Icon name="search" className="size-3.5 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search"
              aria-label="Search"
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
            />
          </label>
          {team && (
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              aria-label="Category"
              className={`${field} h-7 w-36 px-2`}
            >
              <option value="">All categories</option>
              {categories.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
        </div>
        <div className="flex-1 overflow-y-auto px-1.5 pt-1 pb-2">
          {inbox.error && <p className="p-4 text-destructive">{inbox.error.message}</p>}
          {inbox.data && shown.length === 0 && (
            <p className="p-6 text-center text-muted-foreground">
              {inbox.data.length ? "No PR matches." : "Nothing waiting. Deposit a PR when it's ready for review."}
            </p>
          )}
          {groups.map(({ key, title, priority }) => {
            const items = shown.filter((d) => d.priority === priority);
            if (!items.length) return null;
            return (
              <section key={key}>
                <button
                  type="button"
                  onClick={() => setCollapsed({ ...collapsed, [key]: !collapsed[key] })}
                  className="flex h-7.5 w-full items-center gap-1.5 px-2 font-medium text-muted-foreground text-xs"
                >
                  <Icon name={collapsed[key] ? "right" : "down"} />
                  {title}
                  <span className="ml-auto tabular-nums">{items.length}</span>
                </button>
                {!collapsed[key] &&
                  items.map((d) => (
                    <Row key={d.id} deposit={d} selected={d.id === selected} onSelect={() => setSelected(d.id)} />
                  ))}
              </section>
            );
          })}
        </div>
      </main>
      {chosen && <Panel deposit={chosen} onClose={() => setSelected(undefined)} />}
      {depositing && <DepositDialog team={team} teams={teams} onClose={() => setDepositing(false)} />}
    </>
  );
}

const name = (d: Deposit) => d.title ?? `${d.repo}#${d.number}`;

function Row({ deposit: d, selected, onSelect }: { deposit: Deposit; selected: boolean; onSelect: () => void }) {
  const details = [
    d.author,
    d.person && d.team && `headed for ${d.team}`,
    d.category,
    d.depositor !== d.person && d.person && `deposited by ${d.depositor}`,
  ].filter(Boolean);
  return (
    <div className={`relative flex items-center gap-1.5 rounded-lg ${selected ? "bg-selected" : "hover:bg-hover"}`}>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="flex min-w-0 flex-1 flex-col gap-0.5 px-2 py-1.75 text-left"
      >
        <span className="flex w-full min-w-0 items-center gap-1.5">
          <PriorityBadge priority={d.priority} />
          <span className="min-w-0 flex-1 truncate font-medium">{name(d)}</span>
          <span className="flex-none text-muted-foreground text-xs tabular-nums">{age(d.depositedAt)}</span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
          <span className="font-mono">
            {d.repo}#{d.number}
          </span>
          {details.map((detail) => (
            <span key={String(detail)} className="flex items-center gap-1.5 truncate">
              <span className="opacity-60">·</span>
              {detail}
            </span>
          ))}
          {d.fromTeam === false && (
            <span className="inline-flex h-4.5 flex-none items-center rounded border px-1.5">Other team</span>
          )}
        </span>
      </button>
      {d.person && d.team && <MoveButton deposit={d} className="mr-2 h-6 px-2 text-xs" />}
    </div>
  );
}

function MoveButton({ deposit, className }: { deposit: Deposit; className?: string }) {
  const [error, setError] = useState<string>();
  return (
    <>
      <Button
        className={className}
        title={error}
        onClick={() => call("move", { id: deposit.id }).catch((failure: Error) => setError(failure.message))}
      >
        Move to {deposit.team}
        <Icon name="arrow" />
      </Button>
      {error && <span className="text-destructive text-xs">{error}</span>}
    </>
  );
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-medium text-muted-foreground text-xs">{label}</span>
      {children}
    </div>
  );
}

function Panel({ deposit: d, onClose }: { deposit: Deposit; onClose: () => void }) {
  const categories = useCall("team", d.team ? { team: d.team } : null).data?.categories.map((c) => c.name) ?? [];
  const [error, setError] = useState<string>();
  const save = (change: { priority?: number; category?: string; note?: string }) =>
    call("update", { id: d.id, ...change }).then(
      () => setError(undefined),
      (failure: Error) => setError(failure.message),
    );
  const where = d.person ? "your inbox" : d.team;
  return (
    <aside className="flex w-75 flex-none flex-col border-l">
      <header className="flex h-12 flex-none items-center gap-0.5 border-b pr-2 pl-4">
        <span className="font-mono text-muted-foreground text-xs">
          {d.repo}#{d.number}
        </span>
        <span className="flex-1" />
        <a
          href={d.url}
          target="_blank"
          rel="noreferrer"
          aria-label="Open on GitHub"
          className={button("ghost", "w-7 px-0")}
        >
          <Icon name="external" />
        </a>
        <Button variant="ghost" className="w-7 px-0" aria-label="Close" onClick={onClose}>
          <Icon name="x" />
        </Button>
      </header>
      <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto p-4">
        <div>
          <h2 className="font-semibold text-[15px] leading-snug">{name(d)}</h2>
          <p className="mt-1 text-muted-foreground text-xs">
            By {d.author ?? "someone"} · in {where} for {age(d.depositedAt)} · deposited by {d.depositor}
          </p>
        </div>
        <Labeled label="Priority">
          <PriorityPicker value={d.priority} onChange={(priority) => priority !== undefined && save({ priority })} />
          {d.priority !== null && <span className="text-muted-foreground text-xs">{levels[d.priority]?.hint}</span>}
        </Labeled>
        {d.team && (
          <Labeled label="Category">
            <select
              value={d.category ?? ""}
              onChange={(event) => save({ category: event.target.value })}
              aria-label="Category"
              className={`${field} h-7 px-2`}
            >
              <option value="" disabled>
                None
              </option>
              {categories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </Labeled>
        )}
        <Labeled label="Note">
          <textarea
            key={`${d.id}:${d.note}`}
            defaultValue={d.note ?? ""}
            onBlur={(event) => event.target.value !== (d.note ?? "") && save({ note: event.target.value })}
            placeholder="Add a note"
            aria-label="Note"
            className={`${field} h-16 resize-none py-1.5`}
          />
        </Labeled>
        {error && <p className="text-destructive text-xs">{error}</p>}
      </div>
      <footer className="flex gap-2 border-t px-4 py-3">
        <a href={d.url} target="_blank" rel="noreferrer" className={button()}>
          <GitHubMark />
          Open on GitHub
        </a>
        {d.person && d.team && <MoveButton deposit={d} />}
      </footer>
    </aside>
  );
}
