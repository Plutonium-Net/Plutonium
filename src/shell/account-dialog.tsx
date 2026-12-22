import Icon from '@/ui/icon'
import Modal from '@/ui/modal'
import AuthPanel from '@/ui/auth-panel'

export default function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Account">
      <div className="modal__head">
        <h2>Account</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
      </div>
      <AuthPanel onDone={onClose} />
    </Modal>
  )
}
