import { describe, test } from 'vitest';
import { testMatch } from '@leyyo/core/testing';
import { TemplateEscapeItems, TemplateRenderError } from '@leyyo/template';
import en from '../src/assets/i18n/en.json' with { type: 'json' };

// Every exported literal value and error class has an en text (the leyyo `txt` rule).
const texts = en as Record<string, Record<string, string> | undefined>;

describe('[5.1] en texts', () => {
  test('[5.1.1] every escape has a text', () => {
    testMatch.same(
      Object.keys(texts['leyyo.template.TemplateEscape'] ?? {}).sort(),
      [...TemplateEscapeItems].sort(),
    );
  });

  test('[5.1.2] every error class has a text, and the file holds nothing else', () => {
    testMatch.same(Object.keys(texts['leyyo.template.error'] ?? {}), [TemplateRenderError.name]);
    testMatch.same(Object.keys(texts).sort(), [
      'leyyo.template.TemplateEscape',
      'leyyo.template.error',
    ]);
  });
});
