import { useSyncExternalStore } from 'react'
import { getVoiceCall, subscribeVoiceCall } from '@/lib/vc/call-manager'

export function useVoiceCall() {
  return useSyncExternalStore(subscribeVoiceCall, getVoiceCall, getVoiceCall)
}
