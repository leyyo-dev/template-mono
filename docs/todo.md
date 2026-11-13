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
