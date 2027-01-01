import { useSyncExternalStore } from 'react'
import { getAdsDisabled, isAdsReady, subscribeAds } from '@/features/lib/ads'

export function useAds() {
  const disabled = useSyncExternalStore(subscribeAds, getAdsDisabled, getAdsDisabled)
  const ready = useSyncExternalStore(subscribeAds, isAdsReady, isAdsReady)

  return { disabled, ready }
}
