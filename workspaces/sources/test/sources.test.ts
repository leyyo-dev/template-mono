import { afterEach, describe, expect, it } from 'vitest';
import { asl, defineAslRules, provider } from '@leyyo/core';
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

const tenantCtx = defineAslRules('acme.shop.TenantCtx', { tenantId: { type: 'text' } });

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

describe('[1.1] sources', () => {
  it('[1.1.1] an object source renders through Mustache and the memory engine, escaped', async () => {
    templateSources.register('shop', { name: 'A & B', since: 2020 });
    const mustache = TemplateMustache.create().attach();
    const memory = TemplateMemory.create()
      .templates({ head: '{{source shop:name}} {{source shop:since}}' })
      .attach();
    expect(
      await mustache.renderText('{{#source}}shop:name{{/source}} {{#source}}shop:since{{/source}}'),
    ).toBe('A &amp; B 2020');
    expect(await memory.render('head')).toBe('A &amp; B 2020');
    expect(templateSources.keys).toEqual(['shop']);
  });

  it('[1.1.2] a function source reads the call context, so it sees the current tenant', async () => {
    const tenants = new TenantService();
    templateSources.register('tenant', (field) => tenants.field(field));
    const engine = TemplateMustache.create().attach();
    const source = '{{#source}}tenant:name{{/source}}';
    await asl.run('http', async () => {
      tenantCtx.set('tenantId', 't1');
      expect(await engine.renderText(source)).toBe('Acme');
    });
    await asl.run('http', async () => {
      tenantCtx.set('tenantId', 't2');
      expect(await engine.renderText(source)).toBe('Globex');
    });
    expect(await engine.renderText(source)).toBe('');
  });

  it('[1.1.3] a field the source lacks is an empty text; objects and lists are JSON', async () => {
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
    expect(await engine.render('x')).toBe('[][]{"city":"Izmir"}["a","b"]');
  });
});

describe('[1.2] rules', () => {
  it('[1.2.1] a key is registered once, never replaced', () => {
    templateSources.register('tenant', { name: 'Acme' });
    expect(() => {
      templateSources.register('tenant', { name: 'Other' });
    }).toThrow(expect.objectContaining({ code: 'leyyo.template.duplicate-source' }));
    expect(templateSources.read('tenant:name')).toBe('Acme');
  });

  it('[1.2.2] the names of the helpers are reserved', () => {
    for (const key of [...templateHelpers.names, 'source']) {
      expect(() => {
        templateSources.register(key, {});
      }).toThrow(expect.objectContaining({ code: 'leyyo.template.invalid-source' }));
    }
  });

  it('[1.2.3] a key is kebab-case and a source an object or a function', () => {
    for (const key of ['Tenant', 'my_tenant', 'myTenant', 'tenant-', '', 'a:b']) {
      expect(() => {
        templateSources.register(key, {});
      }).toThrow(expect.objectContaining({ code: 'leyyo.template.invalid-source' }));
    }
    expect(() => {
      templateSources.register('tenant', 'Acme' as unknown as object);
    }).toThrow(expect.objectContaining({ code: 'leyyo.template.invalid-source' }));
    templateSources.register('my-tenant', {});
  });

  it('[1.2.4] no source is registered once a template has rendered', () => {
    TemplateMemory.create().templates({ x: 'x' }).attach().renderSync('x');
    expect(() => {
      templateSources.register('tenant', {});
    }).toThrow(expect.objectContaining({ code: 'leyyo.template.late-source' }));
  });

  it('[1.2.5] a reference is key:field of a registered key, answered at once', () => {
    templateSources.register('slow', () => Promise.resolve('x'));
    for (const reference of ['tenant', ':name', 'tenant:']) {
      expect(() => templateSources.read(reference)).toThrow(
        expect.objectContaining({ code: 'leyyo.template.invalid-source' }),
      );
    }
    expect(() => templateSources.read('nothing:name')).toThrow(
      expect.objectContaining({ code: 'leyyo.template.unknown-source' }),
    );
    expect(() => templateSources.read('slow:name')).toThrow(
      expect.objectContaining({ code: 'leyyo.template.invalid-source' }),
    );
  });
});

describe('[1.3] package', () => {
  it('[1.3.1] adds the source helper once, when it loads', () => {
    expect(templateHelpers.extras.has('source')).toBe(true);
    expect(() => {
      templateHelpers.extend('source', (a) => a);
    }).toThrow(expect.objectContaining({ code: 'leyyo.template.duplicate-helper' }));
  });
});
