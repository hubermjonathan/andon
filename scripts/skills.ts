import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).split("\n").filter(Boolean);
const heading = "## Files this skill covers";

const files = git("ls-files", "--cached", "--others", "--exclude-standard").filter((file) => existsSync(file));
const skills = files
  .filter((file) => /\/\.agents\/skills\/[^/]+\/SKILL\.md$/.test(file))
  .map((path) => {
    const section = readFileSync(path, "utf8").split(heading)[1]?.split(/^#/m)[0] ?? "";
    return { path, covers: [...section.matchAll(/^- `([^`]+)`/gm)].map((match) => match[1] ?? "") };
  });
const covered = (file: string, entry: string) => (entry.endsWith("/") ? file.startsWith(entry) : file === entry);
const skillsFor = (file: string) => skills.filter((skill) => skill.covers.some((entry) => covered(file, entry)));
const needsSkill = (file: string) => /^(packages|bin)\//.test(file) && !/\/\.(agents|claude)\//.test(file);

if (process.argv.includes("--check")) {
  const problems = [
    ...skills.filter((skill) => skill.covers.length === 0).map((skill) => `${skill.path} has no "${heading}" list.`),
    ...skills.flatMap((skill) =>
      skill.covers
        .filter((entry) => !files.some((file) => covered(file, entry)))
        .map((entry) => `${skill.path} covers ${entry}, which doesn't exist.`),
    ),
    ...files
      .filter((file) => needsSkill(file) && skillsFor(file).length === 0)
      .map(
        (file) => `No verify skill covers ${file}. Add it to its domain's skill, or write a skill for a new domain.`,
      ),
  ];
  for (const problem of problems) console.error(problem);
  process.exitCode = problems.length ? 1 : 0;
} else {
  const base = git("merge-base", "HEAD", process.argv[2] ?? "origin/main")[0] ?? "HEAD";
  const changed = [
    ...new Set([...git("diff", "--name-only", base), ...git("ls-files", "--others", "--exclude-standard")]),
  ].filter(needsSkill);
  const listed = skills.filter((skill) => changed.some((file) => skillsFor(file).includes(skill)));
  if (!listed.length) console.log("No verify skill covers the files you changed.");
  else
    console.log(
      "Follow each verify skill below, and update it in this change wherever your change makes it wrong or incomplete.\n",
    );
  for (const skill of listed) {
    console.log(skill.path);
    for (const file of changed.filter((file) => skillsFor(file).includes(skill))) console.log(`  ${file}`);
  }
}
