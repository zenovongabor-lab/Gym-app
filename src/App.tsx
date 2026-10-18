import { useEffect, useState } from 'react'
import { Today } from './screens/Today'
import { PlanScreen } from './screens/PlanScreen'
import { SessionScreen } from './screens/SessionScreen'
import { History } from './screens/History'
import { HistoryDetail } from './screens/HistoryDetail'
import { Progress } from './screens/Progress'
import { RestTimerProvider } from './components/RestTimer'

type Route =
  | { name: 'today' }
  | { name: 'plan' }
  | { name: 'history' }
  | { name: 'progress' }
  | { name: 'session'; id: number }
  | { name: 'history-detail'; id: number }

function parse(hash: string): Route {
  const session = hash.match(/^#\/session\/(\d+)$/)
  if (session) return { name: 'session', id: Number(session[1]) }
  const detail = hash.match(/^#\/history\/(\d+)$/)
  if (detail) return { name: 'history-detail', id: Number(detail[1]) }
  if (hash === '#/plan') return { name: 'plan' }
  if (hash === '#/history') return { name: 'history' }
  if (hash === '#/progress') return { name: 'progress' }
  return { name: 'today' }
}

const TABS: { href: string; label: string; match: Route['name'][] }[] = [
  { href: '#/today', label: 'Today', match: ['today', 'session'] },
  { href: '#/plan', label: 'Plan', match: ['plan'] },
  { href: '#/history', label: 'History', match: ['history', 'history-detail'] },
  { href: '#/progress', label: 'Progress', match: ['progress'] },
]

export function App() {
  const [route, setRoute] = useState(() => parse(location.hash))
  useEffect(() => {
    const onHash = () => {
      setRoute(parse(location.hash))
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  return (
    <RestTimerProvider>
      {route.name === 'today' && <Today />}
      {route.name === 'plan' && <PlanScreen />}
      {route.name === 'session' && <SessionScreen key={route.id} sessionId={route.id} />}
      {route.name === 'history' && <History />}
      {route.name === 'history-detail' && <HistoryDetail key={route.id} sessionId={route.id} />}
      {route.name === 'progress' && <Progress />}
      <nav className="tabbar">
        {TABS.map((t) => (
          <a key={t.href} href={t.href} className={t.match.includes(route.name) ? 'active' : ''}>{t.label}</a>
        ))}
      </nav>
    </RestTimerProvider>
  )
}
