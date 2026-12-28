/** Catches a broken view without touching the script, which lives in the store. */
import { Component, type ReactNode } from 'react'
import { useApp } from '../state/store'
import { save } from '../files'
import { Button } from './common'
import { Icon } from '../icons'

export class ErrorBoundary extends Component<{ children: ReactNode; name: string; onReset?: () => void; resetKey?: unknown }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error) {
    console.error(error)
    const { doc, path, dirty } = useApp.getState()
    // Keep a copy right away, whatever happens next.
    if (doc && dirty) void window.goldenrod.recoverySave({ id: doc.id, title: doc.title, path, json: JSON.stringify(doc) }).catch(() => undefined)
  }
  componentDidUpdate(prev: { resetKey?: unknown }) { if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null }) }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const doc = useApp.getState().doc
    return <div className="g-empty" role="alert" style={{ height: '100%' }}>
      <Icon name="warning" size={28} strokeWidth={1} />
      <strong>The {this.props.name} stopped working</strong>
      <p>{doc ? 'Your script is safe and still open. Try again, or save it first.' : 'Try again to carry on.'}</p>
      <p className="g-hint" style={{ userSelect: 'text' }}>{error.message}</p>
      <div className="g-row"><Button v="primary" onClick={() => { this.props.onReset?.(); this.setState({ error: null }) }}>Try again</Button>{doc && <Button onClick={() => void save()}>Save script</Button>}</div>
    </div>
  }
}
