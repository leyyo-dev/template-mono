import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { packageAssets, provider } from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
import { templateCli, type TemplateCliRequest } from '@leyyo/template';
import { TemplateMemory } from '@leyyo/template/testing';
import { folderWith } from './support.ts';

afterEach(() => {
  provider.$testClear('template');
  provider.$testForgetPending();
  packageAssets.$testReset();
});

/** A project folder with a package.json of the dependencies and the files, removed after the test. */
function projectWith(
  dependencies: readonly string[],
  files: Readonly<Record<string, string>>,
): string {
  const deps = Object.fromEntries(dependencies.map((d) => [d, '*']));
  const dir = folderWith('leyyo-template-cli-', {
    'package.json': JSON.stringify({ dependencies: deps }),
    ...files,
  });
  return dir;
}

const request = (
  words: readonly string[],
  options: TemplateCliRequest['options'] = {},
): TemplateCliRequest => ({ command: 'template', words, options });
const memory = (): Promise<Readonly<Record<string, unknown>>> =>
  Promise.resolve({ TemplateMemory });

describe('preview', () => {
  test('[template-t16] renders a template of src/assets with the data file, in the language given', async () => {
    const root = projectWith(['@leyyo/template-mustache'], {
      'src/assets/templates/hello.html': '{{t velo.shop.Mail:hello}} {{user.name}}',
      'src/assets/i18n/en.json': JSON.stringify({ 'velo.shop.Mail': { hello: 'Hello' } }),
      'src/assets/i18n/tr.json': JSON.stringify({ 'velo.shop.Mail': { hello: 'Merhaba' } }),
      'user.json': JSON.stringify({ user: { name: '<Ada>' } }),
    });
    const tr = request(['preview', 'hello'], { data: 'user.json', lang: 'tr', out: 'x.html' });
    const cls = await templateCli.engineOf(tr, root, memory);
    assert.equal(cls, TemplateMemory);
    const engine = cls.create('cli-preview').attach();
    assert.equal(await templateCli.run(tr, root, engine), 'Merhaba &lt;Ada&gt;');
    assert.equal(fs.readFileSync(path.join(root, 'x.html'), 'utf8'), 'Merhaba &lt;Ada&gt;');
    assert.equal(await templateCli.run(request(['preview', 'hello']), root, engine), 'Hello ');
  });

  test('[template-t86] the request is the JSON file named by the first argument, never a variable', () => {
    assert.throws(
      () => templateCli.request([]),
      testMatch.error({ code: 'leyyo.template.cli.no-request' }),
    );
    const dir = folderWith('leyyo-template-request-', {
      'request.json': JSON.stringify(request(['preview', 'hello'])),
    });
    const file = path.join(dir, 'request.json');
    testMatch.same(templateCli.request([file]), request(['preview', 'hello']));
  });

  test('[template-t17] wrong words, no engine or several engines are developer errors', async () => {
    const none = projectWith([], {});
    const two = projectWith(['@leyyo/template-mustache', '@leyyo/template-nunjucks'], {});
    assert.equal(
      await testTool.rejectionCodeOf(templateCli.engineOf(request(['show', 'x']), none, memory)),
      'leyyo.template.cli.invalid-args',
    );
    assert.equal(
      await testTool.rejectionCodeOf(templateCli.engineOf(request(['preview', 'x']), none, memory)),
      'leyyo.template.cli.no-engine',
    );
    assert.equal(
      await testTool.rejectionCodeOf(templateCli.engineOf(request(['preview', 'x']), two, memory)),
      'leyyo.template.cli.which-engine',
    );
    const pug = request(['preview', 'x'], { engine: 'pug' });
    assert.equal(
      await testTool.rejectionCodeOf(templateCli.engineOf(pug, two, memory)),
      'leyyo.template.cli.no-engine',
    );
    assert.throws(
      () => templateCli.request(),
      testMatch.error({ code: 'leyyo.template.cli.no-request' }),
    );
  });
});
