// Every journey file must run in exactly one part of checks.yml. Without this, a
// new file would never run on GitHub and nobody would notice.
import { readFileSync, readdirSync } from "node:fs";
import { parse } from "yaml";

const { jobs } = parse(readFileSync(".github/workflows/checks.yml", "utf8"));
let wrong = false;
for (const [job, folder] of [
  ["browser", "tests/e2e"],
  ["android", "tests/android"],
]) {
  const listed = jobs[job].strategy.matrix.include
    .flatMap((part) => part.files.split(" "))
    .sort();
  const present = readdirSync(folder)
    .filter((f) => f.endsWith(".spec.ts"))
    .map((f) => f.replace(".spec.ts", ""))
    .sort();
  if (listed.join() !== present.join()) {
    wrong = true;
    console.error(
      `${job} in checks.yml runs: ${listed.join(" ")}\n${folder} contains: ${present.join(" ")}`,
    );
  }
}
if (wrong) process.exit(1);
console.log("Every journey file runs in one part.");
