import { ErrorDef, InternalServerError } from '@leyyo/core';
import { FQN } from './namespace.ts';

/**
 * A template that compiled could not be rendered with the data it was given (a helper failed, a
 * value the engine cannot write, a partial it names is refused or missing); `engine` and
 * `template` name it, `partial` the partial when one failed.
 */
@ErrorDef({
  message: 'Template {{template}} of {{engine}} could not be rendered',
  fqn: FQN.of('TemplateRenderError'),
})
export class TemplateRenderError extends InternalServerError {}
