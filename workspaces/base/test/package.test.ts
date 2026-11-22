import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';

describe('package', () => {
  test('[template-t15] loads', async () => {
    assert.notEqual(await import('@leyyo/template'), undefined);
  });
});
