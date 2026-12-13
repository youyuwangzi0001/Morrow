import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope/wght.css'
import '@fontsource-variable/newsreader/wght.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import '@fontsource-variable/noto-serif-sc'
import './styles.css'
import App from './App'
import { IslandApp } from './features/island'
import { useAppStore } from './store'
import { applyThemePreferences } from './store'
const container = document.getElementById('root')
if (!container) throw new Error('root container missing')
const rootElement = container
const isIsland = window.location.hash === '#island'
if (isIsland) {
  document.documentElement.classList.add('island-root')
  document.body.classList.add('island-root')
}
if (window.morrow.isTest && !isIsland) {
  ;(window as unknown as { __morrowStore: typeof useAppStore }).__morrowStore = useAppStore
}
async function mount(): Promise<void> {
  if (isIsland) {
    try {
      const result = await window.morrow.settings.get()
      if (result.ok) applyThemePreferences(result.data)
    } catch {
    }
  }
  createRoot(rootElement).render(
    <React.StrictMode>{isIsland ? <IslandApp /> : <App />}</React.StrictMode>
  )
}
void mount()
