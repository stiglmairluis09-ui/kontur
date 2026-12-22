import { registerRootComponent } from 'expo'
// Defines the background task before anything renders, so Android can start it headless
import './src/background'
import App from './src/App'

registerRootComponent(App)
