# Todo

- [1][low] Write the other engines of the `template` area as providers (moved from
  leyyo/common-mono's todo [26] on 2026-11-13; `@leyyo/template` and `@leyyo/template-mustache`
  are built), in this order: `@leyyo/template-nunjucks` (layouts, macros, filters),
  `@leyyo/template-handlebars` (the `hbs` templates of NestJS projects move as they are),
  `@leyyo/template-liquid` (templates edited by someone who is not a developer),
  `@leyyo/template-pug`.
  - No EJS and no Eta (decided 2026-11-10): their templates run any JavaScript; a template gets
    only the data it is given.
  - Each one escapes HTML by default and gives the helpers of `TemplateHelpers` (`t`, `date`,
    `number`, `config`, `context`, `app`, `user`) and the added ones (`helpers.extras`, such as
    `source` of `@leyyo/template-sources`) in its own syntax.

## Phase 2: editor support (user, 2026-11-15; moved to phase 2, 2026-11-19)

- [2][low] Bring the editor features of `@leyyo/template` through `"leyyo": { "editor" }` of
  leyyo/cli-mono (its todo [7]): complete template names in `render('…')` from the templates
  folder and go to the `.mustache` file, warn on a missing one; check `{{field}}` of a template
  against its `TemplateDataMap` entry and the helpers against `templateHelpers.names` and the
  added ones; the same check as `leyyo template check` for the terminal and CI. Completion inside
  the `.mustache` file needs a VS Code extension and an IntelliJ plugin; later.

- [4][mid] Complete inside the `.mustache` files (field names of the template's `TemplateDataMap`
  entry, the helpers, the partials) through a VS Code extension and an IntelliJ plugin; the
  TypeScript plugin of [2] does not see these files (the user, 2026-11-19).

## From the notes (user, 2026-11-17)

- [3][low] Read `LEYYO_CLI_REQUEST` through the env of `@leyyo/core`, not `process.env`
  (`template-cli.ts`, y:env.1.2).
