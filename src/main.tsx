import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { makeRepo } from './lib/repo'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App repo={makeRepo()} />
  </StrictMode>,
)
