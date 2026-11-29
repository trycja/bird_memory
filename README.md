# Bird Words

Bird Words is a static English–Polish bird vocabulary game. All four modes use a built-in list of 475 birds recorded in Poland.

## Playing locally

Open `index.html` in a browser and choose a difficulty. Keep `birds.js` alongside it; no location, eBird connection, API key, or server is needed. Starter photos still require an internet connection.

The catalog in `birds.js` is adapted from [Ptaki Polski](https://pl.wikipedia.org/w/index.php?title=Ptaki_Polski&oldid=80130065) and [List of birds of Poland](https://en.wikipedia.org/w/index.php?title=List_of_birds_of_Poland&oldid=1377457040), by Wikipedia contributors, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The lists were joined by scientific name; renamed species were matched using their species articles, and the urban pigeon uses its parent species' scientific name for photo lookup. The catalog is a static snapshot and does not update automatically.

Choose one or more status categories to play with birds matching any selected category, or leave all categories unchecked to include every bird. The catalog retains Wikipedia's original Polish status description and maps it to breeding, migrating or wintering, rare visitor, exceptional visitor, historical, and captive origin. A bird can belong to multiple categories; formerly breeding birds are historical rather than current breeders, and extinct or exclusively historical records are historical. The source's uncertain statuses remain approximate classifications.

Selections with fewer than five birds produce shorter rounds (or shorter batches in Starter show). In Pick a translation, choices come from the selected birds where possible; birds outside the selection are used as distractors when necessary to provide four choices.

The legacy eBird Worker files remain in the repository but are no longer used by the game. Existing deployed Workers are not removed automatically.

On a phone, use Connect by tapping a Polish name and then its English translation; dragging is optional.

Next and practice buttons appear inside the game panel on desktop and stay fixed near the bottom of the screen on mobile. **Choose difficulty** sits below the title.

In Starter show and Pick a translation, the game looks up a photo by scientific name through Wikipedia and Wikimedia Commons as soon as the bird appears. A credit and license link appear with the photo. The photo illustrates the species; if a photo or its credit information is unavailable, the game continues without it.

In Starter show, some birds have a **Load bird sound** button for a recording embedded in the Polish Wikipedia list. Loading and playback require internet access; the recording, source, and license details come from Wikimedia Commons. Recordings without usable credit or license information are unavailable. These bird sounds are separate from English pronunciation.

Starter show continues indefinitely, drawing batches of birds from the selected statuses without a finish screen. It hides the progress and correct-count badge. Use **Choose difficulty** to leave, or click the **Bird Words** heading to restart the page.

All modes show an approximate British English IPA guide and a speaker icon to play the pronunciation once the English name is available without giving away the answer. The IPA in `birds.js` was generated with eSpeak NG and may not be exact. Audio uses the browser's speech synthesis with a British English voice installed on the device; the game reports when speech or a suitable voice is unavailable.

In Type it in, answers are case-insensitive and the words “Common” or “Eurasian” may be omitted from the start of an English name. A single missing, extra, substituted, or swapped adjacent character is marked “Almost”; only exact answers, including the accepted shorter names, count as correct. **Show letter** reveals one letter at a time in a separate hint without affecting the score.

In Pick a translation, the other choices preferentially come from the correct bird's family. If there are not enough, other birds fill the remaining choices.

After a multiple-choice, Connect, or typing round with mistakes, **Fix mistakes** starts a new round containing only the missed birds. In Connect, a mismatched Polish name is recorded even if it is later matched correctly; in typing, “Almost” also counts as a mistake. Each practice round has its own score and can be retried again if needed.

After a round in Pick a translation, Connect, or Type it in, **Keep playing** continues the same difficulty without a limit, drawing from the selected birds. Connect continues in groups of up to five pairs. During continuous play in these modes, **Fix mistakes** pauses the current game for a practice round and then resumes it; birds missed again remain available for further practice. **Start over** clears the score and mistakes and begins a new continuous session.

## Shared progress

Enter a profile name in the top-right field and select **Go** (or press Enter) to keep per-bird seen, correct, and mistake counts, scores, the status filter, and the last difficulty across sessions and devices. The **Details** link beside the progress totals opens that profile's per-bird statistics. The **Global leaderboard** page lists the top three profiles' best scores for Pick a translation, Connect, and Type it in. Scores rank by correct answers, then fewer wrong attempts; Starter show and practice rounds are not scored. Progress totals are always visible in the header. Guest totals start from zero and last only for the current page session; select **Guest** to reset them. Names are trimmed, normalized and case-insensitive. Anyone who enters a profile name can see and change its progress; do not use a personal or sensitive name.

A bird is counted as seen when shown, including each bird in a Connect group. Multiple-choice and typing answers record a correct or mistake; an “Almost” counts as a mistake. Each Connect attempt records a correct match or mistake for the selected Polish bird. Starter show records views, not correct answers. Statistics do not resume an interrupted round, and Start over resets the current session rather than the profile's totals.

The browser stores pending events in IndexedDB and retries when connectivity returns and periodically while the page is open. Retried events are deduplicated by the server. Until synchronization succeeds, changes are available only on that device; clearing browser storage or using private browsing can remove unsynced changes. Settings use the latest device timestamp, so device clocks should be accurate. The global leaderboard displays profile names and scores publicly; the Worker has no authentication, so scores can be spoofed. Configure Cloudflare rate limiting and monitor D1 usage if deploying publicly.

### Deploying the progress service

Cross-device sync requires a Cloudflare account, a D1 database, and a deployed Worker. Until configured, profiles and pending changes remain on the current device and the game displays a configuration message.

1. Create a database with `npx wrangler d1 create bird-words-progress`. Copy its database ID into `database_id` in `wrangler.progress.jsonc`.
2. Set `ALLOWED_ORIGINS` in `wrangler.progress.jsonc` to the exact origin of the hosted game. For local testing, add the local server origin as a comma-separated value; CORS is not authentication.
3. Initialize the database with `npx wrangler d1 execute bird-words-progress --remote --file=progress-schema.sql --config=wrangler.progress.jsonc`. Re-run this command after schema changes; the statements are safe to run again.
4. Deploy with `npx wrangler deploy --config wrangler.progress.jsonc`, then set the `bird-progress-api` meta tag in `index.html` to the deployed Worker URL ending in `/progress`. Redeploy the static site.

The progress Worker is separate from the legacy eBird Worker. For local cross-device testing, serve the page from an allowed HTTP origin such as `http://localhost:8000` and configure that origin on the Worker; opening the page directly as `file:` does not use that HTTP origin. Maintain the explicit `id` field of existing entries in `birds.js` even if bird names or scientific classifications change.

The interface uses the locally bundled [Inter font](https://github.com/rsms/inter), licensed under the [SIL Open Font License](./fonts/Inter-LICENSE.txt).

The background image is stored locally in `assets/background.jpg`.

## Tests

Run the Worker and game tests with `node --test tests/*.test.mjs`. They use Node's built-in test runner and do not require external packages. The progress Worker database tests require Node 22.13 or later with built-in SQLite; older versions skip those tests.
