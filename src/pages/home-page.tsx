import { useState } from 'react'
import Icon from '@/ui/icon'
import WidgetBoard from '@/widgets/widget-board'
import { useWidgets } from '@/lib/widgets'

/* The home screen is the bare desktop: wallpaper, frame, sidebar and the
   widgets the user turned on in the widget manager. Widgets only move,
   resize and remove in edit mode. */
export default function HomePage({
  onNavigate,
  onOpenLauncher,
}: {
  onNavigate: (input: string) => void
  onOpenLauncher: () => void
}) {
  const { placements } = useWidgets()
  const [editing, setEditing] = useState(false)

  return (
    <div className={`home home--widgets${editing ? ' is-editing' : ''}`}>
      <WidgetBoard
        placements={placements}
        editable={editing}
        onNavigate={onNavigate}
        onOpenLauncher={onOpenLauncher}
      />
      {placements.length > 0 && (
        <div className="home-edit">
          {editing && <span className="home-edit__hint">Drag a header to move · buttons resize or remove</span>}
          <button
            type="button"
            className={`home-edit__btn${editing ? ' is-done' : ''}`}
            onClick={() => setEditing((value) => !value)}
            aria-pressed={editing}
          >
            <Icon name={editing ? 'check' : 'dashboard_customize'} />
            {editing ? 'Done' : 'Edit widgets'}
          </button>
        </div>
      )}
    </div>
  )
}
