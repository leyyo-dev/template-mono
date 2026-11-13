// The CLI entry of @leyyo/template: `leyyo template preview <name> [--data <file.json>]
// [--lang <code>] [--engine <tech>] [--out <file>]`, run by the leyyo CLI in a process of its own
// in the project's folder (the leyyo rule prd.4.2). It attaches the project's engine, as the
// application would, and writes the rendered text to stdout.
import { templateCli } from './template-cli.ts';

const request = templateCli.request();
const root = process.cwd();
const engine = (await templateCli.engineOf(request, root)).create('cli-preview').attach();
const text = await templateCli.run(request, root, engine);
if (templateCli.flag(request, 'out') === undefined) {
  process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
}
