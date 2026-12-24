import { createRoot } from 'react-dom/client'
import { App } from './App'
import { nativePlatform } from '@core'
import './style.css'

// Inside the phone app the page keeps its size, as an app does. In a browser zooming stays possible.
if (nativePlatform()) document.querySelector('meta[name=viewport]')?.setAttribute('content', 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no')

createRoot(document.getElementById('root')!).render(<App />)
