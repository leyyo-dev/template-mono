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

░██░██                    ░██       ░██
░██                                 ░██
░██░██ ░████████░██    ░██░██ ░████████
░██░██░██    ░██░██    ░██░██░██    ░██
░██░██░██    ░██░██    ░██░██░██    ░██
░██░██░██   ░███░██   ░███░██░██   ░███
░██░██ ░█████░██ ░█████░██░██ ░█████░██
             ░██
             ░██
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 template
🟩 liquid
🟩 liquidjs
🟩 experimental

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

Stability: experimental, no stability promise yet.

# @leyyo/template-liquid

The Liquid engine of the Leyyo template area, on `liquidjs`: templates that people who are not
developers edit (marketing, support), with no code in them.

```sh
npm i @leyyo/template-liquid @leyyo/template @leyyo/core
```

```ts
import { TemplateLiquid } from '@leyyo/template-liquid';

const mails = TemplateLiquid.create().attach();
await mails.render('emails/welcome', { user }); // src/assets/templates/emails/welcome.liquid
```

- Templates are `src/assets/templates/<name>.liquid`, in the layers of `@leyyo/template`. Partials
  (`{% render 'header' %}`, `{% include 'emails/footer' %}`) are read through the area, never the
  disk directly: a missing or refused name (`..`, an absolute path) is `TemplateRenderError` with
  `partial` (template-t97).
- `{{ value }}` is escaped as HTML with the escaping of the area, the same text as every engine
  writes (template-t96); `{{ value | raw }}` is written as it is; `.template({ escape: 'none' })`
  for texts that are not HTML.
- The helpers of Leyyo are filters (template-t98, template-t99):

  | Filter                                                                               | Writes                                       |
  | ------------------------------------------------------------------------------------ | -------------------------------------------- |
  | `{{ 'velo.orders.Order:status' \| t }}`                                              | a text in the caller's language              |
  | `{{ 'velo.Mail:hello' \| t: name: user.name }}`                                      | the same, its placeholders filled            |
  | `{{ at \| date }}`, `{{ at \| date: 'long' }}`                                       | a date (`short`, `medium`, `long`, `full`)   |
  | `{{ at \| ago }}`                                                                    | how long ago, from the moment of rendering   |
  | `{{ total \| number }}`                                                              | a number                                     |
  | `{{ total \| money: currency }}`                                                     | an amount in the currency of the data        |
  | `{{ 'velo.shop.ShopConfig:supportEmail' \| config }}`                                | a config value that is not secret            |
  | `{{ 'correlationId' \| context }}`, `{{ 'version' \| app }}`, `{{ 'name' \| user }}` | the call, the application, the caller's name |
  | `{{ 'tenant:name' \| source }}`                                                      | a helper added with `templateHelpers.extend` |

  `date` replaces the `strftime` filter of Liquid: dates are written in the caller's language (template-t98), never
  in a format fixed in the template. The other filters of Liquid stay.

- A template reads the own properties of the data only (`ownPropertyOnly`): `{{ order.constructor }}`
  is empty (template-t100).
- The parsed templates and partials are kept in a cache of at most `maxCached` entries;
  `clear()` forgets them with the compiled templates and the partials.
- **Limits.** Rendering is synchronous, so a template that loops too long would hold every other
  request of the process. Each render has limits, set for the engine; one past them fails with
  `TemplateLimitError` (a `TemplateRenderError`; `limit` says `time`, `memory` or `source`, `max`
  how much there was; template-t120, template-t121):

  | `.limits({ ... })` | Default      | Limits                                                                                               |
  | ------------------ | ------------ | ---------------------------------------------------------------------------------------------------- |
  | `renderMs`         | `1000`       | the time of a render, its partials included                                                          |
  | `memorySize`       | `10_000_000` | the characters and list items a render writes and makes (text, `capture`, ranges, filters), together |
  | `sourceLength`     | `1_000_000`  | the characters of one template or partial                                                            |

  A limit can be raised, never turned off. The time is checked between the parts of a template,
  so one filter on a long text may end a little after it. A render through `native` has none.

- A template Liquid refuses (an unclosed tag) is `leyyo.template.invalid-template`; a value that
  fails while it renders is `TemplateRenderError`.

`Liquid` is re-exported, so an application never installs `liquidjs` itself.
