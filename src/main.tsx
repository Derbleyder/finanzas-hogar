import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { Background } from './ui/Background'
import { makeRepo } from './lib/repo'
import { registerSW } from 'virtual:pwa-register'

// Buscar versión nueva al abrir y cada 30 min (y al volver a la app); con autoUpdate se aplica sola
registerSW({ immediate: true, onRegisteredSW(_url, r) {
  if (!r) return
  setInterval(() => { void r.update() }, 30 * 60 * 1000)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void r.update() })
} })

// Si la app quedó abierta durante una actualización, una parte nueva puede no existir: recargar una sola vez
window.addEventListener('vite:preloadError', () => {
  if (sessionStorage.getItem('recargado') === '1') return
  sessionStorage.setItem('recargado', '1'); location.reload()
})
window.addEventListener('load', () => setTimeout(() => sessionStorage.removeItem('recargado'), 10000))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Background />
    <App repo={makeRepo()} />
  </StrictMode>,
)
