# Todo

- [1][low] Build the `template` area and its engines as providers (moved from leyyo/common-mono's
  todo [26] on 2026-11-13, when this repository was made). The name is `template`, not `view` or
  `render`: the same engines write pages, the bodies of emails (leyyo/email-mono), messages and
  generated files.
  - `@leyyo/template` in `workspaces/base`: the area, its contract (a template by its name and
    the data, the text back) and a memory provider for tests. No workspace is named `template`
    (`ast.2.1`).
  - The engines, in this order: `@leyyo/template-mustache` (the format of the texts of
    leyyo/i18n-mono; the contract settles with it), `@leyyo/template-nunjucks` (layouts, macros,
    filters), `@leyyo/template-handlebars` (the `hbs` templates of NestJS projects move as they
    are), `@leyyo/template-liquid` (templates edited by someone who is not a developer),
    `@leyyo/template-pug`.
  - No EJS and no Eta (decided 2026-11-10): their templates run any JavaScript; a template
    gets only the data it is given. The area is open, an application may write its own provider;
    the README says why.
  - Every provider escapes HTML by default, whatever the engine's own default is.
  - Templates are files of `src/assets/templates/` (`ast.2.1`), read from `dist/assets`; texts
    come from `texts.find` of `@leyyo/common-i18n`, in the caller's language.
