// server.json is what the official MCP registry lists. The registry refuses a server.json whose
// name differs from the npm package's mcpName, so every release must keep the two files in step.
//
//   node .github/check-server-json.mjs                 compare server.json with package.json
//   node .github/check-server-json.mjs --wait-for-npm  also wait (the workflow step sets the time
//                                                      limit) until npm serves that exact version
//                                                      with the same mcpName
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const read = (file) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const server = read("server.json");
const pkg = read("package.json");

const problems = [];
const expect = (label, actual, wanted) => {
  if (actual !== wanted) problems.push(`${label} is ${JSON.stringify(actual)}, expected ${JSON.stringify(wanted)}`);
};

const npmPackages = (server.packages ?? []).filter((entry) => entry.registryType === "npm");
expect("number of npm packages in server.json", npmPackages.length, 1);
expect("server.json name (must equal package.json mcpName)", server.name, pkg.mcpName);
expect("server.json version", server.version, pkg.version);
expect("server.json packages[0].identifier", npmPackages[0]?.identifier, pkg.name);
expect("server.json packages[0].version", npmPackages[0]?.version, pkg.version);
if (typeof server.description !== "string" || server.description.length === 0 || server.description.length > 100) {
  problems.push(`server.json description must be 1 to 100 characters, it is ${server.description?.length ?? 0}`);
}

if (problems.length > 0) {
  console.error(`server.json does not match package.json:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`server.json ok: ${server.name} ${server.version} (${pkg.name})`);

if (process.argv.includes("--wait-for-npm")) {
  const url = `https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/${encodeURIComponent(pkg.version)}`;
  for (;;) {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (response.status === 404) {
      await response.body?.cancel();
      console.log(`${pkg.name}@${pkg.version} is not on npm yet, checking again in 15 s`);
      await sleep(15_000);
      continue;
    }
    if (!response.ok) {
      console.error(`npm answered HTTP ${response.status} for ${url}`);
      process.exit(1);
    }
    const published = await response.json();
    if (published.name !== pkg.name || published.version !== pkg.version || published.mcpName !== server.name) {
      console.error(
        `npm serves ${published.name}@${published.version} with mcpName ${JSON.stringify(published.mcpName)}, expected mcpName ${JSON.stringify(server.name)}`,
      );
      process.exit(1);
    }
    console.log(`npm serves ${published.name}@${published.version} with mcpName ${published.mcpName}`);
    break;
  }
}
