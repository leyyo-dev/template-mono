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

                              ░██                    ░██
                                                     ░██
░████████ ░██    ░██░████████ ░██░██    ░██ ░███████ ░██    ░██░███████
░██    ░██░██    ░██░██    ░██░██░██    ░██░██    ░██░██   ░██░██
░██    ░██░██    ░██░██    ░██░██░██    ░██░██       ░███████  ░███████
░██    ░██░██   ░███░██    ░██░██░██   ░███░██    ░██░██   ░██       ░██
░██    ░██ ░█████░██░██    ░██░██ ░█████░██ ░███████ ░██    ░██░███████
                              ░██
                            ░███
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 template
🟩 nunjucks
🟩 experimental

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

Stability: experimental, no stability promise yet.

# @leyyo/template-nunjucks

The Nunjucks engine of the Leyyo template area, on `nunjucks`: Jinja templates with inheritance
(`{% extends %}`, `{% block %}`), macros and filters.

**Who writes the templates.** Nunjucks has no sandbox, and its own documentation calls templates
of users unsafe. This engine renders every template with a lookup of its own (below, template-t109)
and refuses the names that would run as code (template-t117), but those are guards around an
engine that was not built for them: Nunjucks compiles a template to JavaScript, so a gap in its
compiler is a way to run code, and a template can still loop without a limit (`range(100000000)`). Use it for
the templates of developers and of people the team trusts; for templates that users or tenants
write, use `@leyyo/template-liquid`.

```sh
npm i @leyyo/template-nunjucks @leyyo/template @leyyo/core
```

```ts
import { TemplateNunjucks } from '@leyyo/template-nunjucks';

const pages = TemplateNunjucks.create().attach();
await pages.render('order-detail', { order }); // src/assets/templates/order-detail.njk
```

- Templates are `src/assets/templates/<name>.njk` (`.template({ extension: '.html' })` for another
  extension), in the layers of `@leyyo/template`. Layouts, includes and imports
  (`{% extends 'layouts/page' %}`, `{% include 'header' %}`, `{% import 'forms' as forms %}`,
  `{% from 'forms' import field %}`) are files of the same folder, read through the area only: the
  engine has no loader of the file system, and no relative names (template-t108). A name is
  kebab-case segments joined with `/`, written without the extension; a computed name
  (`{% extends layout %}`) is checked like a written one. A missing or refused name (`..`, `./`, an
  absolute path) is `TemplateRenderError` with `partial`, also with `ignore missing`: a template
  never renders with a part silently left out (template-t104).
- `{{ value }}` is escaped as HTML with the escaping of the area, the same text as every engine
  writes (`/`, `` ` `` and `=` too, which Nunjucks alone leaves as they are; template-t103);
  `{{ value | safe }}` is written as it is; `.template({ escape: 'none' })` for texts that are not
  HTML. `| escape`, `| e` and `| forceescape` write the same text as `{{ value }}`; what a macro,
  a block or `super()` wrote is not escaped again (template-t112). An object is written as JSON,
  as every engine of the area writes it, not as `[object Object]`.
- The helpers of Leyyo are filters (template-t105, template-t106):

  | Filter                                                                               | Writes                                           |
  | ------------------------------------------------------------------------------------ | ------------------------------------------------ |
  | `{{ 'velo.orders.Order:status' \| t }}`                                              | a text in the caller's language                  |
  | `{{ 'velo.Mail:hello' \| t(name=user.name) }}`                                       | the same, its placeholders filled from the names |
  | `{{ at \| date }}`, `{{ at \| date('long') }}`                                       | a date (`short`, `medium`, `long`, `full`)       |
  | `{{ at \| ago }}`                                                                    | how long ago, from the moment of rendering       |
  | `{{ total \| number }}`                                                              | a number                                         |
  | `{{ total \| money(currency) }}`                                                     | an amount in the currency of the data            |
  | `{{ 'velo.shop.ShopConfig:supportEmail' \| config }}`                                | a config value that is not secret                |
  | `{{ 'correlationId' \| context }}`, `{{ 'version' \| app }}`, `{{ 'name' \| user }}` | the call, the application, the caller's name     |
  | `{{ 'tenant:name' \| source }}`                                                      | a helper added with `templateHelpers.extend`     |

  Their answer is escaped once, like a value. The filters of Nunjucks stay.

- A template reads the own properties of the data only (template-t107, template-t109):
  `order.total`, `lines[0]`, `lines.length`, `title.length`. A name that is `constructor`,
  `prototype` or starts with `__` is empty, and so is every member of a prototype
  (`order.toString`, `title.toUpperCase`, `lines.push`): the filters of Nunjucks do that work
  (`| upper`, `| length`, `| join`). A variable is one of the data, one the template set, or a
  global of Nunjucks (`range`, `cycler`, `joiner`); a filter or a test is found by its own name
  only (`{{ x | constructor }}` is an unknown filter). `join`, `sum`, `selectattr` and
  `rejectattr` read the attribute they are given the same way. A function the data holds can be
  called (`{{ order.total() }}`); give a template no function it should not call. An instance of
  a class shows its own fields, not its getters and methods: give templates plain data.
- A name is an identifier (letters, digits, `_`, `$`): a variable, the target of `set`, `for`,
  `import` and `macro`, an alias, a block, a filter, a test. Nunjucks writes names into the code it
  compiles as they are, so any other one (`{% set 'a.b' = 1 %}`, a quote in a name) is
  `leyyo.template.invalid-template` with its line, before anything is compiled (template-t117,
  template-t118).
- A missing value is empty, as in every engine of the area (`{{ missing.deep }}`, template-t111);
  a call of something that is not a function, an unknown filter or a failing value is
  `TemplateRenderError`.
- Rendering is synchronous (`renderSync` of the area), so the engine takes no asynchronous
  filters or helpers.
- The compiled templates are kept by name, the compiled layouts, includes and imports in a cache
  of their own; each keeps at most `maxCached` entries, the least recently used evicted first.
  `clear()` forgets them all, so the next render reads the files again; with
  `.template({ isCached: false })` every render reads them (template-t110).
- A template Nunjucks refuses (an unclosed or unknown tag) is `leyyo.template.invalid-template`,
  with `template` (the layout or the include when the mistake is there) and, when Nunjucks gives
  them, `line` and `column` (template-t111). A developer error of a helper (a secret config
  field) reaches the caller as it is (template-t112).

`nunjucks` is re-exported, so an application never installs it itself. Render through the engine
(`render`, `renderSync`, `renderText`): its native `Environment` (`engine.native`) renders without
the lookup above, and the filters of Leyyo refuse to run there
(`leyyo.template.nunjucks.outside-render`).
