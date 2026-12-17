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

░██                                  ░██░██          ░██
░██                                  ░██░██          ░██
░████████  ░██████  ░████████  ░████████░██ ░███████ ░████████  ░██████  ░██░████░███████
░██    ░██      ░██ ░██    ░██░██    ░██░██░██    ░██░██    ░██      ░██ ░███   ░██
░██    ░██ ░███████ ░██    ░██░██    ░██░██░█████████░██    ░██ ░███████ ░██     ░███████
░██    ░██░██   ░██ ░██    ░██░██   ░███░██░██       ░███   ░██░██   ░██ ░██           ░██
░██    ░██ ░█████░██░██    ░██ ░█████░██░██ ░███████ ░██░█████  ░█████░██░██     ░███████
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 template
🟩 handlebars
🟩 hbs
🟩 experimental

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

Stability: experimental, no stability promise yet.

# @leyyo/template-handlebars

The Handlebars engine of the Leyyo template area: the `hbs` templates of a NestJS project move as
they are.

```sh
npm i @leyyo/template-handlebars @leyyo/template @leyyo/core
```

```ts
import { TemplateHandlebars } from '@leyyo/template-handlebars';

const pages = TemplateHandlebars.create().attach();
await pages.render('order-detail', { order }); // src/assets/templates/order-detail.hbs
```

- Templates are `src/assets/templates/<name>.hbs` (`.template({ extension: '.handlebars' })` for
  another extension), in the layers of `@leyyo/template`. Partials (`{{> header}}`,
  `{{> emails/footer}}`) are files of the same folder, read through the area before the render, so
  a missing or refused name (`..`, an absolute path) is `TemplateRenderError` with `partial`
  (template-t90). A partial whose name is computed (`{{> (whichPartial)}}`) is refused as
  `leyyo.template.invalid-template`; choose between named partials with `{{#if}}`.
- `{{value}}` is escaped as HTML with the escaping of the area, so Handlebars writes the same text
  as Mustache (`/` too, which Handlebars alone leaves as it is; template-t89);
  `{{{value}}}` is written as it is; `.template({ escape: 'none' })` for texts that are not HTML.
- The helpers of Leyyo are helpers of Handlebars (template-t91, template-t92):

  | Helper                                                                | Writes                                          |
  | --------------------------------------------------------------------- | ----------------------------------------------- |
  | `{{t "velo.orders.Order:status"}}`                                    | a text in the caller's language                 |
  | `{{t "velo.Mail:hello" name=user.name}}`                              | the same, its placeholders filled from the hash |
  | `{{date at}}`, `{{date at "long"}}`                                   | a date (`short`, `medium`, `long`, `full`)      |
  | `{{ago at}}`                                                          | how long ago, from the moment of rendering      |
  | `{{number total}}`                                                    | a number                                        |
  | `{{money total currency}}`                                            | an amount in the currency of the data           |
  | `{{config "velo.shop.ShopConfig:supportEmail"}}`                      | a config value that is not secret               |
  | `{{context "correlationId"}}`, `{{app "version"}}`, `{{user "name"}}` | the call, the application, the caller's name    |
  | `{{source "tenant:name"}}`                                            | a helper added with `templateHelpers.extend`    |

  Their answer is escaped once, like a value.

- A template reads the data only: the prototype access rules of Handlebars stay on
  (`{{constructor}}` is empty, template-t93), and `{{log}}` is removed. Every engine has an
  environment of its own (`Handlebars.create()`); the global `Handlebars` keeps no helper or
  partial of Leyyo.
- A template Handlebars refuses (an unclosed block) is `leyyo.template.invalid-template`; a value
  that fails while it renders is `TemplateRenderError`.

`Handlebars` is re-exported, so an application never installs `handlebars` itself.
