import { useState } from 'react'
import { FeedbackForm } from '@/features/components/feedback-panel/feedback-panel'

/* pluto://settings feedback: the report form, drawn as settings rows.
   Closing a finished report starts a fresh one. */
export default function Feedback({ onOpenPrivacy }: { onOpenPrivacy: () => void }) {
  const [round, setRound] = useState(0)

  return (
    <div className="settings-page__grid">
      <div className="settings-page__row settings-page__row--wide settings-page__feedback">
        <FeedbackForm key={round} inline onClose={() => setRound((value) => value + 1)} onOpenPrivacy={onOpenPrivacy} />
      </div>
    </div>
  )
}
