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

 ░███████  ░███████ ░██    ░██░██░████░███████  ░███████  ░███████
░██       ░██    ░██░██    ░██░███   ░██    ░██░██    ░██░██
 ░███████ ░██    ░██░██    ░██░██    ░██       ░█████████ ░███████
       ░██░██    ░██░██   ░███░██    ░██    ░██░██              ░██
 ░███████  ░███████  ░█████░██░██     ░███████  ░███████  ░███████
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 template
🟩 source
🟩 stable

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

Stability: stable — follows semantic versioning from 1.0.

# @leyyo/template-sources

Custom sources of the Leyyo template area: values of the application's own objects in every
template, by `key:field`. An application that has none never installs this package (thin core,
growing edges).

## Use

Import the package with the other packages of the application; it adds the `source` helper to
every engine when it loads (`templateHelpers.extend` of `@leyyo/template`). Register the sources
at startup, before the first render:

```ts
import { templateSources } from '@leyyo/template-sources';

templateSources.register('tenant', (field) => tenantService.field(field)); // a function
templateSources.register('shop', shopInfo); // an object: its properties and getters
```

```mustache
<h1>{{#source}}tenant:name{{/source}}</h1>
```

The memory engine of `@leyyo/template/testing` writes `{{source tenant:name}}`.

- A source runs while the template renders, in the call's context (`asl`), so a service reading
  the current tenant from the call answers for that tenant. It answers at once; a promise is
  refused (`leyyo.template.invalid-source`).
- A field the source lacks is an empty text; objects and lists are written as JSON; the output is
  escaped like any value.
- A key is kebab-case and never the name of a template helper (`t`, `date`, `config`, ...,
  `source`): `leyyo.template.invalid-source` (template-t70). It is registered once and never replaced
  (`leyyo.template.duplicate-source`; template-t69), and only before a template has rendered
  (`leyyo.template.late-source`; template-t72). A key nothing registered is `leyyo.template.unknown-source`.
- `templateSources.$testReset()` forgets the sources in tests; the helper stays.
