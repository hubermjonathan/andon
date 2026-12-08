import { mkdir, readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

export type Db = Pick<PGlite, "query" | "exec" | "transaction">;

export async function migrate(db: Db, folder: URL, prefix = "") {
  await db.exec("create table if not exists migrations (name text primary key)");
  const done = new Set((await db.query<{ name: string }>("select name from migrations")).rows.map((row) => row.name));
  for (const file of (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort()) {
    const name = `${prefix}${file}`;
    if (done.has(name)) continue;
    const sql = await readFile(new URL(file, folder), "utf8");
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query("insert into migrations (name) values ($1)", [name]);
    });
  }
}

export async function openDb(dataDir?: string): Promise<Db> {
  if (dataDir) await mkdir(dataDir, { recursive: true });
  const db = await PGlite.create(dataDir);
  await migrate(db, new URL("../migrations/", import.meta.url));
  return db;
}
