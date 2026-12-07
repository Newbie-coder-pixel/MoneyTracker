import { useNavigation } from 'react-router'
import { useDelayed } from './useDelayed'

/** True while the router is still loading the screen at `to`, once that takes a noticeable while. */
export function usePendingPath(to: string): boolean {
  const navigation = useNavigation()
  return useDelayed(navigation.state === 'loading' && navigation.location?.pathname === to)
}
