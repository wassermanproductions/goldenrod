import { useApp } from '../state/store'
import { Icon } from '../icons'
import { Button, IconButton } from './common'

export function Toasts() {
  const toasts = useApp(s => s.toasts)
  const dismiss = useApp(s => s.dismissToast)
  return <div className="g-toasts" role="region" aria-label="Messages" aria-live="polite">
    {toasts.map(t => <div key={t.id} className="g-toast" data-k={t.kind} role={t.kind === 'error' ? 'alert' : 'status'}>
      <Icon name={t.kind === 'error' ? 'warning' : t.kind === 'success' ? 'check' : 'info'} />
      <span className="g-grow">{t.text}</span>
      {t.action && <Button s="sm" onClick={() => { dismiss(t.id); t.action!.run() }}>{t.action.label}</Button>}
      <IconButton s="sm" icon="close" label="Dismiss" onClick={() => dismiss(t.id)} />
    </div>)}
  </div>
}
