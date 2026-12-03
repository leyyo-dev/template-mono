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

                                     ░██                     ░██
                                     ░██                     ░██
░█████████████ ░██    ░██ ░███████░████████░██████  ░███████ ░████████  ░███████
░██   ░██   ░██░██    ░██░██         ░██        ░██░██    ░██░██    ░██░██    ░██
░██   ░██   ░██░██    ░██ ░███████   ░██   ░███████░██       ░██    ░██░█████████
░██   ░██   ░██░██   ░███       ░██  ░██  ░██   ░██░██    ░██░██    ░██░██
░██   ░██   ░██ ░█████░██ ░███████    ░████░█████░██░███████ ░██    ░██ ░███████
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 template
🟩 mustache
🟩 experimental

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

Stability: experimental, no stability promise yet.

# @leyyo/template-mustache

The Mustache engine of the Leyyo template area

The engine parses and renders with a `Mustache.Writer` of its own, never the global one of
`mustache`, whose cache keeps every text it ever parsed (template-t60). Its parsed texts are kept in a cache of at
most `maxCached` entries (1000 by default, `.template({ maxCached })` of `@leyyo/template`), the
least recently used evicted first and logged; `clear()` forgets them with the compiled templates
and the partials.
