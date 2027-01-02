import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/dyslexia.css'
import App from './App'
import { allowBrowserData } from './lib/demo-storage'
import { watchTeamSession } from './lib/team-session'

watchTeamSession()
const available = allowBrowserData(import.meta.env.VITE_WADE_DEMO === '1')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {available ? <App /> : <main className="screen" role="alert">
      <h1>LexiGuide</h1>
      <p lang="en">Use a separate browser profile or a different local port with storage enabled. Your existing work has been left untouched.</p>
      <p lang="zh-Hant">請使用另一個瀏覽器個人檔案或其他本機連接埠，並允許儲存資料。原有作答已保留。</p>
    </main>}
  </StrictMode>
)
