# Use cases

The reasons behind features, written down when they were decided, so the examples, the tutorials
and the getting-started guide (Phase 6 of leyyo/common-mono's `docs/todo.md`) can tell the story
behind each API. One section per feature: the situation, what NestJS does, what Leyyo offers and
what it brings.

## Templates that speak the caller's language

**Situation.** An order confirmation goes out as a page and as an email, in the customer's
language: its labels from the translations, its date and amount in the customer's locale, the
support address from config, the customer's own name at the top.

**In NestJS.** MVC renders through any Express view engine (`hbs`, `ejs`, `pug`), and works well.
Translations, locale-aware dates and money, config values and the caller's identity are helpers
each team registers per engine, and the language of the call comes from nestjs-i18n if at all.

**What Leyyo offers.** The template area of `@leyyo/template` gives every engine the same helpers
in its own syntax: `t` (a text of the language files), `date`, `ago`, `number`, `money`, `config`
(never a `@Secret()` field), `context`, `app` and `user`. They follow the call's locale
(`callLanguage.locale` of `@leyyo/core`).

```mustache
<h1>{{#t}}velo.orders.Order:title{{/t}}</h1>
<p>{{#date}}{{order.createdAt}}{{/date}}</p>
<p>{{#money}}{{order.total}} {{order.currency}}{{/money}}</p>
<p>{{#config}}velo.shop.ShopConfig:supportEmail{{/config}}</p>
```

```ts
const engine = TemplateMustache.create().attach();
const html = await engine.render('order-detail', { order });
```

**What it brings.**

- One set of helpers for pages, emails, messages and generated files, the same in every engine.
- Dates, numbers and money in the caller's locale with no code in the template.
- The currency comes with the data, never from the language; a secret config field can never be
  written.

**Why it is shaped this way.** A text of `t` is plain text: its placeholders are filled once from
the data and the whole text is escaped once; it is never rendered as a template. `{{#user}}name`
writes the caller's own name from the claims of the call; a name is personal data, so only the
caller's own page shows it and it is never logged (decided 2026-11-13).

**template-u5**

## Template data checked when the code compiles

**Situation.** Someone renames `order.total` to `order.amount` in the DTO; the email template
renders an empty amount for weeks before anyone notices.

**In NestJS.** `res.render('order', data)` takes any object; the view engine finds a missing field
at runtime, if ever.

**What Leyyo offers.** The application writes the data of each template by its name in
`TemplateDataMap`; `render` and `renderSync` then require that type for that name.

```ts
declare module '@leyyo/template' {
  interface TemplateDataMap {
    'order-detail': OrderDetailData;
  }
}

await engine.render('order-detail', { order }); // a wrong shape does not compile
```

**What it brings.**

- A wrong or missing data field is a compile error, not an empty line in a customer's email.
- A name not written in the map still takes any data, so the map can grow template by template.

**template-u6**

## Templates that cannot run code or grow without end (2026-11-10)

**Situation.** Templates are edited by people who are not developers, and some texts come from a
database. A template must never reach the machinery of objects or run code, and a long-running
process must not keep every text it ever parsed.

**In NestJS.** Any Express view engine can be used, EJS and Eta among them, whose templates run any
JavaScript; the global writer of the `mustache` library caches every text it ever parsed; partial
names and caches are the team's own concern.

**What Leyyo offers.** EJS and Eta are left out on purpose: their templates run any JavaScript. The
Mustache engine reads data only: a name or segment that is `constructor`, `prototype` or starts
with `__` is empty. A partial is a kebab-case name, never `..` or an absolute path; a missing one
fails the rendering with `TemplateRenderError` instead of rendering empty. Every cache of an engine
(compiled templates, partials, parsed texts) has a limit (`TEMPLATE_MAX_CACHED`, 1000), the least
recently used evicted first.

```ts
TemplateMustache.create().template({ maxCached: 500, escape: 'html' }).attach();
```

**What it brings.**

- A template gets only the data it is given.
- `renderText` over texts from a database cannot grow the memory of the process.
- Values are escaped as HTML by default; `escape: 'none'` is a visible decision for plain-text
  bodies.

**template-u7**

## The application's own values in every template

**Situation.** Every page and email of a multi-tenant shop shows the tenant's name and logo,
resolved for the current call.

**In NestJS.** Each controller adds the tenant to its view data, or a global middleware writes it
into `res.locals`.

**What Leyyo offers.** `@leyyo/template-sources` adds a `source` helper to every engine: the
application registers its sources once at startup, by key, as a function or an object, and a
template reads `key:field`. A source runs in the call's context, so it answers for that call.

```ts
templateSources.register('tenant', (field) => tenantService.field(field));
```

```mustache
<h1>{{#source}}tenant:name{{/source}}</h1>
```

**What it brings.**

- No view data repeated in every controller.
- An application without such values never installs the package (thin core, growing edges).
- Keys are checked: never a helper's name, registered once, never after the first render.

**template-u8**

## Previewing a template from the command line

**Situation.** A designer changes an email template and wants to see it in Turkish with sample
data, without starting the service and its databases.

**In NestJS.** The service is started and the email is triggered, or a script renders it by hand.

**What Leyyo offers.** `leyyo template preview <name> [--data <file.json>] [--lang <code>]
[--engine <tech>] [--out <file>]` renders a template of the project from `src/assets` with the
project's engine package and texts, in the language given; nothing of the application starts.

```text
leyyo template preview order-detail --data samples/order.json --lang tr --out order.html
```

**What it brings.**

- A template is checked in seconds, in every language.
- No build is needed: it reads the sources.

**template-u9**

## Templates from a bundle on an edge runtime

**Situation.** A service renders its order e-mails from Mustache templates and partials. Part of it
moves to an edge runtime (Cloudflare Workers, Vercel Edge), where there is no file system: a
template read with `fs.readFileSync` fails there, and copying the templates into code as strings
splits them from the files designers edit.

**In NestJS.** Templates are read from the disk (`fs`, or the view engine of the platform); on an
edge runtime the team inlines them into the bundle and writes its own lookup, layers and partial
resolution for that one runtime.

**What Leyyo offers.** The engines read templates and partials through the asset source of
`@leyyo/core` (`packageAssets.source`). On Node.js it is the disk, as before; on an edge runtime
the entry sets a `BundledAssetSource` whose keys are the same files
(`app/templates/emails/order.mustache`, `<package>/templates/...` for a package's), and the
same `render('emails/order')` works, the application's templates over the packages'.

```ts
packageAssets.useSource(new BundledAssetSource(files)); // files: the bundled src/assets
await provider.get(TemplateProvider).render('emails/order', { site: 'Shop', title: 'A & B' });
```

**What it brings.**

- One set of template files for Node.js and the edge; no inlined copies.
- The layers stay: an application still replaces a package's template by its name.
- A missing template or partial fails the same way on both (`leyyo.template.not-found`,
  `TemplateRenderError` for a partial), naming what was not found.

**Why it is shaped this way.** Every shipped file of Leyyo (texts, settings, type records,
templates) goes through one source, so a runtime without a disk needs one bundle, not a port per
package.

**template-u78** template-t76, template-t77

## More engines: Handlebars and Liquid (2026-12-18)

**Situation.** A team moving from NestJS has `hbs` templates; another has templates edited by
marketing, who must not run code through them.

**In NestJS.** Every Express view engine works, each with its own helpers, its own escaping and
its own way to find partials; a template a user edits runs with whatever the engine allows.

**What Leyyo offers.** `@leyyo/template-handlebars` (`.hbs`, the templates of NestJS as they are)
and `@leyyo/template-liquid` (`.liquid`) are providers of the template area next to Mustache: the
same layers of the assets, the same partial names (never `..`), the same HTML escaping (the same
text on every engine), the same helpers in each one's syntax (`{{date at}}`, `{{ at | date }}`)
and the same errors. Neither reads the machinery of objects; Handlebars loses `{{log}}`, Liquid
reads own properties only. Nunjucks came later, with a lookup of its own (below). No Pug (decided by proposal, 2026-12-23): its templates run any JavaScript, the reason EJS and Eta were refused.

**What it brings.**

- A move from NestJS keeps its `hbs` templates.
- The same helpers, sources and limits whatever the engine.
- A Liquid template a person wrote never holds the pod: a render has a limit of time, memory and
  length (2026-12-26), and one past it fails with `TemplateLimitError`.

**template-u10** template-t89, template-t90, template-t91, template-t92, template-t93, template-t96, template-t97, template-t98, template-t99, template-t100, template-t120, template-t121

## Jinja templates with layouts: Nunjucks (2026-12-23)

**Situation.** A team has Jinja templates from a Python service, or wants what Mustache and
Handlebars lack: a page that extends a layout and fills its blocks, and macros for the repeated
parts of a form. Nunjucks does that, but it has no sandbox: a template reaches the constructor of
any value and, through it, runs code.

**In NestJS.** Nunjucks is set up as an Express view engine with a loader of the file system; a
template reads whatever the engine lets it, relative paths included, and the team registers its
own filters for texts, dates and money.

**What Leyyo offers.** `@leyyo/template-nunjucks` (`.njk`) is a provider of the template area like
the others: the same layers, names, escaping, helpers (as filters) and errors. Layouts, includes
and imports are read through the area only, a computed name checked like a written one. Every
template, a layout or an include too, renders with a lookup of the engine: own properties of the
data only, never `constructor`, `prototype` or a name that starts with `__`, and a filter or a test
by its own name only.

```jinja
{% extends 'layouts/page' %}
{% block body %}<p>{{ order.total | money(order.currency) }}</p>{% endblock %}
```

**What it brings.**

- Layouts, blocks and macros, with the helpers and the limits of every engine of the area.
- `{{ order.constructor.constructor('return process')() }}` fails the render instead of running.
- A syntax error names the template, the included one when the mistake is there, and its line.

**Why it is shaped this way.** The lookup is a guard around an engine that was not built for it,
and a template can still loop without a limit, so the package says who it is for: the templates of
developers and of people the team trusts. Templates of users and tenants stay with Liquid. A
missing include fails the render also with `ignore missing`: a page with a part silently left out
is worse than an error.

**template-u115** template-t103, template-t104, template-t105, template-t106, template-t107, template-t108, template-t109, template-t110, template-t111, template-t112

## Editor support for templates (planned, template [2])

**Situation.** A developer types `render('order-detial')` or `{{order.amout}}` and finds out at
runtime.

**In NestJS.** Editors know nothing of the link between a `render` call, its view file and its
data.

**What Leyyo plans.** Through the editor settings of leyyo/cli-mono: template names completed in
`render('…')` from the templates folder, a jump to the `.mustache` file, a warning for a missing
one; `{{field}}` checked against the template's `TemplateDataMap` entry and the helpers against
`templateHelpers.names`; the same check as `leyyo template check` for the terminal and CI. Not
available yet.

**What it will bring.**

- Template mistakes found in the editor and in CI, not by a customer.

**template-u11**
