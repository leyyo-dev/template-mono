import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, onTestFinished, test } from 'vitest';
import { strict as assert } from 'node:assert';
import {
  asl,
  BundledAssetSource,
  callLanguage,
  DeveloperError,
  packageAssets,
  provider,
} from '@leyyo/core';
import { testMatch } from '@leyyo/core/testing';
import { texts } from '@leyyo/common-i18n';
import { templateHelpers, TemplateRenderError } from '@leyyo/template';
import { TemplateHandlebars } from '@leyyo/template-handlebars';

afterEach(() => {
  provider.$testClear('template');
  provider.$testForgetPending();
  packageAssets.$testReset();
  templateHelpers.$testReset();
});

/** An application folder with the files under `assets`, removed after the test. */
function appWith(files: Readonly<Record<string, string>>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leyyo-handlebars-'));
  onTestFinished(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  packageAssets.useAppDir(dir);
  return dir;
}

describe('TemplateHandlebars', () => {
  test('[template-t89] renders values escaped like every engine, loops and partials of the assets', async () => {
    appWith({
      'templates/order-detail.hbs':
        '{{> header}}<h1>{{data.title}}</h1><ul>{{#each data.lines}}<li>{{sku}} x{{qty}}</li>{{/each}}</ul>{{#unless data.lines}}empty{{/unless}}{{{data.html}}}',
      'templates/header.hbs': '<header>{{site.name}}</header>',
    });
    const engine = TemplateHandlebars.create().attach();
    const text = await engine.render('order-detail', {
      site: { name: 'Shop' },
      data: { title: 'A & <B>/=', lines: [{ sku: 'a', qty: 2 }], html: '<b>x</b>' },
    });
    assert.equal(
      text,
      '<header>Shop</header><h1>A &amp; &lt;B&gt;&#x2F;&#x3D;</h1><ul><li>a x2</li></ul><b>x</b>',
    );
    assert.equal(engine.renderSync('header', { site: { name: 'S' } }), '<header>S</header>');
  });

  test('[template-t90] partials come from a bundle too; a missing, refused or computed one fails the render', async () => {
    packageAssets.useSource(
      new BundledAssetSource({
        'app/templates/emails/order.hbs': '{{> emails/header}}<p>{{title}}</p>',
        'app/templates/emails/header.hbs': '<header>{{ site }}</header>',
      }),
    );
    const engine = TemplateHandlebars.create().attach();
    assert.equal(
      await engine.render('emails/order', { site: 'Shop', title: 'A & B' }),
      '<header>Shop</header><p>A &amp; B</p>',
    );
    await assert.rejects(
      engine.renderText('{{> emails/missing}}'),
      testMatch.error({ params: { partial: 'emails/missing' } }),
    );
    const refused: unknown = await engine.renderText('a{{> ../secret}}b').catch((x: unknown) => x);
    assert.ok(refused instanceof TemplateRenderError);
    testMatch.like(refused.params, { template: '(text)', partial: '../secret' });
  });

  test('[template-t91] the helpers: texts with placeholders, dates, numbers and money in the language of the call', async () => {
    appWith({
      'i18n/en.json': JSON.stringify({
        'velo.orders.Order': {
          status: 'Status <new>',
          greeting: 'Hello {{name}}, <b>{{count}}</b> orders',
        },
      }),
      'i18n/tr.json': JSON.stringify({ 'velo.orders.Order': { status: 'Durum' } }),
    });
    texts.load();
    const engine = TemplateHandlebars.create().attach();
    const data = { at: '2026-11-13T10:00:00Z', total: 1234.5, currency: 'USD' };
    assert.equal(
      await engine.renderText(
        '{{t "velo.orders.Order:status"}}|{{date at}}|{{number total}}|{{money total currency}}',
        data,
      ),
      'Status &lt;new&gt;|Nov 13, 2026|1,234.5|$1,234.50',
    );
    await asl.run('app', async () => {
      callLanguage.set('tr');
      assert.equal(
        await engine.renderText(
          '{{t "velo.orders.Order:status"}}|{{date at}}|{{number total}}|{{money total currency}}',
          data,
        ),
        'Durum|13 Kas 2026|1.234,5|$1.234,50',
      );
    });
    assert.equal(
      await engine.renderText(
        '{{t "velo.orders.Order:greeting" name=customer.name count=customer.count}}',
        { customer: { name: '<Ada>', count: 3 } },
      ),
      'Hello &lt;Ada&gt;, &lt;b&gt;3&lt;&#x2F;b&gt; orders',
    );
  });

  test('[template-t92] escape none for texts that are not HTML; a helper of templateHelpers.extend escaped once', async () => {
    templateHelpers.extend('shout', (argument) => `${argument.toUpperCase()}<!>`);
    const plain = TemplateHandlebars.create('plain').template({ escape: 'none' }).attach();
    assert.equal(await plain.renderText('Hi {{name}}', { name: '<Ada>' }), 'Hi <Ada>');
    const engine = TemplateHandlebars.create().attach();
    assert.equal(await engine.renderText('{{shout name}}', { name: 'a&b' }), 'A&amp;B&lt;!&gt;');
  });

  test('[template-t93] a template that is not valid is a developer error; a failing value a render error; no machinery of objects', async () => {
    const engine = TemplateHandlebars.create().attach();
    await assert.rejects(
      engine.renderText('{{#open}}never closed'),
      (e: unknown) =>
        e instanceof DeveloperError && e.params['$code'] === 'leyyo.template.invalid-template',
    );
    const data = {
      get value(): string {
        throw new Error('broken getter');
      },
    };
    await assert.rejects(engine.renderText('{{value}}', data), TemplateRenderError);
    assert.equal(
      await engine.renderText(
        '[{{constructor}}][{{order.constructor.constructor}}][{{__proto__}}][{{order.__proto__}}][{{#each order.items}}{{constructor.name}}{{name}}{{/each}}]',
        { order: { items: [{ name: 'x' }] } },
      ),
      '[][][][][x]',
    );
  });
});
