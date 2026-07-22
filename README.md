# kamal-schema

A JSON Schema for [Kamal](https://kamal-deploy.org)'s `config/deploy.yml`.

Kamal publishes no schema, so a deploy file is just plain YAML to an editor: no key
completion, no documentation on hover, no warning about a misspelled key. Pointing at this
schema restores all three. It is derived from Kamal's own source and rebuilt for every
Kamal release, so it does not drift out of date.

## Usage

Add a modeline to the top of `config/deploy.yml`:

```yaml
# yaml-language-server: $schema=https://febalist.github.io/kamal-schema/schemas/latest.json
```

Any editor that resolves YAML schemas will pick it up.

To pin the schema to a specific Kamal version, point at that version instead of `latest`:

```yaml
# yaml-language-server: $schema=https://febalist.github.io/kamal-schema/schemas/<kamal-version>.json
```

Every generated version stays available under `schemas/`.

## What it checks

Unknown and misspelled keys, value types, and the structural rules Kamal enforces — the
shape of `servers` and roles, `env` in both its plain and `clear`/`secret`/`tags` forms,
secret lookups in `registry`, mutually exclusive keys on accessories and the proxy, and
`x-` extensions, which Kamal accepts at the root only.

It deliberately does not require any key. `config/deploy.<destination>.yml` overlays are
partial by design and are matched by the same schema, so requiring `service` or
`builder.arch` would flag every one of them. Kamal remains the authority on whether a
config is complete and coherent; the schema catches what an editor can catch as you type.

## How it is built

`bin/generate` reads `lib/kamal/configuration/docs/*.yml` from a Kamal checkout — the
example configs `kamal docs` prints and `Kamal::Configuration::Validator` validates
against — and mirrors that validator's behaviour, including the places it deviates from
plain type matching. Key descriptions come from the comments above each key.

A schema is published only if it passes every check in `test/check.mjs`:

- Kamal's own test fixtures, the `kamal init` template and local samples all validate
- a corrupted copy of each is rejected, proving the schema is not a permissive stub
- a config per encoded rule is rejected
- verdicts agree with the real `Kamal::Configuration`, run over the same corpus, so no
  encoded rule is invented and no config Kamal accepts is flagged

## Development

Requires Ruby, Node and Bundler.

```sh
npm ci
bin/build <kamal-version>
```

This clones Kamal at that tag, generates the schema, runs every check and writes
`schemas/<kamal-version>.json`. Nothing is written if a check fails.
