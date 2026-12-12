import * as Network from 'expo-network'
import { useEffect, useState } from 'react'

function isOnline(state: Network.NetworkState): boolean {
  return state.isConnected === true && state.isInternetReachable !== false
}

/**
 * Starts optimistic (true) so a cold start never flashes "offline" before
 * the first real check resolves.
 */
export function useIsOnline(): boolean {
  const [online, setOnline] = useState(true)

  useEffect(() => {
    Network.getNetworkStateAsync().then((state) => setOnline(isOnline(state)))

    const subscription = Network.addNetworkStateListener((state) => setOnline(isOnline(state)))
    return () => subscription.remove()
  }, [])

  return online
}
