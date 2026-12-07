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

const Team = z.strictObject({
  name: z.string(),
  members: z.array(z.string()),
  categories: z.array(z.string()),
});

const Me = z.strictObject({ login: z.string(), teams: z.array(z.string()) });

export const eventKinds = ["deposited", "updated", "moved", "returned", "left", "team"] as const;

const DepositEvent = z.strictObject({
  id: z.number().int(),
  at: z.string(),
  kind: z.enum(eventKinds).exclude(["team"]),
  team: z.string().nullable().describe("The team inbox it changed"),
  person: z.string().nullable().describe("The personal inbox it changed"),
  deposit: Deposit,
  before: Deposit.optional().describe("For updated, the deposit before the change"),
  reason: z.enum(["merged", "closed", "reviewed"]).optional().describe("For left, why the PR left the inbox"),
});

const TeamEvent = z.strictObject({
  id: z.number().int(),
  at: z.string(),
  kind: z.literal("team"),
  team: z.string(),
  person: z.null(),
  info: Team,
});

export const StreamEvent = z.union([DepositEvent, TeamEvent]);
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
    input: z.strictObject({ name }),
    output: Team,
  },
  team: {
    method: "GET",
    path: "/api/teams/:team",
    description: "Show a team's members and categories",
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
