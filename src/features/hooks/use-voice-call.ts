import { useSyncExternalStore } from 'react'
import { getVoiceCall, subscribeVoiceCall } from '@/features/lib/vc/call-manager'

export function useVoiceCall() {
  return useSyncExternalStore(subscribeVoiceCall, getVoiceCall, getVoiceCall)
}
