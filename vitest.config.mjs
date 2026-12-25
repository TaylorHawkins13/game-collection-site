import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const dirname = path.dirname(fileURLToPath(import.meta.url));

// Started deliberately narrow (pure-logic modules only, no React
// components, no Supabase/API calls — see ROADMAP.md item 15's history
// in CHANGELOG.md) since that needed no environment setup at all and was
// the highest-value, lowest-effort place to start. Now extended to cover
// real component rendering too (ROADMAP.md item 15's second half): a
// *.test.jsx file opts into a real DOM via the
// `// @vitest-environment jsdom` directive comment at its own top, while
// every existing *.test.js file keeps running under the fast, default
// 'node' environment with no jsdom overhead — same two-speed split
// Vitest's own docs recommend rather than paying jsdom's cost for every
// pure-logic test too. `npm test` (added in package.json) runs this
// once; `npm run test:watch` re-runs on save.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Matches jsconfig.json's "@/*" -> "./*" so components/lib files
      // importing via the @/ alias (e.g. '@/lib/supabaseClient') resolve
      // the same way here as they do for Next.js itself.
      '@': dirname,
    },
  },
  test: {
    environment: 'node',
    include: ['**/*.test.js', '**/*.test.jsx'],
    exclude: ['node_modules/**', '.next/**'],
  },
});
