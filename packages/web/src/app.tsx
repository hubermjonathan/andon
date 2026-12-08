import { useState } from "react";
import { Live, useCall } from "./api.ts";
import { CreateTeam } from "./dialogs.tsx";
import { Inbox } from "./inbox.tsx";
import { MySettings, TeamSettings } from "./settings.tsx";
import { Avatar, button, GitHubMark, Icon, Link, nav, type Route, useRoute } from "./ui.tsx";

export function App() {
  const me = useCall("me", {});
  if (me.error?.status === 401) return <SignIn />;
  if (me.error) return <p className="p-6 text-destructive">{me.error.message}</p>;
  if (!me.data) return null;
  return (
    <Live>
      <Shell />
    </Live>
  );
}

function Shell() {
  const route = useRoute();
  const me = useCall("me", {}).data;
  if (!me) return null;
  return (
    <div className="flex h-screen">
      {route.settings !== undefined && route.team && <TeamSettings team={route.team} section={route.settings} />}
      {route.settings !== undefined && !route.team && <MySettings section={route.settings} />}
      {route.settings === undefined && (
        <>
          <Sidebar login={me.login} teams={me.teams} route={route} />
          <Inbox key={route.team ?? ""} team={route.team} teams={me.teams} />
        </>
      )}
    </div>
  );
}

function Count({ team }: { team?: string }) {
  const inbox = useCall("inbox", team ? { team } : {}).data;
  return <span className="ml-auto text-muted-foreground text-xs tabular-nums">{inbox?.length ?? ""}</span>;
}

function Sidebar({ login, teams, route }: { login: string; teams: string[]; route: Route }) {
  const [creating, setCreating] = useState(false);
  const personal = useCall("plugins", {}).data?.some((plugin) => plugin.person);
  return (
    <aside className="flex w-50 flex-none flex-col border-r bg-sidebar px-2 pb-2">
      <div className="flex h-11 items-center px-2 font-semibold text-sm tracking-tight">prq</div>
      <Link to="/" className={nav(!route.team)}>
        <Icon name="inbox" className="size-3.5 text-muted-foreground" />
        My inbox
        <Count />
      </Link>
      <div className="flex items-center justify-between px-2 pt-3 pb-1 font-medium text-muted-foreground text-xs">
        Teams
        <button type="button" aria-label="Create a team" onClick={() => setCreating(true)}>
          <Icon name="plus" />
        </button>
      </div>
      {teams.map((team) => (
        <Link key={team} to={`/teams/${team}`} className={nav(route.team === team)}>
          <Icon name="users" className="size-3.5 text-muted-foreground" />
          {team}
          <Count team={team} />
        </Link>
      ))}
      {teams.length === 0 && <p className="px-2 text-muted-foreground text-xs">Create a team to share an inbox.</p>}
      <div className="flex-1" />
      <div className="-mx-2 -mb-2 flex h-9 items-center gap-2 border-t px-3.5">
        <Avatar login={login} />
        {login}
        <span className="flex-1" />
        {personal && (
          <Link to="/settings" className="text-muted-foreground hover:text-foreground">
            <Icon name="gear" />
            <span className="sr-only">Your settings</span>
          </Link>
        )}
        <button
          type="button"
          aria-label="Sign out"
          className="text-muted-foreground hover:text-foreground"
          onClick={async () => {
            await fetch("/auth/sign-out", { method: "POST" });
            location.assign("/");
          }}
        >
          <Icon name="out" />
        </button>
      </div>
      {creating && <CreateTeam onClose={() => setCreating(false)} />}
    </aside>
  );
}

function SignIn() {
  return (
    <div className="grid h-screen place-items-center bg-sidebar px-6">
      <div className="flex w-85 flex-col items-center gap-3 text-center">
        <div className="grid size-10 place-items-center rounded-[10px] bg-foreground font-bold text-background text-sm tracking-tight">
          prq
        </div>
        <h1 className="mt-1 font-semibold text-xl tracking-tight">Sign in to prq</h1>
        <p className="text-muted-foreground">
          Your team's PR inbox. prq reads your pull requests and can't change anything on GitHub.
        </p>
        <a href="/auth/github" className={button("primary", "mt-2 h-9 w-full text-sm")}>
          <GitHubMark />
          Continue with GitHub
        </a>
        <p className="mt-1 text-muted-foreground text-xs">
          In a terminal, sign in with <code className="rounded bg-hover px-1.5 py-px font-mono">prq login</code>.
        </p>
      </div>
    </div>
  );
}
