import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { call, useCall } from "./api.ts";
import { Avatar, Button, field, levels, navigate, PriorityPicker } from "./ui.tsx";

function Modal({
  title,
  subtitle,
  action,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  subtitle: string;
  action: string;
  onSubmit: () => Promise<unknown>;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      className="m-auto w-115 max-w-[calc(100%-2rem)] overflow-hidden rounded-2xl border bg-popover p-0 text-foreground shadow-xl backdrop:bg-black/30"
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          await onSubmit().then(
            () => dialog.current?.close(),
            (failure: Error) => setError(failure.message),
          );
          setBusy(false);
        }}
      >
        <div className="px-5 pt-5 pb-1">
          <h2 className="mb-1 font-semibold text-base">{title}</h2>
          <p className="text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex flex-col gap-3.5 px-5 pt-3 pb-5">
          {children}
          {error && <p className="text-destructive text-xs">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t bg-[color-mix(in_srgb,var(--foreground)_2.5%,var(--popover))] px-5 py-3">
          <Button variant="ghost" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={busy}>
            {action}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="font-medium text-muted-foreground text-xs">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

export function DepositDialog({ team, teams, onClose }: { team?: string; teams: string[]; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [inbox, setInbox] = useState(team ?? "");
  const [headed, setHeaded] = useState("");
  const [priority, setPriority] = useState<number>();
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const target = inbox || headed;
  const categories = useCall("team", target ? { team: target } : null).data?.categories.map((c) => c.name) ?? [];
  return (
    <Modal
      title="Deposit a pull request"
      subtitle="It lands in your inbox unless you pick a team."
      action="Deposit"
      onClose={onClose}
      onSubmit={() =>
        call("deposit", {
          url: url.trim(),
          ...(inbox ? { team: inbox } : headed ? { for: headed } : {}),
          priority,
          category: category || undefined,
          note: note || undefined,
        })
      }
    >
      <Field label="Pull request">
        {(id) => (
          <input
            id={id}
            required
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://github.com/owner/repo/pull/1"
            className={`${field} h-8 font-mono text-xs`}
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Inbox">
          {(id) => (
            <select
              id={id}
              value={inbox}
              onChange={(event) => {
                setInbox(event.target.value);
                setCategory("");
              }}
              className={`${field} h-8 px-2`}
            >
              <option value="">My inbox</option>
              {teams.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Headed for">
          {(id) => (
            <select
              id={id}
              value={inbox ? "" : headed}
              disabled={Boolean(inbox)}
              onChange={(event) => {
                setHeaded(event.target.value);
                setCategory("");
              }}
              className={`${field} h-8 px-2`}
            >
              <option value="">No team yet</option>
              {teams.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="font-medium text-muted-foreground text-xs">Priority</span>
        <PriorityPicker value={priority ?? null} onChange={setPriority} />
        <span className="text-muted-foreground text-xs">
          {priority === undefined ? "Unset: the team triages it first." : `P${priority}: ${levels[priority]?.hint}`}
        </span>
      </div>
      <Field label="Category">
        {(id) => (
          <select
            id={id}
            value={category}
            disabled={!target}
            onChange={(event) => setCategory(event.target.value)}
            className={`${field} h-8 px-2`}
          >
            <option value="">{target ? "None" : "Pick a team first"}</option>
            {categories.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Note">
        {(id) => (
          <textarea
            id={id}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className={`${field} h-14 resize-none py-1.5`}
          />
        )}
      </Field>
    </Modal>
  );
}

export function CreateTeam({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  return (
    <Modal
      title="Create a team"
      subtitle="You become its first member. Each member can add others."
      action="Create team"
      onClose={onClose}
      onSubmit={async () => {
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        navigate(`/teams/${(await call("createTeam", { name: name.trim(), timeZone })).name}`);
      }}
    >
      <Field label="Name">
        {(id) => (
          <input
            id={id}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="web"
            className={`${field} h-8`}
          />
        )}
      </Field>
    </Modal>
  );
}

export function ReviewersDialog({
  title,
  subtitle,
  members,
  selected,
  onSave,
  onClose,
}: {
  title: string;
  subtitle: string;
  members: string[];
  selected: string[];
  onSave: (reviewers: string[]) => Promise<unknown>;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState(selected);
  return (
    <Modal title={title} subtitle={subtitle} action="Save" onClose={onClose} onSubmit={() => onSave(chosen)}>
      <div className="flex flex-col gap-0.5">
        {members.map((login) => (
          <label key={login} className="flex h-8 items-center gap-2.5 rounded-lg px-2 hover:bg-hover">
            <input
              type="checkbox"
              checked={chosen.includes(login)}
              onChange={() =>
                setChosen(chosen.includes(login) ? chosen.filter((other) => other !== login) : [...chosen, login])
              }
              className="accent-primary"
            />
            <Avatar login={login} />
            {login}
          </label>
        ))}
      </div>
    </Modal>
  );
}
