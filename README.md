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

_Engines that render text and document templates through a common interface._

🟩 leyyo
🟩 monorepo

🟦 typescript

🟥 x-monorepo

# @leyyo/template-mono

The template area of Leyyo and its engines as providers: pages, email bodies, messages and generated files from templates

Workspaces (each versions on its own):

| Workspace                                                                                | Package                                                                                  | What it is                                                         |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [base](https://github.com/leyyo-dev/template-mono/tree/main/workspaces/base)             | [`@leyyo/template`](https://www.npmjs.com/package/@leyyo/template)                       | the base package (`x-be-component`).                               |
| [mustache](https://github.com/leyyo-dev/template-mono/tree/main/workspaces/mustache)     | [`@leyyo/template-mustache`](https://www.npmjs.com/package/@leyyo/template-mustache)     | the Mustache engine.                                               |
| [handlebars](https://github.com/leyyo-dev/template-mono/tree/main/workspaces/handlebars) | [`@leyyo/template-handlebars`](https://www.npmjs.com/package/@leyyo/template-handlebars) | the Handlebars engine (`hbs`).                                     |
| [liquid](https://github.com/leyyo-dev/template-mono/tree/main/workspaces/liquid)         | [`@leyyo/template-liquid`](https://www.npmjs.com/package/@leyyo/template-liquid)         | the Liquid engine.                                                 |
| [nunjucks](https://github.com/leyyo-dev/template-mono/tree/main/workspaces/nunjucks)     | [`@leyyo/template-nunjucks`](https://www.npmjs.com/package/@leyyo/template-nunjucks)     | the Nunjucks engine (Jinja templates with layouts and macros).     |
| [sources](https://github.com/leyyo-dev/template-mono/tree/main/workspaces/sources)       | [`@leyyo/template-sources`](https://www.npmjs.com/package/@leyyo/template-sources)       | custom sources of templates (`{{#source}}tenant:name{{/source}}`). |

## Commands

- `npm run check`: types, lint, format, unused code (knip) and tests; it must pass before a commit.
- `npm run fix`: formats and fixes what lint can.
- `leyyo commit "<message>"`, `leyyo publish`: the global leyyo CLI (`npm i -g @leyyo/cli-runner`).
- `leyyo generate <kind> <Name>` (`leyyo g`): new files of the leyyo kinds; `leyyo generate help`.
