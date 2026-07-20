# FormVault — monetization & maintenance plan

Working notes, not a promise. FormVault is deliberately local-only, no account,
no server, MIT open source. That is the whole trust story ("zero network, audit
the source yourself"), and it is also what makes conventional monetization hard.
This file records the realistic options and the ongoing upkeep.

## Two hard constraints

1. **The stores do not process payments.** Chrome Web Store removed paid
   extensions and in-app purchases (2020/2021). Firefox AMO never had payments.
   So any money flows through your **own checkout** (LemonSqueezy / Gumroad /
   Paddle / Stripe), never through the store.
2. **Local-only + MIT means gating is soft.** No backend means no metering or
   server-side unlock. MIT means anyone can rebuild without the paywall. So a
   "Pro" tier is a matter of **convenience and goodwill, not enforcement.** That
   is acceptable for a privacy tool; do not fight it with DRM, which would break
   the trust hook.

## Money flow (recommended): free + optional Pro, paid outside the store

- Keep **everything currently shipped free**, forever. Taking away features
  people already have in 0.1.0 is user-hostile. "Pro" is **new** value built
  going forward, so nobody loses anything.
- Sell Pro as a **one-time unlock** (not a subscription — there is no server to
  justify recurring cost) via **LemonSqueezy**. It is a *merchant of record*, so
  it collects and remits EU VAT for you. This matters from Spain.
- Unlock with an **offline, signed license key** so the extension still makes
  zero network calls:
  - Generate an Ed25519 keypair. Bake the **public** key into the extension.
  - On purchase, LemonSqueezy (via its license-key feature or a tiny serverless
    function) hands the buyer a short signed token that encodes their order id.
  - The extension verifies the signature locally with WebCrypto and flips Pro on.
    No phone-home, works offline, and the CSP stays network-free.
  - Because it is open source, a determined user can strip the check. Fine. The
    goal is "easy to pay, not worth the bother to crack," the Sublime Text model.

### Free vs Pro split (proposed)

Everything below the line ships free today and stays free.

**Free (core):** HTML autofill across naming conventions and languages, ARIA
combobox fill, capture-from-page, multiple profiles, encrypted vault + backup
export/import, single-file PDF fill + the visual PDF workspace, opt-in per-site
badges.

**Pro (new work, only build once demand shows):**
- Encrypted **sync** between your own devices (opt-in only, so the default-local
  promise holds). This is the strongest paid hook and the most infra.
- **Batch PDF** fill (a folder of forms at once) and saved field-mapping presets.
- **Shared field packs** (import a country/agency pack: NIE, SSN, etc.).
- **Priority support** and early builds.

Do not build sync or B2B on spec. Ship free, watch installs, then pick one Pro
feature with real pull.

## Other paths (park unless a reason appears)

- **Donations only.** Already wired: the "Support FormVault" link in Settings →
  `src/links.ts` `SUPPORT_URL`, plus `.github/FUNDING.yml`. Coffee money, zero
  upkeep. This is live now; the rest of this doc is optional upside.
- **B2B / white-label.** Relocation agencies, law firms, clinics drowning in
  client intake forms. Highest value, but it is sales, not passive. A branded
  build + custom field packs. Revisit if an inbound lead appears.

## Wiring into the Monetizer Gate

Run the Pro tier as a gated experiment (see the crew's Monetizer Gate, with
`kill_date` enforcement) so it auto-retires if it does not earn:

- Metric: paid unlocks per week from the LemonSqueezy webhook / dashboard.
- Kill date: e.g. 60 days from launch. If unlocks/week stay below a floor you
  set, pull the Pro build and fall back to free + donations.
- Keep the gate config with the other experiments, not in this repo.

## Operator setup checklist (things Claude cannot do for you)

- [ ] Enable **GitHub Sponsors** on `monroju` (or swap `SUPPORT_URL` for Ko-fi).
- [ ] Create a **LemonSqueezy** store + a "FormVault Pro" product (only when you
      decide to launch Pro).
- [ ] Generate the license **keypair**; commit only the public key.
- [ ] Decide the **Pro feature** to build first and its price.

## Ongoing maintenance (the honest version)

A form-filler is not fire-and-forget. Expect, roughly in order of frequency:

- **Site breakage reports.** Sites change their DOM, filling stops on some site,
  users report it. The steady trickle. The Settings "A site won't fill? Tell us"
  link routes these into GitHub issues (label `site-breakage`).
- **Per-update store re-review.** Every new version = resubmit to both stores +
  wait. AMO also re-checks the uploaded source.
- **Browser API / policy churn.** Chrome MV3 keeps moving and deprecates APIs;
  both stores periodically demand refreshed data disclosures / permission
  justifications. A few forced touch-ups a year.
- **Dependency security updates.** pdf.js, pdf-lib, Preact, crxjs.
- **Inbox / issues triage.** The support email and GitHub issues.

Baseline is light (a few hours a month at modest usage), spiky when a browser
update or a popular site breaks something. Most of it (watching for review
outcomes, drafting update notes, triaging and reproducing site breakage) is the
kind of work the crew/automation can carry, so it need not all be hands-on.

## Suggested rollout

1. **Now:** ship the donation link + site-report link (this change, v0.1.1).
2. **Watch:** install and retention numbers from the store dashboards.
3. **If it grows:** stand up LemonSqueezy + offline keys, build one Pro feature.
4. **Only if inbound demand:** pursue B2B / white-label.
