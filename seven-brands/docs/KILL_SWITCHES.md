# Kill switches

Admin → **Switches** (owners can flip; admins and anyone with infrastructure access can see). A switch takes effect in
the store, the developer API and the worker within 5 seconds, with no release or restart. Every flip needs a reason when
turning something off, and is recorded with who/when in the audit log.

| Switch | When it's off | Customers see |
|---|---|---|
| Checkout | No new purchases. Payments already made still complete (webhooks keep working) and deliver. | "Checkout is paused for a few minutes. Nothing has been charged…" on the product page |
| Free pack claims | Free packs can't be claimed. | "Free packs are paused for a few minutes…" |
| Downloads | Account downloads are refused. | "Downloads are paused for a few minutes while we check the files. Your purchases are safe." |
| New sign-ups | New accounts can't be created (page and API). Existing customers sign in normally. | "New accounts are paused for a little while…" |
| CLI & AI-agent installs | `POST /api/v1/icons/:slug/files` returns 503 `paused`. Search, details and previews keep working. | The CLI/MCP shows "Icon installs are paused…" |
| AI production jobs | New AI and catalog-writer jobs can't be started; queued ones wait. Rig and export jobs keep running. | (staff only) |
| Hover to hear | The store's sound switch disappears and hover sounds stop. | Nothing; icons stay silent |
| Scroll to play | The scroll-driven strip is hidden. | Nothing |

## When to use them

- A payment provider incident or a wrong price: **Checkout** off, fix, back on.
- A broken export reached buyers: **Downloads** off, re-export, back on.
- Spam accounts: **New sign-ups** off.
- AI costs spiking or a bad model output loop: **AI production jobs** off.
- A newly shipped effect misbehaves on some devices: **Hover to hear** or **Scroll to play** off.

How it works: a `feature_switch` table (no row = on), read through a 5-second per-process cache
(`packages/db/src/repositories/switches.ts`); the registry and customer messages are in `packages/core/src/switches.ts`.
Adding a switch: add it to the registry, check `isSwitchOn` where the feature starts, and add it to the tests.
