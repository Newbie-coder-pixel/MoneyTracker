import { useEffect, useState } from 'react'
import { useNavigation } from 'react-router'
import { useProgressActive } from './progress'
import { useDelayed } from './useDelayed'

type Phase = 'idle' | 'running' | 'done'

/** Where the bar creeps towards while the work is still going: it never claims to be finished. */
const CEILING = 0.92

/**
 * The thin line along the top edge of the screen while something loads (a screen
 * opening, a save), like a browser's page-load bar. It creeps forward while busy,
 * runs to the end when done, then fades. Work that finishes within LOADING_DELAY_MS
 * never shows it, so quick taps don't flicker.
 */
export function TopProgressBar({ active }: { active: boolean }) {
  const shown = useDelayed(active)
  const [phase, setPhase] = useState<Phase>('idle')
  const [value, setValue] = useState(0)

  useEffect(() => {
    if (!shown) return
    const start = requestAnimationFrame(() => {
      setPhase('running')
      setValue(0.12)
    })
    const timer = setInterval(() => setValue((v) => v + (CEILING - v) * 0.08), 200)
    return () => {
      cancelAnimationFrame(start)
      clearInterval(timer)
      // Work finished: run to the end, then fade (see below).
      setPhase('done')
      setValue(1)
    }
  }, [shown])

  useEffect(() => {
    if (phase !== 'done') return
    const timer = setTimeout(() => {
      setPhase('idle')
      setValue(0)
    }, 450)
    return () => clearTimeout(timer)
  }, [phase])

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-[70] h-[3px]">
      <div
        className="h-full origin-left rounded-r-full bg-primary"
        style={{
          transform: `scaleX(${value})`,
          opacity: phase === 'running' ? 1 : 0,
          // Back to zero without animating; otherwise grow smoothly and fade once finished.
          transition: phase === 'idle' ? 'none' : 'transform 200ms ease-out, opacity 250ms ease 200ms',
        }}
      />
    </div>
  )
}

/** The top line for the whole app: screen chunks loading, page data and running actions. */
export function RouteProgress({ force = false }: { force?: boolean }) {
  const navigation = useNavigation()
  const busy = useProgressActive()
  return <TopProgressBar active={force || busy || navigation.state !== 'idle'} />
}
