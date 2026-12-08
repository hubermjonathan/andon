import { z } from "zod";
import { definePlugin } from "../plugins.ts";

export default definePlugin({
  name: "echo",
  title: "Echo",
  team: z.object({
    channel: z.string().optional().describe("Where it posts"),
    token: z.string().optional().meta({ secret: true }).describe("Its bot token"),
    priorities: z.array(z.coerce.number().int().min(0).max(3)).default([0, 1, 2]).describe("The priorities it posts"),
  }),
  person: z.object({ handle: z.string().optional().describe("Your handle there") }),
  migrations: new URL("./migrations/", import.meta.url),
  async events(event, context, now) {
    if (event.kind !== "deposited" || event.team === null) return;
    await context.later(`post:${event.deposit.id}`, "post", now, { deposit: event.deposit.id, team: event.team });
  },
  jobs: {
    async post(data, context) {
      const { deposit, team } = data as { deposit: number; team: string };
      const settings = await context.teamSettings(team);
      await context.db.query("insert into echo_posts (deposit, team, channel, token_set) values ($1, $2, $3, $4)", [
        deposit,
        team,
        settings.channel ?? null,
        settings.token !== undefined,
      ]);
    },
  },
});
