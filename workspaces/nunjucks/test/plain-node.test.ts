import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';

/**
 * Renders in a Node process of its own. Vitest gives a CommonJS library every name of its default
 * export, Node only those it finds in the text of the file, so only this process sees a missing one.
 */
const PROGRAM = `
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
// Node takes the types off but knows no decorators, so esbuild writes them as plain code; the
// modules and what they import stay as they are.
registerHooks({
  load: (url, context, next) =>
    url.endsWith('.ts') && !url.includes('/node_modules/')
      ? {
          format: 'module',
          shortCircuit: true,
          source: transformSync(readFileSync(fileURLToPath(url), 'utf8'), {
            loader: 'ts',
            target: 'es2025',
            keepNames: true,
            tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } },
          }).code,
        }
      : next(url, context),
});
const { TemplateNunjucks } = await import('@leyyo/template-nunjucks');
const engine = TemplateNunjucks.create().attach();
process.stdout.write('OUT:' + (await engine.renderText(process.argv[1], { name: '<Ada>', items: ['a', 'b'] })));
`;

const render = async (template: string): Promise<string> => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['--conditions=@leyyo/template-mono', '--input-type=module', '-e', PROGRAM, template],
    { cwd: path.resolve(import.meta.dirname, '..') },
  );
  return stdout.slice(stdout.indexOf('OUT:') + 4);
};

describe('in plain Node', () => {
  test('[template-t119] renders texts, variables, blocks and filters without the module handling of Vitest', async () => {
    const cases = [
      ['plain', 'plain'],
      ['Hi {{ name }}', 'Hi &lt;Ada&gt;'],
      ['{% if name %}yes{% endif %}', 'yes'],
      ['{% for i in items %}{{ i | upper }}{% endfor %}', 'AB'],
    ] as const;
    const outs = await Promise.all(cases.map(([template]) => render(template)));
    assert.deepEqual(
      outs,
      cases.map(([, out]) => out),
    );
  });
});
