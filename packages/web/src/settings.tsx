import type { Input, Output } from "@prq/contract";
import { type ReactNode, useState } from "react";
import { call, useCall } from "./api.ts";
import { ReviewersDialog } from "./dialogs.tsx";
import { PluginSettings } from "./plugins.tsx";
import { Avatar, Button, field, Icon, type IconName, Label, Link, nav, PriorityToggles, Row, Section } from "./ui.tsx";

type Team = Output<"team">;
type Page = { key: string; title: string; icon: IconName };
type Group = { title: string; pages: Page[] };

const sections: Page[] = [
  { key: "members", title: "Members", icon: "users" },
  { key: "categories", title: "Categories", icon: "tag" },
  { key: "notifications", title: "Notifications", icon: "clock" },
];

const pluginPages = (plugins: Output<"plugins">, scope: "team" | "person"): Page[] =>
  plugins.filter((plugin) => plugin[scope]).map(({ name, title }) => ({ key: `plugins/${name}`, title, icon: "plug" }));

function Layout({
  back,
  base,
  groups,
  current,
  children,
}: {
  back: { to: string; title: string };
  base: string;
  groups: Group[];
  current?: Page;
  children: ReactNode;
}) {
  return (
    <>
      <aside className="flex w-50 flex-none flex-col border-r bg-sidebar px-2 pb-2">
        <div className="h-3" />
        <Link to={back.to} className={`${nav(false)} text-muted-foreground`}>
          <Icon name="left" />
          Back to {back.title}
        </Link>
        {groups
          .filter(({ pages }) => pages.length)
          .map(({ title, pages }) => (
            <div key={title} className="flex flex-col">
              <div className="px-2 pt-3 pb-1 font-medium text-muted-foreground text-xs">{title}</div>
              {pages.map(({ key, title, icon }) => (
                <Link key={key} to={`${base}/${key}`} className={nav(key === current?.key)}>
                  <Icon name={icon} className="size-3.5 text-muted-foreground" />
                  {title}
                </Link>
              ))}
            </div>
          ))}
      </aside>
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 flex-none items-center border-b px-4">
          <h1 className="font-medium text-sm">{current?.title}</h1>
        </header>
        <div className="flex-1 overflow-y-auto px-6 pt-5 pb-6">{children}</div>
      </main>
    </>
  );
}

export function TeamSettings({ team, section }: { team: string; section: string }) {
  const info = useCall("team", { team });
  const plugins = useCall("plugins", {}).data;
  const groups = [
    { title: `${team} settings`, pages: sections },
    { title: "Plugins", pages: pluginPages(plugins ?? [], "team") },
  ];
  const pages = groups.flatMap(({ pages }) => pages);
  const current = pages.find(({ key }) => key === section) ?? (plugins && pages[0]);
  const plugin = plugins?.find(({ name }) => `plugins/${name}` === current?.key);
  return (
    <Layout
      back={{ to: `/teams/${team}`, title: team }}
      base={`/teams/${team}/settings`}
      groups={groups}
      current={current}
    >
      {info.error && <p className="text-destructive">{info.error.message}</p>}
      {info.data && current?.key === "members" && <Members info={info.data} />}
      {info.data && current?.key === "categories" && <Categories info={info.data} />}
      {info.data && current?.key === "notifications" && <Notifications info={info.data} />}
      {info.data && plugin?.team && <PluginSettings key={plugin.name} team={team} plugin={plugin} />}
    </Layout>
  );
}

export function MySettings({ section }: { section: string }) {
  const plugins = useCall("plugins", {}).data;
  const pages = pluginPages(plugins ?? [], "person");
  const current = pages.find(({ key }) => key === section) ?? pages[0];
  const plugin = plugins?.find(({ name }) => `plugins/${name}` === current?.key);
  return (
    <Layout
      back={{ to: "/", title: "My inbox" }}
      base="/settings"
      groups={[{ title: "Your settings", pages }]}
      current={current}
    >
      {plugins && !plugin && <p className="text-muted-foreground">No plugin has settings for you.</p>}
      {plugin?.person && <PluginSettings key={plugin.name} plugin={plugin} />}
    </Layout>
  );
}

