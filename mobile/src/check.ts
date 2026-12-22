/** Type check only, never loaded: both platforms must offer the same functions. */
import type { Backend } from './backend'
import type * as Android from './health.android'
import type * as Ios from './health.ios'
type Fits<T extends Backend> = T
export type Checked = [Fits<typeof Android>, Fits<typeof Ios>]
