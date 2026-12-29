import * as path from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The real module only exists inside VS Code.
  resolve: { alias: { vscode: path.join(__dirname, 'src/test/vscodeStub.ts') } },
  test: {
    environment: 'node',
    globals: true,
    include: ['src/test/**/*.test.ts'],
    exclude: ['node_modules', 'out'],
    // Creating processes, and thus every git call, is slow on Windows.
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});
