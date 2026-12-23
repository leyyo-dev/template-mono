<!-- prettier-ignore-start -->
<!-- banner:start -->
```text
   ░██                                     ░██           ░██
   ░██                                     ░██           ░██
░████████░███████ ░█████████████ ░████████ ░██ ░██████░████████░███████
   ░██  ░██    ░██░██   ░██   ░██░██    ░██░██      ░██  ░██  ░██    ░██
   ░██  ░█████████░██   ░██   ░██░██    ░██░██ ░███████  ░██  ░█████████
   ░██  ░██       ░██   ░██   ░██░███   ░██░██░██   ░██  ░██  ░██
    ░████░███████ ░██   ░██   ░██░██░█████ ░██ ░█████░██  ░████░███████
                                 ░██
                                 ░██

░█████████████  ░███████ ░████████  ░███████
░██   ░██   ░██░██    ░██░██    ░██░██    ░██
░██   ░██   ░██░██    ░██░██    ░██░██    ░██
░██   ░██   ░██░██    ░██░██    ░██░██    ░██
░██   ░██   ░██ ░███████ ░██    ░██ ░███████
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 monorepo

🟦 typescript

🟥 x-monorepo

# @leyyo/template-mono

The template area of Leyyo and its engines as providers: pages, email bodies, messages and generated files from templates

Workspaces (each versions on its own):

- `workspaces/base`: `@leyyo/template`, the base package (`x-be-component`).
- `workspaces/mustache`: `@leyyo/template-mustache`, the Mustache engine.
- `workspaces/handlebars`: `@leyyo/template-handlebars`, the Handlebars engine (`hbs`).
- `workspaces/liquid`: `@leyyo/template-liquid`, the Liquid engine.
- `workspaces/nunjucks`: `@leyyo/template-nunjucks`, the Nunjucks engine (Jinja templates with
  layouts and macros).
- `workspaces/sources`: `@leyyo/template-sources`, custom sources of templates
  (`{{#source}}tenant:name{{/source}}`).

## Commands

- `npm run check`: types, lint, format, unused code (knip) and tests; it must pass before a commit.
- `npm run fix`: formats and fixes what lint can.
- `leyyo commit "<message>"`, `leyyo publish`: the global leyyo CLI (`npm i -g @leyyo/cli-runner`).
- `leyyo generate <kind> <Name>` (`leyyo g`): new files of the leyyo kinds; `leyyo generate help`.
