import { useEffect, useState } from 'preact/hooks'
import { REPO_URL, SUPPORT_URL, siteReportUrl } from '../../links'
import { activeTabUrl } from '../tab'

/**
 * A small "About & support" block for the Settings tab: a donation link, a
 * one-click "this site won't fill" report, and a pointer to the source. All
 * three just open a tab when clicked; nothing is sent on its own.
 */
export function About() {
  const [reportUrl, setReportUrl] = useState(siteReportUrl(undefined))
  const version = chrome.runtime.getManifest().version

  useEffect(() => {
    void (async () => setReportUrl(siteReportUrl(await activeTabUrl())))()
  }, [])

  return (
    <div class="stack about">
      <p class="muted small">
        FormVault is free and open source, and stays that way. If it saves you some typing, you can chip
        in to keep it maintained.
      </p>
      <div class="linkrow">
        <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">
          Support FormVault
        </a>
        <a href={reportUrl} target="_blank" rel="noopener noreferrer">
          A site won't fill? Tell us
        </a>
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
          Source code
        </a>
      </div>
      <p class="muted small">Version {version}</p>
    </div>
  )
}
