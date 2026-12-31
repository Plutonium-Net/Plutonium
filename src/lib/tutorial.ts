/* Guided tour state: when to start it and who has already seen it. */

const SEEN_KEY = 'plu_tutorial_seen_v1'

export const TUTORIAL_REQUEST_EVENT = 'plu:tutorial-request'
export const TUTORIAL_RESTART_EVENT = 'plu:tutorial-restart'
export const TUTORIAL_SIDEBAR_EVENT = 'plu:tutorial-sidebar'

export type TutorialRequest = 'guest' | 'signup' | 'unseen' | 'restart'
export type TutorialExpand = 'none' | 'more' | 'launcher' | 'dashboard' | 'account' | 'logo'

export function hasSeenTutorial() {
  try {
    return localStorage.getItem(SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function markTutorialSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1')
  } catch {
  }
}

/* Guest entry and first OAuth entry show the tour once. A new account always
   gets it, even if the same browser saw it before as a guest. */
export function requestTutorial(kind: TutorialRequest) {
  if (typeof window === 'undefined') return
  if (kind !== 'signup' && kind !== 'restart' && hasSeenTutorial()) return
  window.dispatchEvent(new CustomEvent<TutorialRequest>(TUTORIAL_REQUEST_EVENT, { detail: kind }))
}

export function restartTutorial() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<TutorialRequest>(TUTORIAL_REQUEST_EVENT, { detail: 'restart' }))
}
