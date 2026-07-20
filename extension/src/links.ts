/**
 * External links surfaced in the UI, kept in one place so the URLs are easy to
 * find and change. Nothing here is fetched — these only ever open a new tab when
 * the user clicks, so the "zero network" story is untouched.
 */

export const REPO_URL = 'https://github.com/monroju/FormVault'

/**
 * Where the "Support FormVault" link goes. GitHub Sponsors keeps it in the same
 * place as the source. Swap for a Ko-fi/LemonSqueezy URL if you prefer; see
 * MONETIZATION.md. Requires enabling Sponsors on the account first (.github/FUNDING.yml).
 */
export const SUPPORT_URL = 'https://github.com/sponsors/monroju'

/** Base issue URL for the source repo. */
const ISSUES_NEW_URL = `${REPO_URL}/issues/new`

/**
 * Build a "filling doesn't work here" report link, pre-filled with the current
 * site's host and a short template. Only the hostname is included, never the
 * full URL or any page contents, so no personal data leaks into the link.
 */
export function siteReportUrl(activeUrl: string | undefined): string {
  let host = ''
  try {
    if (activeUrl) host = new URL(activeUrl).hostname
  } catch {
    host = ''
  }
  const title = host ? `Filling doesn't work on ${host}` : `Filling doesn't work on a site`
  const body = [
    `Site: ${host || '(please add the site)'}`,
    '',
    'What I expected: ',
    'What happened instead: ',
    '',
    '(FormVault never sends anything automatically. This link only pre-fills the',
    'site name; you review and submit the report yourself.)',
  ].join('\n')
  const params = new URLSearchParams({ labels: 'site-breakage', title, body })
  return `${ISSUES_NEW_URL}?${params.toString()}`
}
