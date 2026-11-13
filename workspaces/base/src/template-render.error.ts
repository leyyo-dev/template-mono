import { ErrorDef, InternalServerError } from '@leyyo/core';
import { FQN } from './fqn.ts';

/**
 * A template that compiled could not be rendered with the data it was given (a helper failed, a
 * value the engine cannot write); `engine` and `template` name it.
 */
@ErrorDef({
  message: 'Template {{template}} of {{engine}} could not be rendered',
  fqn: FQN.of('TemplateRenderError'),
})
export class TemplateRenderError extends InternalServerError {}
