export interface CompiledConfig {
  readonly exact: Readonly<Record<string, readonly number[]>>;
  readonly wildcards: Readonly<Record<string, readonly number[]>>;
  readonly global: readonly number[];
  readonly blocks: readonly string[];
}

export function compileConfigText(text: string): CompiledConfig;
