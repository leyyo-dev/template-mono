import './guard.ts';

export { TemplateRenderError } from './errors.ts';
export {
  TemplateProvider,
  TemplateSetup,
  type CompiledTemplate,
  type TemplateData,
  type TemplateDataMap,
  type TemplateEscape,
  type TemplateOptions,
  type TemplateSetupOptions,
} from './provider.ts';
export { templateHelpers, type TemplateHelpers } from './template-helpers.ts';
