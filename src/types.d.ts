declare module '*.config' {
  // An inline type import keeps this declaration ambient.
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports
  const contents: import('../scripts/config-compiler.mjs').CompiledConfig;
  export default contents;
}

declare module '*.mjs' {
  interface Theme {
    readonly mode?: 0 | 1;
    readonly brightness?: number;
    readonly contrast?: number;
    readonly sepia?: number;
  }

  interface DynamicThemeFix {
    readonly invert: string[];
    readonly css: string;
    readonly ignoreInlineStyle: string[];
    readonly ignoreImageAnalysis: string[];
    readonly disableStyleSheetsProxy: boolean;
    readonly ignoreCSSUrl: string[];
  }

  export function enable(theme?: Theme, fixes?: DynamicThemeFix): void;
  export function disable(): void;
  export function setFetchMethod(method: (url: string) => Promise<Response>): void;
}
