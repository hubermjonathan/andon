import { z } from "zod";

const name = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9-]{0,38}$/,
    "Use up to 39 lowercase letters, digits, and dashes, starting with a letter or digit",
  );
const login = z
  .string()
  .regex(/^[A-Za-z0-9-]{1,39}$/, "A GitHub login")
  .toLowerCase();
const id = z.coerce.number().int().positive();

const Priority = z.coerce
  .number()
  .int()
  .min(0)
  .max(3)
  .describe("0 now, 1 within a few working hours, 2 today or tomorrow, 3 backlog");

const Priorities = z.array(Priority);

const TimeZone = z.string().refine((zone) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}, "An IANA time zone, such as America/Los_Angeles");

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "A 24-hour time, such as 19:00");

const PullRequestUrl = z
  .url()
  .regex(
    /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/,
    "A GitHub pull request URL, such as https://github.com/owner/repo/pull/1",
  );

const Deposit = z.strictObject({
  id: z.number().int(),
  url: z.string(),
  repo: z.string(),
  number: z.number().int(),
  person: z.string().nullable().describe("Whose personal inbox it's in, or null when it's in a team's inbox"),
  team: z
    .string()
    .nullable()
    .describe("The team whose inbox it's in, or for a personal deposit, the team it's headed for"),
  depositor: z.string(),
  title: z.string().nullable().describe("The PR's title on GitHub"),
  author: z.string().nullable().describe("Who opened the PR on GitHub"),
  fromTeam: z.boolean().nullable().describe("Whether the PR's author is on the deposit's team, or null with no team"),
  note: z.string().nullable(),
  priority: z.number().int().nullable(),
  category: z.string().nullable(),
  depositedAt: z.string(),
});

const Category = z.strictObject({
  name: z.string(),
  reviewers: z.array(z.string()).describe("Who reviews its PRs. Empty means the team's default reviewers"),
});

const Team = z.strictObject({
  name: z.string(),
  members: z.array(z.string()),
  categories: z.array(Category),
  reviewers: z.array(z.string()).describe("Who reviews PRs with no category. Empty means every member"),
  timeZone: z.string(),
  quietStart: z.string().describe("When quiet hours start, in the team's time zone"),
  quietEnd: z.string().describe("When quiet hours end. The same as quietStart means no quiet hours"),
  notify: z.array(z.number().int()).describe("The priorities that notify the reviewers"),
  skipQuietHours: z.array(z.number().int()).describe("The priorities that notify right away, even in quiet hours"),
});

const Json = z.record(z.string(), z.unknown());

const Plugin = z.strictObject({
  name: z.string(),
  title: z.string(),
  team: Json.nullable().describe("The JSON schema of its settings for each team, or null when it has none"),
  person: Json.nullable().describe("The JSON schema of its settings for each person, or null when it has none"),
});

const Settings = z.strictObject({
  plugin: z.string(),
  values: Json.describe("Every setting but the secret ones, with the plugin's defaults filled in"),
  secrets: z.array(z.string()).describe("The secret settings that are set. prq never sends their values back"),
});

const changes = Json.describe("The settings to change, as JSON. A null unsets a setting");

const Me = z.strictObject({ login: z.string(), teams: z.array(z.string()) });

export const eventKinds = ["deposited", "updated", "moved", "returned", "left", "team", "notify", "settings"] as const;

const DepositEvent = z.strictObject({
  id: z.number().int(),
  at: z.string(),
  kind: z.enum(eventKinds).exclude(["team", "notify", "settings"]),
  team: z.string().nullable().describe("The team inbox it changed"),
  person: z.string().nullable().describe("The personal inbox it changed"),
  by: z.string().nullable().describe("Who made the change, or null when prq made it"),
  deposit: Deposit,
  before: Deposit.optional().describe("For updated, the deposit before the change"),
  reason: z.enum(["merged", "closed", "reviewed"]).optional().describe("For left, why the PR left the inbox"),
  review: z
    .enum(["approved", "changes_requested", "commented"])
    .optional()
    .describe("For returned, and for left when reviewed, the state of the member's review"),
});

const TeamEvent = z.strictObject({
  id: z.number().int(),
  at: z.string(),
  kind: z.literal("team"),
  team: z.string(),
  person: z.null(),
  info: Team,
});

const NotifyEvent = z.strictObject({
  id: z.number().int(),
  at: z.string(),
  kind: z.literal("notify"),
  team: z.null(),
  person: z.string().describe("Who to notify"),
  deposit: Deposit,
  reason: z
    .enum(["landed", "raised", "returned"])
    .describe("It landed in the inbox, a member raised its priority, or a review sent it back"),
});

const SettingsEvent = z.strictObject({
  id: z.number().int(),
  at: z.string(),
  kind: z.literal("settings"),
  team: z.string().nullable().describe("The team whose settings changed"),
  person: z.string().nullable().describe("The person whose settings changed"),
  by: z.string(),
  ...Settings.shape,
});

export const StreamEvent = z.union([DepositEvent, TeamEvent, NotifyEvent, SettingsEvent]);
export type StreamEvent = z.infer<typeof StreamEvent>;
export const eventStream = "/api/events";

export const ApiError = z.strictObject({ error: z.string() });

type Method = "GET" | "POST" | "PATCH";

export type Operation = {
  method: Method;
  path: string;
  description: string;
  input: z.ZodObject;
  output: z.ZodType;
};

