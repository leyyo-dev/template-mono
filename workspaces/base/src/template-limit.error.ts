import { ErrorDef } from '@leyyo/core';
import { FQN } from './namespace.ts';
import { TemplateRenderError } from './template-render.error.ts';

/**
 * A template took more than its engine allows: `limit` names what ran out (`time`, `memory` or
 * `source`) and `max` how much there was; `engine` and `template` name the template. The template
 * is at fault, not the data: whoever wrote it makes it smaller.
 */
@ErrorDef({
  message: 'Template {{template}} of {{engine}} is over its {{limit}} limit ({{max}})',
  fqn: FQN.of('TemplateLimitError'),
})
export class TemplateLimitError extends TemplateRenderError {}
