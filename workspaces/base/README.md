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
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 template
🟩 mustache
🟩 html
🟩 email
🟩 stable

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

Stability: stable — follows semantic versioning from 1.0.

# @leyyo/template

The template area of Leyyo and its engines as providers: pages, email bodies, messages and generated files from templates

## Template files

A template is a file of `src/assets/templates/` (copied to `dist/assets/templates/` by the build)
named after the template with the engine's extension: `render('emails/welcome')` of the Mustache
engine reads `templates/emails/welcome.mustache`. The files come in layers: the application's
assets over the packages' (`packageAssets.folders()` of `@leyyo/core`), so an application replaces
a template of a package by writing one of the same name. Partials are read the same way.

The files are read through the asset source of `@leyyo/core` (`packageAssets.source`), never with
`node:fs` (template-t76): the disk on Node.js, the bundled files on an edge runtime. With a `BundledAssetSource`
the keys are `app/templates/<name><extension>` for the application's templates and
`<package>/templates/<name><extension>` for a package's:

```ts
import { BundledAssetSource, packageAssets } from '@leyyo/core';

packageAssets.useSource(
  new BundledAssetSource({
    'app/templates/emails/welcome.mustache': 'Hello {{name}}',
    'app/templates/emails/header.mustache': '<header>{{site}}</header>',
  }),
);
```

A name no layer has fails with the developer error `leyyo.template.not-found`; its `folders`
param lists the templates folders as locations of the source (absolute paths on Node.js, keys
such as `app/templates` on an edge runtime).

## Helpers

A template reads only its data and the helpers of `TemplateHelpers` (`templateHelpers`), which
every engine gives in its own syntax (Mustache: `{{#t}}root:key{{/t}}`): `t`, `date`, `ago`,
`number`, `money`, `config` (never a `@Secret()` or `@Pii()` field; an object as the log copies it, its `@Pii` and `@Secret` values masked; template-t79), `context` (`correlationId`, `language`,
`locale` and the context fields declared with `render: true`), `app` and `user`. `t`, `date`,
`ago`, `number` and `money` follow the call's locale (`callLanguage.locale` of `@leyyo/core`): the
full tag a locale package such as `@leyyo/i18n-locale` set (`pt-BR`; `Intl` ignores a private-use
part such as `-x-legal`), else the language. A worker that renders a mail in a user's stored
language sets it with `callLanguage.prefer(user.language)`, never `set`: a language the service
does not take falls back to the nearest or the default instead of failing the job (i18n-140). Their names are taken
in the view, so the data never names a root key so (template-t80).

- A text of `t` is plain text: its `{{name}}` placeholders are filled once from the data where it
  stands and the whole text is escaped once; it is never rendered as a template (template-t57).
- A text of `t` missing in the call's language shows its key, or the text of another language
  when a fallback chain gives one (`@leyyo/i18n-locale` falls back to English); either way it is
  warned once per key and language (`texts.show` of `@leyyo/common-i18n`: `a text is missing in
the language of the call`, with `root`, `key`, `language` and `shownIn`; template-t84), so a
  mail never goes out untranslated without a trace. Code outside a template, the subject of a mail,
  takes its text with `texts.show` too and is warned the same way.
- The values inside a helper section reach the helper as they are; its answer is escaped once.
- A partial (`{{> header}}`) is a template file like any other: a kebab-case name, never `..` or an
  absolute path (template-t54). A missing or refused one fails the rendering with `TemplateRenderError`
  (`template` and `partial` name them; a refused name is never read), never renders empty (template-t55, template-t56).

- `{{#context}}leyyo.caller.Csrf.token{{/context}}` writes the CSRF token of
  `@leyyo/caller-csrf` into a form (`<input type="hidden" name="_csrf" value="...">`); the
  token is a context field marked `render`, so the two packages do not depend on each other
  (decided 2026-11-13).
