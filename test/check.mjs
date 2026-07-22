// Checks a generated schema four ways:
//   1. every config in the accepted corpus validates (no false errors)
//   2. every corrupted copy of those is rejected (the schema is not a no-op)
//   3. every deliberately broken config is rejected (each encoded rule bites)
//   4. verdicts agree with the real Kamal validator, when they are available
// Checks 1 and 3 alone would both pass on a schema of `{}` or one of `false`.
//
// ajv is what yaml-language-server validates with, so the checks run against
// the same implementation editors use.
//
// usage: node test/check.mjs <schema.json> <corpus.json> [verdicts.json]

import { existsSync, readFileSync } from "node:fs";
import Ajv from "ajv";

const [schemaPath, corpusPath, verdictsPath] = process.argv.slice(2);

if (!schemaPath || !corpusPath) {
  console.error("usage: node test/check.mjs <schema.json> <corpus.json> [verdicts.json]");
  process.exit(2);
}

const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
const { accepted, rejected } = JSON.parse(readFileSync(corpusPath, "utf8"));

// Union types are deliberate: Kamal accepts strings, numbers and booleans alike
// wherever its example config carries a string.
// strictRequired is an ajv lint about self-documenting schemas; the mutual-exclusion
// rules (one of host/hosts/role/..., not both host and hosts) use bare `required`.
const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true, strictRequired: false });
const validate = ajv.compile(schema);

const lines = [];
const failures = [];
const fail = (label, detail) => {
  failures.push(label);
  lines.push(`  FAIL  ${label}`);
  if (detail) lines.push(`        ${detail}`);
};

lines.push(`Accepted corpus (${Object.keys(accepted).length}) — every one must validate:`);
for (const [name, config] of Object.entries(accepted)) {
  if (!validate(config)) {
    fail(name, validate.errors.map((e) => `${e.instancePath || "/"} ${e.message}`).slice(0, 4).join("; "));
  }
}
if (!failures.length) lines.push("  all pass");

// Passing the corpus proves nothing on its own — a schema of `{}` would too.
// Corrupting each config shows the schema actually engages with its contents.
lines.push("", "Corrupted copies — every mutant must be rejected:");
let mutants = 0;
const beforeMutants = failures.length;
for (const [name, config] of Object.entries(accepted)) {
  // null is the one injection nothing accepts: closed objects reject the unknown key,
  // and the open maps (env, aliases, accessories, roles) reject the value.
  const cases = [["unknown root key", { ...config, __bogus__: null }]];

  for (const [key, value] of Object.entries(config)) {
    // Root `x-` sections are extensions Kamal ignores entirely, so nothing there is invalid.
    if (key.startsWith("x-")) continue;

    if (value && typeof value === "object" && !Array.isArray(value)) {
      cases.push([`unknown key in ${key}`, { ...config, [key]: { ...value, __bogus__: null } }]);
    }
  }

  for (const [label, mutant] of cases) {
    mutants++;
    if (validate(mutant)) fail(`${name}: ${label}`);
  }
}
if (failures.length === beforeMutants) lines.push(`  ${mutants} mutants, all rejected`);

lines.push("", `Broken configs (${Object.keys(rejected).length}) — every one must be rejected:`);
const beforeBroken = failures.length;
for (const [label, config] of Object.entries(rejected)) {
  if (validate(config)) fail(label);
}
if (failures.length === beforeBroken) lines.push("  all rejected");

const known = Object.keys(schema.properties);
const used = new Set(Object.values(accepted).flatMap((c) => Object.keys(c)));
const untouched = known.filter((k) => !used.has(k));
lines.push("", `Root-key coverage: ${known.length - untouched.length}/${known.length} exercised by the corpus`);
if (untouched.length) lines.push(`  never exercised: ${untouched.join(", ")}`);

// The schema is derived from reading Kamal's validators, so it is only as good as that
// reading. Comparing verdicts on the same corpus replaces the reading with evidence.
if (verdictsPath && existsSync(verdictsPath)) {
  const verdicts = JSON.parse(readFileSync(verdictsPath, "utf8"));
  let confirmed = 0;

  lines.push("", "Differential against the real Kamal validator:");

  // A config Kamal accepts but the schema rejects is a false error in the user's editor —
  // the one failure mode that makes the schema worse than having none.
  for (const [name, config] of Object.entries(accepted)) {
    if (verdicts[`accepted/${name}`]?.verdict === "valid" && !validate(config)) {
      fail(`false error on ${name}`, validate.errors[0]?.message);
    }
  }

  // A broken config Kamal happily accepts means the encoded rule does not exist.
  for (const label of Object.keys(rejected)) {
    const verdict = verdicts[`rejected/${label}`];
    if (verdict?.verdict === "valid") fail(`rule not enforced by Kamal: ${label}`);
    else if (verdict) confirmed++;
  }

  lines.push(`  ${confirmed}/${Object.keys(rejected).length} broken configs confirmed rejected by Kamal too`);

  // Kamal enforces context-dependent rules the schema deliberately leaves out, because
  // `config/deploy.<destination>.yml` overlays are partial by design and share the schema.
  const permissive = Object.entries(accepted)
    .filter(([name]) => verdicts[`accepted/${name}`]?.verdict === "invalid")
    .map(([name]) => `  ${name} -> ${verdicts[`accepted/${name}`].message}`);

  if (permissive.length) {
    lines.push("", `Accepted by the schema, rejected by Kamal (${permissive.length}, deliberate):`);
    lines.push(...permissive);
  }
} else {
  lines.push("", "Differential skipped — no verdicts file given");
}

console.log(lines.join("\n"));
process.exit(failures.length === 0 ? 0 : 1);
