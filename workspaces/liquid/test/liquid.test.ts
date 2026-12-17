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
import { TemplateLiquid } from '@leyyo/template-liquid';

afterEach(() => {
  provider.$testClear('template');
  provider.$testForgetPending();
  packageAssets.$testReset();
  templateHelpers.$testReset();
});

/** An application folder with the files under `assets`, removed after the test. */
function appWith(files: Readonly<Record<string, string>>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leyyo-liquid-'));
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

describe('TemplateLiquid', () => {
  test('[template-t96] renders values escaped like every engine, loops and partials of the assets', async () => {
    appWith({
      'templates/order-detail.liquid':
        "{% render 'header', site: site %}<h1>{{ data.title }}</h1><ul>{% for l in data.lines %}<li>{{ l.sku }} x{{ l.qty }}</li>{% endfor %}</ul>{% if data.lines.size == 0 %}empty{% endif %}{{ data.html | raw }}",
      'templates/header.liquid': '<header>{{ site.name }}</header>',
    });
    const engine = TemplateLiquid.create().attach();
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

  test('[template-t97] partials come from a bundle too; a missing, refused or computed one fails the render', async () => {
    packageAssets.useSource(
      new BundledAssetSource({
        'app/templates/emails/order.liquid': "{% include 'emails/header' %}<p>{{ title }}</p>",
        'app/templates/emails/header.liquid': '<header>{{ site }}</header>',
      }),
    );
    const engine = TemplateLiquid.create().attach();
    assert.equal(
      await engine.render('emails/order', { site: 'Shop', title: 'A & B' }),
      '<header>Shop</header><p>A &amp; B</p>',
    );
    await assert.rejects(
      engine.renderText("{% include 'emails/missing' %}"),
      testMatch.error({ params: { partial: 'emails/missing' } }),
    );
    const refused: unknown = await engine
      .renderText("a{% include '../secret' %}b")
      .catch((x: unknown) => x);
    assert.ok(refused instanceof TemplateRenderError);
    testMatch.like(refused.params, { template: '(text)', partial: '../secret' });
  });

  test('[template-t98] the helpers: texts with placeholders, dates, numbers and money in the language of the call', async () => {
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
    const engine = TemplateLiquid.create().attach();
    const data = { at: '2026-11-13T10:00:00Z', total: 1234.5, currency: 'USD' };
    assert.equal(
      await engine.renderText(
        "{{ 'velo.orders.Order:status' | t }}|{{ at | date }}|{{ total | number }}|{{ total | money: currency }}",
        data,
      ),
      'Status &lt;new&gt;|Nov 13, 2026|1,234.5|$1,234.50',
    );
    await asl.run('app', async () => {
      callLanguage.set('tr');
      assert.equal(
        await engine.renderText(
          "{{ 'velo.orders.Order:status' | t }}|{{ at | date }}|{{ total | number }}|{{ total | money: currency }}",
          data,
        ),
        'Durum|13 Kas 2026|1.234,5|$1.234,50',
      );
    });
    assert.equal(
      await engine.renderText(
        "{{ 'velo.orders.Order:greeting' | t: name: customer.name, count: customer.count }}",
        { customer: { name: '<Ada>', count: 3 } },
      ),
      'Hello &lt;Ada&gt;, &lt;b&gt;3&lt;&#x2F;b&gt; orders',
    );
  });

  test('[template-t99] escape none for texts that are not HTML; a helper of templateHelpers.extend escaped once', async () => {
    templateHelpers.extend('shout', (argument) => `${argument.toUpperCase()}<!>`);
    const plain = TemplateLiquid.create('plain').template({ escape: 'none' }).attach();
    assert.equal(await plain.renderText('Hi {{ name }}', { name: '<Ada>' }), 'Hi <Ada>');
    const engine = TemplateLiquid.create().attach();
    assert.equal(
      await engine.renderText('{{ name | shout }}', { name: 'a&b' }),
      'A&amp;B&lt;!&gt;',
    );
  });

  test('[template-t100] a template that is not valid is a developer error; a failing value a render error; no machinery of objects', async () => {
    const engine = TemplateLiquid.create().attach();
    await assert.rejects(
      engine.renderText('{% if open %}never closed'),
      (e: unknown) =>
        e instanceof DeveloperError && e.params['$code'] === 'leyyo.template.invalid-template',
    );
    const data = {
      get value(): string {
        throw new Error('broken getter');
      },
    };
    await assert.rejects(engine.renderText('{{ value }}', data), TemplateRenderError);
    assert.equal(
      await engine.renderText(
        '[{{ constructor }}][{{ order.constructor.constructor }}][{{ __proto__ }}][{{ order.__proto__ }}][{% for i in order.items %}{{ i.constructor.name }}{{ i.name }}{% endfor %}]',
        { order: { items: [{ name: 'x' }] } },
      ),
      '[][][][][x]',
    );
  });
});
