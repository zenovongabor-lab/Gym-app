import { useEffect, useState } from 'react'
import { Today } from './screens/Today'
import { PlanScreen } from './screens/PlanScreen'
import { SessionScreen } from './screens/SessionScreen'
import { RestTimerProvider } from './components/RestTimer'

type Route = { name: 'today' } | { name: 'plan' } | { name: 'session'; id: number }

function parse(hash: string): Route {
  const session = hash.match(/^#\/session\/(\d+)$/)
  if (session) return { name: 'session', id: Number(session[1]) }
  if (hash === '#/plan') return { name: 'plan' }
  return { name: 'today' }
}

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
      <nav className="tabbar">
        <a href="#/today" className={route.name !== 'plan' ? 'active' : ''}>Today</a>
        <a href="#/plan" className={route.name === 'plan' ? 'active' : ''}>Plan</a>
      </nav>
    </RestTimerProvider>
  )
}
