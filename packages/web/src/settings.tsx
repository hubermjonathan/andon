import { useState } from "react";
import { call, useCall } from "./api.ts";
import { Avatar, Button, field, Icon, Link, nav } from "./ui.tsx";

export function Settings({ team, section }: { team: string; section: string }) {
  const info = useCall("team", { team });
  const page = (path: string) => `/teams/${team}/settings/${path}`;
  return (
    <>
      <aside className="flex w-50 flex-none flex-col border-r bg-sidebar px-2 pb-2">
        <div className="h-3" />
        <Link to={`/teams/${team}`} className={`${nav(false)} text-muted-foreground`}>
          <Icon name="left" />
          Back to {team}
        </Link>
        <div className="px-2 pt-3 pb-1 font-medium text-muted-foreground text-xs">{team} settings</div>
        <Link to={page("members")} className={nav(section === "members")}>
          <Icon name="users" className="size-3.5 text-muted-foreground" />
          Members
        </Link>
        <Link to={page("categories")} className={nav(section === "categories")}>
          <Icon name="tag" className="size-3.5 text-muted-foreground" />
          Categories
        </Link>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 flex-none items-center border-b px-4">
          <h1 className="font-medium text-sm">{section === "categories" ? "Categories" : "Members"}</h1>
        </header>
        <div className="flex-1 overflow-y-auto px-6 pt-5 pb-6">
          {info.error && <p className="text-destructive">{info.error.message}</p>}
          {info.data &&
            (section === "categories" ? (
              <List
                title="Categories"
                description="Each category groups the team's PRs. Names use lowercase letters, digits, and dashes."
                items={info.data.categories}
                action="Add category"
                placeholder="ios"
                onAdd={(name) => call("addCategory", { team, name })}
              />
            ) : (
              <List
                title="Members"
                description="Every member sees the team's inbox and can change every setting."
                items={info.data.members}
                people
                action="Add member"
                placeholder="GitHub login"
                onAdd={(login) => call("addMember", { team, login })}
              />
            ))}
        </div>
      </main>
    </>
  );
}

function List({
  title,
  description,
  items,
  people = false,
  action,
  placeholder,
  onAdd,
}: {
  title: string;
  description: string;
  items: string[];
  people?: boolean;
  action: string;
  placeholder: string;
  onAdd: (value: string) => Promise<unknown>;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  return (
    <section className="max-w-170">
      <h2 className="mb-0.5 font-semibold text-sm">{title}</h2>
      <p className="mb-2.5 text-muted-foreground text-xs">{description}</p>
      <div className="divide-y overflow-hidden rounded-xl border bg-card">
        {items.map((item) => (
          <div key={item} className="flex min-h-12 items-center gap-3 px-3.5 py-2.5">
            {people && <Avatar login={item} />}
            <span className="font-medium">{item}</span>
          </div>
        ))}
        <form
          className="flex min-h-12 items-center gap-2 px-3.5 py-2.5"
          onSubmit={async (event) => {
            event.preventDefault();
            await onAdd(value.trim()).then(
              () => {
                setValue("");
                setError(undefined);
              },
              (failure: Error) => setError(failure.message),
            );
          }}
        >
          <input
            required
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={placeholder}
            aria-label={action}
            className={`${field} h-7 w-56`}
          />
          <Button type="submit">
            <Icon name="plus" />
            {action}
          </Button>
          {error && <span className="text-destructive text-xs">{error}</span>}
        </form>
      </div>
    </section>
  );
}
