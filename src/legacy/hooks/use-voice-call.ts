import { useSyncExternalStore } from 'react'
import { getVoiceCall, subscribeVoiceCall } from '@/legacy/lib/vc/call-manager'

export function useVoiceCall() {
  return useSyncExternalStore(subscribeVoiceCall, getVoiceCall, getVoiceCall)
}
