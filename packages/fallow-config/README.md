# @neon-pixels/fallow-config

Shared [fallow](https://fallow.tools) configuration for Neon Pixels projects.

## Install

```sh
pnpm add -D fallow @neon-pixels/fallow-config
```

fallow is a peer dependency, so install it yourself. fallow 3.45 or newer and fallow 4 are supported. The two majors read different config keys, so there is one preset file for each:

| fallow      | `extends`                                      |
| ----------- | ---------------------------------------------- |
| 3.45 to 3.x | `npm:@neon-pixels/fallow-config`               |
| 4           | `npm:@neon-pixels/fallow-config/fallow-4.json` |

## Usage

fallow [extends a config from an npm package](https://fallow.tools/docs/configuration/overview/) with an `npm:` specifier. In `.fallowrc.json` (on fallow 4, use the `fallow-4.json` specifier from the table above, here and in the next example):

```json
{
  "$schema": "https://fallow.tools/schema.json",
  "extends": "npm:@neon-pixels/fallow-config",
  "entry": ["server/db/index.ts"],
  "ignoreDependencies": ["vue"]
}
```

Add only what is specific to your repo. Objects merge key by key, and an array or single value in your file replaces the base's.

Because arrays are replaced, setting your own `ignoreDependencies` drops the base's entries (see below). Repeat them in your list:

```json
{
  "extends": "npm:@neon-pixels/fallow-config",
  "ignoreDependencies": [
    "@neon-pixels/fallow-config",
    "@neon-pixels/prettier-config",
    "@neon-pixels/scripts",
    "@neon-pixels/tsconfig",
    "vue"
  ]
}
```

## Moving from fallow 3 to 4

1. Install fallow 4.
2. In your config, change `extends` to `npm:@neon-pixels/fallow-config/fallow-4.json`. The fallow 3 file makes fallow 4 exit with a config error.
3. Run `npx fallow migrate v4` to preview the changes to your own config and scripts, then `npx fallow migrate v4 --write`. It renames your own `duplicates` key to `duplication` and old rule names (such as `unused-files` to `unused-file`).
4. Read the notes it prints, and check these, which the preset cannot do for you:
   - `fallow dead-code` no longer reports circular dependencies or boundary violations. A job that runs only `dead-code` also needs `fallow architecture`. Bare `fallow` runs both.
   - `fallow fix` without a terminal no longer accepts `--yes` alone. It applies a saved preview: `fallow fix --dry-run --format json > plan.json`, review it, then `fallow fix --plan plan.json`.
   - `fallow dupes` is now `fallow duplication`.
   - The JSON report has a new shape, so update any script that reads it.
   - The fallow GitHub Action no longer fails on every clone group. To keep that gate, set `rules.code-duplication` to `error`.
5. Run your checks again and compare. fallow's [4.0.0 release notes](https://github.com/fallow-rs/fallow/releases/tag/v4.0.0) say complexity values can differ: cyclomatic complexity counts each `?.` (CRAP scores rise with it), and cognitive complexity counts each sequence of `&&`, `||` and `??` on its own. The limits in this preset are the same on both majors.

fallow 4 gives several rules the severity `warn` by default, and a warning does not fail a job. `fallow-4.json` sets them back to `error`, so you do not need `--preserve-v3-defaults` for that.

## What the base sets

| Key                                                      | Value   | Why                                                      |
| -------------------------------------------------------- | ------- | -------------------------------------------------------- |
| `duplicates.minOccurrences` (`duplication.` on fallow 4) | `3`     | Report only clone groups that appear three or more times |
| `health.maxCyclomatic`                                   | `20`    | fallow's default, pinned so an upgrade cannot move it    |
| `health.maxCognitive`                                    | `15`    | fallow's default, pinned so an upgrade cannot move it    |
| `rules` (`fallow-4.json` only)                           | `error` | Keeps the checks that fail on fallow 3 failing on 4      |

Duplication is reported but does not fail a job on either major, because the preset sets no threshold.

### Packages treated as used

`ignoreDependencies` lists the `@neon-pixels` packages that an app references only from non-JavaScript config or from GitHub workflows, so fallow sees no import (and `fallow fix` would otherwise delete them from `package.json`):

| Package                        | Referenced from                        |
| ------------------------------ | -------------------------------------- |
| `@neon-pixels/fallow-config`   | the `npm:` extends in `.fallowrc.json` |
| `@neon-pixels/prettier-config` | the `prettier` key in `package.json`   |
| `@neon-pixels/scripts`         | GitHub workflows only (see below)      |
| `@neon-pixels/tsconfig`        | `extends` in `tsconfig.json`           |

`@neon-pixels/scripts` is run by its bin names from the reusable workflows (through their `scripts-version` input), so no import or `package.json` script mentions it. Without the entry, fallow reports it as an unused devDependency and `fallow fix` removes it.

fallow already follows `extends` in `tsconfig*.json` files it finds (checked with fallow 3.45), so `@neon-pixels/tsconfig` is listed only as a safeguard for setups where the extending file is not scanned. Packages imported from JavaScript or TypeScript (such as `eslint-config` from `eslint.config.js`) are not listed, because fallow sees those imports.

Entry points, ignores, and any other rule severities depend on the app, so each repo sets its own. A `rules` object in your config merges with the one in `fallow-4.json` key by key.

## License

MIT
