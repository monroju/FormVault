import { useEffect, useState } from 'preact/hooks'
import { hostFromPattern, isTrusted, originPatternFromUrl, trustSite, untrustSite } from '../../sites'
import { activeTabUrl } from '../tab'

/**
 * The discovery point for the opt-in badge, shown under the fill list: right
 * where a user realises "I fill this form all the time." Toggling on runs the
 * one-origin permission request (a popup click is the required user gesture);
 * off revokes it. Renders nothing on pages that can't be badged (chrome://,
 * the Web Store, files), so it never offers something that can't work.
 */
export function SiteBadgeToggle() {
  const [origin, setOrigin] = useState<string | null>(null)
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      const pattern = originPatternFromUrl(await activeTabUrl())
      setOrigin(pattern)
      if (pattern) setOn(await isTrusted(pattern))
    })()
  }, [])

  if (!origin) return null

  async function toggle() {
    if (!origin || busy) return
    setBusy(true)
    setNote(null)
    try {
      if (on) {
        await untrustSite(origin)
        setOn(false)
      } else {
        const granted = await trustSite(origin)
        setOn(granted)
        if (!granted) setNote('Permission declined.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div class="pad-x stack" style="gap: 4px;">
      <label class="check">
        <input type="checkbox" checked={on} disabled={busy} onChange={() => void toggle()} />
        <span class="small">
          Always check {hostFromPattern(origin)} and show a badge when it has fillable fields
        </span>
      </label>
      {note && <p class="muted small">{note}</p>}
    </div>
  )
}
