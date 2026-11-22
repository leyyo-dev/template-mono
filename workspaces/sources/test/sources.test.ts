import { afterEach, describe, test, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import { testMatch, testTool } from '@leyyo/core/testing';
import { asl, defineAslRules, Logger, provider } from '@leyyo/core';
import { templateHelpers } from '@leyyo/template';
import { TemplateMemory } from '@leyyo/template/testing';
import { TemplateMustache } from '@leyyo/template-mustache';
import { templateSources } from '@leyyo/template-sources';

afterEach(() => {
  provider.$testClear('template');
  provider.$testForgetPending();
  templateSources.$testReset();
  templateHelpers.$testReset();
});

const tenantCtx = defineAslRules('velo.shop.TenantCtx', {
  tenantId: { type: 'leyyo.core.PlainText' },
});

/** The application's own service, reading the current tenant from the call. */
class TenantService {
  private readonly _names: Readonly<Record<string, string>> = { t1: 'Acme', t2: 'Globex' };

  field(field: string): unknown {
    const id = tenantCtx.tenantId;
    if (typeof id !== 'string') {
      return undefined;
    }
    return field === 'name' ? this._names[id] : field === 'id' ? id : undefined;
  }
}

describe('sources', () => {
  test('[template-t65] an object source renders through Mustache and the memory engine, escaped', async () => {
    templateSources.register('shop', { name: 'A & B', since: 2020 });
    const mustache = TemplateMustache.create().attach();
    const memory = TemplateMemory.create()
      .templates({ head: '{{source shop:name}} {{source shop:since}}' })
      .attach();
    assert.equal(
      await mustache.renderText('{{#source}}shop:name{{/source}} {{#source}}shop:since{{/source}}'),
      'A &amp; B 2020',
    );
    assert.equal(await memory.render('head'), 'A &amp; B 2020');
    testMatch.same(templateSources.keys, ['shop']);
  });

  test('[template-t66] a function source reads the call context, so it sees the current tenant', async () => {
    const tenants = new TenantService();
    templateSources.register('tenant', (field) => tenants.field(field));
    const engine = TemplateMustache.create().attach();
    const source = '{{#source}}tenant:name{{/source}}';
    await asl.run('http', async () => {
      tenantCtx.set('tenantId', 't1');
      assert.equal(await engine.renderText(source), 'Acme');
    });
    await asl.run('http', async () => {
      tenantCtx.set('tenantId', 't2');
      assert.equal(await engine.renderText(source), 'Globex');
    });
    assert.equal(await engine.renderText(source), '');
  });

  test('[template-t67] a field the source lacks is an empty text; objects and lists are JSON', async () => {
    templateSources.register('shop', {
      address: { city: 'Izmir' },
      tags: ['a', 'b'],
      none: null,
    });
    const engine = TemplateMemory.create()
      .template({ escape: 'none' })
      .templates({
        x: '[{{source shop:missing}}][{{source shop:none}}]{{source shop:address}}{{source shop:tags}}',
      })
      .attach();
    assert.equal(await engine.render('x'), '[][]{"city":"Izmir"}["a","b"]');
  });

  test('[template-t68] an object source answers its own fields and class getters, never members every object has', async () => {
    class ShopInfo {
      readonly city = 'Izmir';
      private readonly _names = ['Ac', 'me'];
      get name(): string {
        return this._names.join('');
      }
    }
    templateSources.register('shop', new ShopInfo());
    templateSources.register('plain', { name: 'B' });
    for (const field of ['constructor', '__proto__', 'prototype', 'toString', 'hasOwnProperty']) {
      assert.equal(templateSources.read(`shop:${field}`), '', field);
      assert.equal(templateSources.read(`plain:${field}`), '', field);
    }
    assert.equal(templateSources.read('shop:name'), 'Acme');
    assert.equal(templateSources.read('shop:city'), 'Izmir');
    assert.equal(templateSources.read('plain:name'), 'B');
    const engine = TemplateMustache.create().attach();
    assert.equal(
      await engine.renderText(
        '[{{#source}}shop:constructor{{/source}}][{{#source}}shop:name{{/source}}]',
      ),
      '[][Acme]',
    );
  });
});

describe('rules', () => {
  test('[template-t69] a key is registered once, never replaced', () => {
    templateSources.register('tenant', { name: 'Acme' });
    assert.throws(
      () => {
        templateSources.register('tenant', { name: 'Other' });
      },
      testMatch.error({ code: 'leyyo.template.duplicate-source' }),
    );
    assert.equal(templateSources.read('tenant:name'), 'Acme');
  });

  test('[template-t70] the names of the helpers are reserved', () => {
    for (const key of [...templateHelpers.names, 'source']) {
      assert.throws(
        () => {
          templateSources.register(key, {});
        },
        testMatch.error({ code: 'leyyo.template.invalid-source' }),
      );
    }
  });

  test('[template-t71] a key is kebab-case and a source an object or a function', () => {
    for (const key of ['Tenant', 'my_tenant', 'myTenant', 'tenant-', '', 'a:b']) {
      assert.throws(
        () => {
          templateSources.register(key, {});
        },
        testMatch.error({ code: 'leyyo.template.invalid-source' }),
      );
    }
    assert.throws(
      () => {
        templateSources.register('tenant', 'Acme' as unknown as object);
      },
      testMatch.error({ code: 'leyyo.template.invalid-source' }),
    );
    templateSources.register('my-tenant', {});
  });

  test('[template-t72] no source is registered once a template has rendered', () => {
    TemplateMemory.create().templates({ x: 'x' }).attach().renderSync('x');
    assert.throws(
      () => {
        templateSources.register('tenant', {});
      },
      testMatch.error({ code: 'leyyo.template.late-source' }),
    );
  });

  test('[template-t73] a reference is key:field of a registered key, answered at once', () => {
    templateSources.register('slow', () => Promise.resolve('x'));
    for (const reference of ['tenant', ':name', 'tenant:']) {
      assert.throws(
        () => templateSources.read(reference),
        testMatch.error({ code: 'leyyo.template.invalid-source' }),
      );
    }
    assert.throws(
      () => templateSources.read('nothing:name'),
      testMatch.error({ code: 'leyyo.template.unknown-source' }),
    );
    assert.throws(
      () => templateSources.read('slow:name'),
      testMatch.error({ code: 'leyyo.template.invalid-source' }),
    );
  });

  test('[template-t74] a source promise that rejects later is logged, never an unhandled rejection', async () => {
    const warned: unknown[][] = [];
    // `warn` is a getter of every logger; it answers a recorder for the test.
    const loggers = Logger.prototype as unknown as Record<'warn', unknown>;
    const spy = vi.spyOn(loggers, 'warn', 'get').mockReturnValue((...args: unknown[]) => {
      warned.push(args);
    });
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      let rejectLater: (e: unknown) => void = () => undefined;
      templateSources.register(
        'late',
        () =>
          new Promise((_resolve, reject) => {
            rejectLater = reject;
          }),
      );
      assert.throws(
        () => templateSources.read('late:name'),
        testMatch.error({ code: 'leyyo.template.invalid-source' }),
      );
      const failure = new Error('the tenant service is down');
      rejectLater(failure);
      await testTool.settle(10);
      assert.deepEqual(unhandled, []);
      assert.deepEqual(warned, [
        [
          'a template source answered with a promise that rejected',
          failure,
          { key: 'late', field: 'name' },
        ],
      ]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
      spy.mockRestore();
    }
  });
});

describe('package', () => {
  test('[template-t75] adds the source helper once, when it loads', () => {
    assert.equal(templateHelpers.extras.has('source'), true);
    assert.throws(
      () => {
        templateHelpers.extend('source', (a) => a);
      },
      testMatch.error({ code: 'leyyo.template.duplicate-helper' }),
    );
  });
});
