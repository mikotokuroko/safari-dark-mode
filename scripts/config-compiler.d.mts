export interface CompiledConfig {
  readonly exact: Readonly<Record<string, readonly number[]>>;
  readonly domains: Readonly<Record<string, readonly number[]>>;
  readonly paths: Readonly<Record<string, readonly (readonly [string, number])[]>>;
  readonly wildcards: readonly (readonly [string, number])[];
  readonly global: readonly number[];
  readonly blocks: readonly string[];
}

export function compileConfigText(text: string): CompiledConfig;
