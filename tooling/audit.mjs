// Looks up known security problems in the packages people receive.
//   node tooling/audit.mjs [folder] [--inform]
// Fails on high and critical ones. With --inform it only reports them. When the
// package registry does not answer, it says so and exits with 2, not 1.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
const inform = args.includes("--inform");
const folder = args.find((a) => !a.startsWith("--")) ?? ".";
const say = (kind, text) =>
  console.log(process.env.GITHUB_ACTIONS ? `::${kind}::${text}` : text);

let report, problem;
// pnpm itself tries again a few times when the connection fails.
const { stdout, stderr } = spawnSync("pnpm", ["audit", "--prod", "--json"], {
  cwd: folder,
  encoding: "utf8",
  timeout: 240000,
});
try {
  const answer = JSON.parse(stdout);
  if (answer.metadata?.vulnerabilities) report = answer;
  else problem = answer.error?.message;
} catch {
  problem = stderr || stdout;
}
if (!report) {
  say(
    "error",
    `The package registry did not answer. This says nothing about the packages: run it again. ${String(problem ?? "").trim().split("\n")[0]}`,
  );
  process.exit(2);
}

const found = Object.values(report.advisories);
const serious = found.filter((a) => /^(high|critical)$/.test(a.severity));
const lines = [
  `Packages in ${folder === "." ? "the website" : folder}: ${found.length} known problems, ${serious.length} high or critical.`,
  ...serious.map((a) => `- ${a.severity}: ${a.module_name}, ${a.title} ${a.url}`),
];
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n\n");
if (serious.length) {
  say(inform ? "warning" : "error", lines[0]);
  if (!inform) process.exit(1);
}
