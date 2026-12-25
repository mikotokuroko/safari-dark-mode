import {defineConfig} from 'vitest/config';
import {compileConfigText} from './scripts/config-compiler.mjs';

export default defineConfig({
  plugins: [
    {
      name: 'compile-darkreader-configs',
      transform(code, id): string | undefined {
        if (id.endsWith('.config')) {
          return `export default ${JSON.stringify(compileConfigText(code))};`;
        }
        return undefined;
      },
    },
  ],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    restoreMocks: true,
    clearMocks: true,
  },
});