function AddRow({
  action,
  placeholder,
  onAdd,
}: {
  action: string;
  placeholder: string;
  onAdd: (value: string) => Promise<unknown>;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  return (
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
  );
}

function Members({ info }: { info: Team }) {
  return (
    <Section title="Members" description="Every member sees the team's inbox and can change every setting.">
      {info.members.map((login) => (
        <Row key={login}>
          <Avatar login={login} />
          <span className="font-medium">{login}</span>
        </Row>
      ))}
      <AddRow
        action="Add member"
        placeholder="GitHub login"
        onAdd={(login) => call("addMember", { team: info.name, login })}
      />
    </Section>
  );
}

function Chips({ logins, empty }: { logins: string[]; empty: string }) {
  if (!logins.length) return <span className="min-w-0 flex-1 text-muted-foreground text-xs">{empty}</span>;
  return (
    <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
      {logins.map((login) => (
        <span
          key={login}
          className="inline-flex h-6 items-center gap-1.5 rounded-full border bg-background pr-2 pl-0.5"
        >
          <Avatar login={login} />
          {login}
        </span>
      ))}
    </div>
  );
}

type Editing = { category?: string; reviewers: string[] };

function Categories({ info }: { info: Team }) {
  const [editing, setEditing] = useState<Editing>();
  const edit = (label: string, target: Editing) => (
    <Button variant="ghost" aria-label={`Edit ${label}'s reviewers`} onClick={() => setEditing(target)}>
      Edit
    </Button>
  );
  return (
    <>
      <Section
        title="Categories"
        description="Each category has its own reviewers. prq notifies them at the priorities the team picks in Notifications."
      >
        {info.categories.map(({ name, reviewers }) => (
          <Row key={name}>
            <span className="w-28 flex-none font-medium">{name}</span>
            <Chips logins={reviewers} empty="Default reviewers" />
            {edit(name, { category: name, reviewers })}
          </Row>
        ))}
        <Row>
          <span className="w-28 flex-none text-muted-foreground">No category</span>
          <Chips logins={info.reviewers} empty={`Default reviewers: everyone on ${info.name}`} />
          {edit("No category", { reviewers: info.reviewers })}
        </Row>
        <AddRow
          action="Add category"
          placeholder="ios"
          onAdd={(name) => call("addCategory", { team: info.name, name })}
        />
      </Section>
      {editing && (
        <ReviewersDialog
          title={editing.category ? `Reviewers for ${editing.category}` : "Default reviewers"}
          subtitle={
            editing.category
              ? "With no one picked, the team's default reviewers review it."
              : "They review PRs with no category, and categories with no reviewers. With no one picked, every member does."
          }
          members={info.members}
          selected={editing.reviewers}
          onSave={(reviewers) =>
            editing.category
              ? call("updateCategory", { team: info.name, category: editing.category, reviewers })
              : call("updateTeam", { team: info.name, reviewers })
          }
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  );
}

const zones = [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])];

function TimeField({ label, value, onSave }: { label: string; value: string; onSave: (time: string) => void }) {
  return (
    <input
      key={value}
      type="time"
      defaultValue={value}
      aria-label={label}
      onBlur={(event) => event.target.value && event.target.value !== value && onSave(event.target.value)}
      className={`${field} h-7 w-32 px-2`}
    />
  );
}

function Notifications({ info }: { info: Team }) {
  const [error, setError] = useState<string>();
  const update = (change: Omit<Input<"updateTeam">, "team">) =>
    call("updateTeam", { team: info.name, ...change }).then(
      () => setError(undefined),
      (failure: Error) => setError(failure.message),
    );
  return (
    <Section
      title="Notifications"
      description="When prq notifies the reviewers on desktop. Plugins follow the same quiet hours."
      error={error}
    >
      <Row>
        <Label title="Time zone" />
        <select
          value={info.timeZone}
          onChange={(event) => update({ timeZone: event.target.value })}
          aria-label="Time zone"
          className={`${field} h-7 w-56 px-2`}
        >
          {zones.map((zone) => (
            <option key={zone}>{zone}</option>
          ))}
        </select>
      </Row>
      <Row>
        <Label title="Quiet hours" hint="Notifications wait until they end." />
        <TimeField label="Quiet hours start" value={info.quietStart} onSave={(quietStart) => update({ quietStart })} />
        <span className="text-muted-foreground">to</span>
        <TimeField label="Quiet hours end" value={info.quietEnd} onSave={(quietEnd) => update({ quietEnd })} />
      </Row>
      <Row>
        <Label title="Notify on" hint="Pick any. A new team notifies on P0, P1, and P2." />
        <PriorityToggles
          label="Notify on"
          options={[0, 1, 2, 3]}
          value={info.notify}
          onChange={(notify) =>
            update({ notify, skipQuietHours: info.skipQuietHours.filter((priority) => notify.includes(priority)) })
          }
        />
      </Row>
      <Row>
        <Label title="Skip quiet hours" hint="These notify right away, at any hour." />
        {info.notify.length ? (
          <PriorityToggles
            label="Skip quiet hours"
            options={info.notify}
            value={info.skipQuietHours}
            onChange={(skipQuietHours) => update({ skipQuietHours })}
          />
        ) : (
          <span className="text-muted-foreground text-xs">No priority notifies</span>
        )}
      </Row>
    </Section>
  );
}
