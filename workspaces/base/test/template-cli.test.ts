import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { packageAssets, provider } from '@leyyo/core';
import { templateCli, type TemplateCliRequest } from '@leyyo/template';
import { TemplateMemory } from '@leyyo/template/testing';

afterEach(() => {
  provider.$testClear('template');
  provider.$testForgetPending();
  packageAssets.$testReset();
});

/** A project folder with a package.json of the dependencies and the files. */
function projectWith(
  dependencies: readonly string[],
  files: Readonly<Record<string, string>>,
): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leyyo-template-cli-'));
  const deps = Object.fromEntries(dependencies.map((d) => [d, '*']));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: deps }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  return dir;
}

const request = (...args: string[]): TemplateCliRequest => ({ command: 'template', args });
const memory = (): Promise<Readonly<Record<string, unknown>>> =>
  Promise.resolve({ TemplateMemory });
const codeOf = async (work: Promise<unknown>): Promise<string | undefined> =>
  work.then(
    () => undefined,
    (e: unknown) => (e as { code?: string }).code,
  );

describe('[3.1] preview', () => {
  it('[3.1.1] renders a template of src/assets with the data file, in the language given', async () => {
    const root = projectWith(['@leyyo/template-mustache'], {
      'src/assets/templates/hello.html': '{{t acme.shop.Mail:hello}} {{user.name}}',
      'src/assets/i18n/en.json': JSON.stringify({ 'acme.shop.Mail': { hello: 'Hello' } }),
      'src/assets/i18n/tr.json': JSON.stringify({ 'acme.shop.Mail': { hello: 'Merhaba' } }),
      'user.json': JSON.stringify({ user: { name: '<Ada>' } }),
    });
    const tr = request('preview', 'hello', '--data', 'user.json', '--lang=tr', '--out', 'x.html');
    const cls = await templateCli.engineOf(tr, root, memory);
    expect(cls).toBe(TemplateMemory);
    const engine = cls.create('cli-preview').attach();
    expect(await templateCli.run(tr, root, engine)).toBe('Merhaba &lt;Ada&gt;');
    expect(fs.readFileSync(path.join(root, 'x.html'), 'utf8')).toBe('Merhaba &lt;Ada&gt;');
    expect(await templateCli.run(request('preview', 'hello'), root, engine)).toBe('Hello ');
  });

  it('[3.1.2] wrong words, no engine or several engines are developer errors', async () => {
    const none = projectWith([], {});
    const two = projectWith(['@leyyo/template-mustache', '@leyyo/template-nunjucks'], {});
    expect(await codeOf(templateCli.engineOf(request('show', 'x'), none, memory))).toBe(
      'leyyo.template.cli.invalid-args',
    );
    expect(await codeOf(templateCli.engineOf(request('preview', 'x'), none, memory))).toBe(
      'leyyo.template.cli.no-engine',
    );
    expect(await codeOf(templateCli.engineOf(request('preview', 'x'), two, memory))).toBe(
      'leyyo.template.cli.which-engine',
    );
    const pug = request('preview', 'x', '--engine', 'pug');
    expect(await codeOf(templateCli.engineOf(pug, two, memory))).toBe(
      'leyyo.template.cli.no-engine',
    );
    expect(() => templateCli.request()).toThrow(
      expect.objectContaining({ code: 'leyyo.template.cli.no-request' }),
    );
  });
});
