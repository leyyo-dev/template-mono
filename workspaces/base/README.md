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

# @leyyo/template

The template area of Leyyo and its engines as providers: pages, email bodies, messages and generated files from templates

## Helpers

A template reads only its data and the helpers of `TemplateHelpers` (`templateHelpers`), which
every engine gives in its own syntax (Mustache: `{{#t}}root:key{{/t}}`): `t`, `date`, `ago`,
`number`, `money`, `config` (never a `@Secret()` field), `context` (`correlationId`, `language`,
`locale` and the context fields declared with `render: true`), `app` and `user`. `t`, `date`,
`ago`, `number` and `money` follow the call's locale (`callLanguage.locale` of `@leyyo/core`): the
full tag a locale package such as `@leyyo/i18n-locale` set (`pt-BR`; `Intl` ignores a private-use
part such as `-x-legal`), else the language. Their names are taken
in the view, so the data never names a root key so.

- `{{#context}}leyyo.caller.Csrf.token{{/context}}` writes the CSRF token of
  `@leyyo/caller-csrf` into a form (`<input type="hidden" name="_csrf" value="...">`); the
  token is a context field marked `render`, so the two packages do not depend on each other
  (decided 2026-11-13).
- `{{#user}}name{{/user}}` writes the caller's own display name from the claims of the call
  (`AUTH_CLAIMS` of `@leyyo/core`): the first of the claims `name`, `preferred_username` that holds
  a text, other claims with `templateHelpers.setUserNameClaims([...])` at startup; nothing for an
  anonymous call. A name is personal data: only the caller's own page shows it, it is never
  logged and never put into an error (decided 2026-11-13).

## Added helpers

A package adds a helper of its own with `templateHelpers.extend(name, (argument) => text)`, once
when it loads: every engine gives it like the built-in ones (Mustache
`{{#name}}argument{{/name}}`, the memory engine `{{name argument}}`) and escapes what it answers.
`@leyyo/template-sources` adds `source` this way. The base keeps the rules for every extension:
the name is kebab-case or camelCase (`leyyo.template.invalid-helper`), never a built-in name
(`templateHelpers.names`) nor one already added (`leyyo.template.duplicate-helper`), and no helper
comes after a template has rendered (`leyyo.template.late-helper`, `templateHelpers.hasRendered`).
An engine reads the added helpers from `helpers.extras` when it renders.