export const operations = {
  me: {
    method: "GET",
    path: "/api/me",
    description: "Show who you're signed in as, and your teams",
    input: z.strictObject({}),
    output: Me,
  },
  createTeam: {
    method: "POST",
    path: "/api/teams",
    description: "Create a team, with you as its first member",
    input: z.strictObject({ name, timeZone: TimeZone.optional().describe("The team's time zone. Defaults to UTC") }),
    output: Team,
  },
  team: {
    method: "GET",
    path: "/api/teams/:team",
    description: "Show a team's members, categories, reviewers, and when it notifies",
    input: z.strictObject({ team: name }),
    output: Team,
  },
  addMember: {
    method: "POST",
    path: "/api/teams/:team/members",
    description: "Add a member to a team you're in",
    input: z.strictObject({ team: name, login }),
    output: Team,
  },
  addCategory: {
    method: "POST",
    path: "/api/teams/:team/categories",
    description: "Add a category to a team you're in",
    input: z.strictObject({ team: name, name }),
    output: Team,
  },
  updateTeam: {
    method: "PATCH",
    path: "/api/teams/:team",
    description: "Change a team's default reviewers, time zone, quiet hours, or which priorities notify",
    input: z.strictObject({
      team: name,
      reviewers: z.array(login).optional().describe("Who reviews PRs with no category. Empty means every member"),
      timeZone: TimeZone.optional(),
      quietStart: Time.optional(),
      quietEnd: Time.optional(),
      notify: Priorities.optional().describe("The priorities that notify the reviewers"),
      skipQuietHours: Priorities.optional().describe("The priorities that notify right away, even in quiet hours"),
    }),
    output: Team,
  },
  updateCategory: {
    method: "PATCH",
    path: "/api/teams/:team/categories/:category",
    description: "Set who reviews a category's PRs",
    input: z.strictObject({
      team: name,
      category: name,
      reviewers: z.array(login).describe("Empty means the team's default reviewers"),
    }),
    output: Team,
  },
  deposit: {
    method: "POST",
    path: "/api/deposits",
    description:
      "Deposit a PR. With a team, it goes straight into that team's inbox. Without one, it goes into your personal inbox, and `for` can name the team it's headed for.",
    input: z.strictObject({
      url: PullRequestUrl,
      team: name.optional().describe("Deposit straight into this team's inbox"),
      for: name.optional().describe("Deposit into your personal inbox, headed for this team"),
      note: z.string().max(500).optional(),
      priority: Priority.optional(),
      category: name.optional(),
    }),
    output: Deposit,
  },
  inbox: {
    method: "GET",
    path: "/api/inbox",
    description: "List the PRs in your personal inbox, or in a team's inbox",
    input: z.strictObject({ team: name.optional() }),
    output: z.array(Deposit),
  },
  update: {
    method: "PATCH",
    path: "/api/deposits/:id",
    description: "Change a deposit's note, priority, or category",
    input: z.strictObject({
      id,
      note: z.string().max(500).optional(),
      priority: Priority.optional(),
      category: name.optional(),
    }),
    output: Deposit,
  },
  move: {
    method: "POST",
    path: "/api/deposits/:id/move",
    description: "Move a PR from your personal inbox into the inbox of the team it's headed for",
    input: z.strictObject({ id, team: name.optional() }),
    output: Deposit,
  },
  plugins: {
    method: "GET",
    path: "/api/plugins",
    description: "List the server's plugins, and the settings each one takes",
    input: z.strictObject({}),
    output: z.array(Plugin),
  },
  teamSettings: {
    method: "GET",
    path: "/api/teams/:team/plugins/:plugin",
    description: "Show a team's settings for a plugin",
    input: z.strictObject({ team: name, plugin: name }),
    output: Settings,
  },
  updateTeamSettings: {
    method: "PATCH",
    path: "/api/teams/:team/plugins/:plugin",
    description: "Change a team's settings for a plugin",
    input: z.strictObject({ team: name, plugin: name, settings: changes }),
    output: Settings,
  },
  mySettings: {
    method: "GET",
    path: "/api/me/plugins/:plugin",
    description: "Show your own settings for a plugin, which apply in all your teams",
    input: z.strictObject({ plugin: name }),
    output: Settings,
  },
  updateMySettings: {
    method: "PATCH",
    path: "/api/me/plugins/:plugin",
    description: "Change your own settings for a plugin, which apply in all your teams",
    input: z.strictObject({ plugin: name, settings: changes }),
    output: Settings,
  },
} as const satisfies Record<string, Operation>;

export type Operations = typeof operations;
export type Name = keyof Operations;
export type Input<N extends Name> = z.input<Operations[N]["input"]>;
export type Parsed<N extends Name> = z.output<Operations[N]["input"]>;
export type Output<N extends Name> = z.output<Operations[N]["output"]>;

const params = (path: string) => [...path.matchAll(/:([a-z]+)/g)].map((match) => match[1] as string);

export function request(operation: Operation, input: Record<string, unknown>) {
  const names = params(operation.path);
  const path = operation.path.replace(/:([a-z]+)/g, (_, key: string) => encodeURIComponent(String(input[key])));
  const rest = Object.fromEntries(
    Object.entries(input).filter(([key, value]) => !names.includes(key) && value !== undefined),
  );
  if (operation.method === "GET") {
    const query = new URLSearchParams(Object.entries(rest).map(([key, value]) => [key, String(value)])).toString();
    return { path: query ? `${path}?${query}` : path, body: undefined };
  }
  return { path, body: rest };
}
