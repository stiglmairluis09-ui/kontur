import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url))
// The native modules only exist on a phone. Tests replace them with fakes.
export default defineConfig({ resolve: { alias: [{ find: '@core', replacement: at('./core/index.ts') }, { find: /^react-native$/, replacement: at('./tests/stubs/rn.ts') }, { find: 'react-native-health-connect', replacement: at('./tests/stubs/hc.ts') }, { find: '@kingstinct/react-native-healthkit', replacement: at('./tests/stubs/hk.ts') }, { find: 'expo/fetch', replacement: at('./tests/stubs/fetch.ts') }, { find: 'expo-file-system', replacement: at('./tests/stubs/filesystem.ts') }, { find: 'expo-sqlite', replacement: at('./tests/stubs/sqlite.ts') }, ...['secure-store', 'crypto', 'web-browser'].map(n => ({ find: `expo-${n}`, replacement: at(`./tests/stubs/${n.replace('-', '')}.ts`) }))] }, test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 } })