- `{{#user}}name{{/user}}` writes the caller's own display name from the claims of the call
  (`AUTH_CLAIMS` of `@leyyo/core`): the first of the claims `name`, `preferred_username` that holds
  a text, other claims with `templateHelpers.setUserNameClaims([...])` at startup; nothing for an
  anonymous call. A name is personal data: only the caller's own page shows it, it is never
  logged and never put into an error (decided 2026-11-13; template-t81).

## Rendering outside a request

A worker, a consumer or a scheduled job renders a mail with no HTTP request around it. Two things
are its own then: the engine is attached at startup, as for a request, and the language comes from
the job's data (the user's stored language), not from an `Accept-Language` header.

```ts
import { callLanguage, Input, Output } from '@leyyo/core';
import { OnJob, Worker } from '@leyyo/queue';
import { TemplateMustache } from '@leyyo/template-mustache';

// Once at startup (in `setup` of the application), never per job.
const mails = TemplateMustache.create().attach();

@Worker()
export class SignupMailWorker {
  @OnJob('emails.send-signup')
  @Input(SendSignupDto) // { name, language }
  @Output('undefined')
  async send(data: SendSignupDto): Promise<void> {
    // The job runs in a context of its own: `prefer` sets its language, the nearest one the
    // service takes, or keeps the default; `set` would fail the job on a language it does not take.
    callLanguage.prefer(data.language);
    const html = await mails.render('emails/signup', { name: data.name });
    // ... send `html` with @leyyo/email
  }
}
```

A handler of a job, a message or a schedule already runs in a context, so `prefer` works there.
Code that runs in none (a script, a `setTimeout` at startup) opens one first, or `prefer` fails
with `leyyo.core.asl.no-context`: `await asl.run('app', async () => { callLanguage.prefer('tr');
... })` (`asl` of `@leyyo/core`). Without a language the helpers use the default
(`callLanguage.setDefault`, `en` unless set).

## Caches

An engine keeps what it read, each cache with a limit, so a long-running process never grows
without end (`.template({ isCached, maxCached })`; template-t38, template-t60):

- `isCached` (`true` by default): the compiled templates and the texts of the partials are kept
  until `clear()`. Without it a template is compiled for every render, and a partial is still read
  only once per render, however often it stands there (`{{#items}}{{> row}}{{/items}}`; template-t61).
- `maxCached` (`TEMPLATE_MAX_CACHED`, 1000 by default): the entries each cache keeps at most, the
  compiled templates, the partials and the texts the engine's library parsed (`renderText`
  included, whose texts may come from a database). Past it the least recently used entry is
  evicted: the first eviction of a cache is a warning, with the engine, the cache and the limit,
  each one a debug line. An engine makes its own caches with `createCache(name)` of
  `TemplateProvider`.

## Added helpers

A package adds a helper of its own with `templateHelpers.extend(name, (argument) => text)`, once
when it loads: every engine gives it like the built-in ones (Mustache
`{{#name}}argument{{/name}}`, the memory engine `{{name argument}}`) and escapes what it answers.
`@leyyo/template-sources` adds `source` this way. The base keeps the rules for every extension:
the name is kebab-case or camelCase (`leyyo.template.invalid-helper`), never a built-in name
(`templateHelpers.names`) nor one already added (`leyyo.template.duplicate-helper`), and no helper
comes after a template has rendered (`leyyo.template.late-helper`, `templateHelpers.hasRendered`; template-t34, template-t35).
An engine reads the added helpers from `helpers.extras` when it renders.
A helper that reads a value writes it with `templateHelpers.write(value)` (strings as they are,
objects as JSON, nothing for `null` and `undefined`), so every helper and engine writes values
alike. Engines escape through `escapeValue(text)` of `TemplateProvider`, the escaping of Mustache
(`&`, `<`, `>`, quotes, `/`, `` ` ``, `=`), so the memory engine of the tests writes the same text.
`TemplateEscapeItems` lists the escapes (`html`, `none`).
