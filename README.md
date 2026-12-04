# Bird Words

Bird Words is a static bird vocabulary game supporting Polish–English, Danish–English, and Polish–Danish. All four modes use the same built-in list of 475 birds recorded in Poland.

## Playing locally

Open `index.html` in a browser and choose a difficulty. Keep `birds.js`, `languages.js`, and `progress.js` alongside it; no location, eBird connection, API key, or server is needed. Starter photos still require an internet connection.

The compact flag dropdown after **Guest** selects 🇵🇱–🇬🇧 (Polish–English), 🇩🇰–🇬🇧 (Danish–English), or 🇵🇱–🇩🇰 (Polish–Danish). Small local SVG flags are used in browsers supporting customizable native selects, including current Chromium on Windows, where flag emoji otherwise display as letters. Older browsers retain a native emoji/text fallback. Full language names are available in accessible option labels and the dropdown's tooltip. The profile name field is narrower to make room. The choice is remembered on this device. Changing it returns to the difficulty chooser and discards the unfinished round; already recorded progress remains saved. Starter show, Pick a translation, and Connect use the listed source and target languages; Type it in asks in both directions. The interface and status categories remain in English, and the species/status filter still describes birds recorded in Poland.

The catalog in `birds.js` is adapted from [Ptaki Polski](https://pl.wikipedia.org/w/index.php?title=Ptaki_Polski&oldid=80130065) and [List of birds of Poland](https://en.wikipedia.org/w/index.php?title=List_of_birds_of_Poland&oldid=1377457040), by Wikipedia contributors, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The lists were joined by scientific name; renamed species were matched using their species articles, and the urban pigeon uses its parent species' scientific name for photo lookup. The catalog is a static snapshot and does not update automatically.

Danish names are adapted from the [IOC World Bird List v15.2 multilingual spreadsheet](https://worldbirdnames.org/Multiling%20IOC%2015.2.xlsx), Gill F, D Donsker & P Rasmussen (Eds), 2026, under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), available from the [IOC master lists](https://www.worldbirdnames.org/new/ioc-lists/master-list-2/). Names were matched by scientific name; the catalog's `Charadrius dubius` maps to IOC's `Thinornis dubius` (Little Ringed Plover). For the urban/feral pigeon, **Bydue** is used rather than the parent species name **Klippedue**, following [Danish Wikipedia's Klippedue article](https://da.wikipedia.org/wiki/Klippedue), by its contributors under CC BY-SA 4.0. All 475 entries have Danish names; no online translation service is used during play.

Choose one or more status categories to play with birds matching any selected category, or leave all categories unchecked to include every bird. **Birds to practise** narrows the matching birds to 20%, rounded up, prioritizing the lowest success rates and filling remaining places with unanswered birds. It uses the current profile and language pair; guest bird statistics last for the current page session. The catalog retains Wikipedia's original Polish status description and maps it to breeding, migrating or wintering, rare visitor, exceptional visitor, historical, and captive origin. A bird can belong to multiple categories; formerly breeding birds are historical rather than current breeders, and extinct or exclusively historical records are historical. The source's uncertain statuses remain approximate classifications.

Selections with fewer than five birds produce shorter rounds (or shorter batches in Starter show). In Pick a translation, choices come from the selected birds where possible; birds outside the selection are used as distractors when necessary to provide four choices.

The legacy eBird Worker files remain in the repository but are no longer used by the game. Existing deployed Workers are not removed automatically.

On a phone, use Connect by tapping a Polish name and then its English translation; dragging is optional.

Next and practice buttons appear inside the game panel on desktop and stay fixed near the bottom of the screen on mobile. **Choose difficulty** sits below the title.

In Starter show and Pick a translation, the game looks up a photo by scientific name through Wikipedia and Wikimedia Commons as soon as the bird appears. A credit and license link appear with the photo. The photo illustrates the species; if a photo or its credit information is unavailable, the game continues without it.

In Starter show, some birds have a **Load bird sound** button for a recording embedded in the Polish Wikipedia list. Loading and playback require internet access; the recording, source, and license details come from Wikimedia Commons. Recordings without usable credit or license information are unavailable. These bird sounds are separate from English pronunciation.

Starter show continues indefinitely, drawing batches of birds from the selected statuses without a finish screen. It hides the progress and correct-count badge. Use **Choose difficulty** to leave, or click the **Bird Words** heading to restart the page.

All modes offer pronunciation of the selected target language once that name is available without giving away the answer. English targets show an approximate British English IPA guide generated with eSpeak NG, which may not be exact. Danish targets show the Danish name without an invented IPA guide. Audio uses the browser's speech synthesis with an installed British English or Danish voice as appropriate; the game reports when speech or a suitable voice is unavailable.

In Type it in, answers are case-insensitive and the words “Common” or “Eurasian” may be omitted from the start of an English name. A single missing, extra, substituted, or swapped adjacent character is marked “Almost”; only exact answers, including the accepted shorter names, count as correct. **Show letter** reveals one letter at a time in a separate hint without affecting the score.

In Pick a translation, the other choices preferentially come from the correct bird's family. If there are not enough, other birds fill the remaining choices.

After a multiple-choice, Connect, or typing round with mistakes, **Fix mistakes** starts a new round containing only the missed birds. In Connect, a mismatched Polish name is recorded even if it is later matched correctly; in typing, “Almost” also counts as a mistake. Each practice round has its own score and can be retried again if needed.

After a round in Pick a translation, Connect, or Type it in, **Keep playing** continues the same difficulty without a limit, drawing from the selected birds. Connect continues in groups of up to five pairs. During continuous play in these modes, **Fix mistakes** pauses the current game for a practice round and then resumes it; birds missed again remain available for further practice. **Start over** clears the score and mistakes and begins a new continuous session.

## Shared progress

Enter a profile name in the top-right field and select **Go** (or press Enter) to keep per-bird seen, correct, and mistake counts, scores, the status filter, and the last difficulty across sessions and devices. The **Details** link beside the progress totals opens that profile's per-bird statistics. The **Global leaderboard** page ranks the top three profiles for Pick a translation, Connect, and Type it in using `game accuracy × overall correct / (overall correct + 10)`. Game accuracy is `100 × correct / (correct + wrong attempts)` across completed rounds in that game; overall correct is the sum of correct answers across all three scored games for the selected language pair. The page shows both the ranking score and actual game accuracy. Connect's wrong attempts reduce accuracy even though every pair is eventually matched. Ties use fewer wrong attempts, then more questions played, then profile name. Profiles with no attempts in a game are not ranked. Starter show and practice rounds are not scored. Progress totals are always visible in the header. Guest totals start from zero and last only for the current page session; select **Guest** to reset them. Names are trimmed, normalized and case-insensitive. Anyone who enters a profile name can see and change its progress; do not use a personal or sensitive name.

The Details page opens with a vertical bar chart of daily success rates for the last 30 UTC dates, including today, and also offers an overall success-rate gauge and per-bird counts. The chart omits days without attempts but retains 0% results. Scroll horizontally on smaller screens and expand **Daily values** to see exact figures for all 30 days, including days with no attempts. Rates use `100 × correct / (correct + mistakes)` from individual attempts, including practice and unfinished rounds; “Almost” counts as a mistake. Daily history can be unavailable or outdated offline; the page reports this instead of treating missing history as zero.

Seen/correct/mistake counts, per-bird details, saved game settings, personal scores, and leaderboards are separate for each language pair. The leaderboard opens on the game's current pair and has its own flag dropdown to view the other rankings. Guest counts are also tracked separately per pair for the page session; **Guest** resets those session counts. Existing progress and queued events from before language selection belong to Polish–English.

A bird is counted as seen when shown, including each bird in a Connect group. Multiple-choice and typing answers record a correct or mistake; an “Almost” counts as a mistake. Each Connect attempt records a correct match or mistake for the selected Polish bird. Starter show records views, not correct answers. Statistics do not resume an interrupted round, and Start over resets the current session rather than the profile's totals.

The browser stores pending events in IndexedDB, batches changes for one second, and retries when connectivity returns and every 30 seconds while the page is visible. Retried events are deduplicated by the server. Until synchronization succeeds, changes are available only on that device; clearing browser storage or using private browsing can remove unsynced changes. Settings use the latest device timestamp, so device clocks should be accurate. The global leaderboard displays profile names and scores publicly; the Worker has no authentication, so scores can be spoofed. Configure Cloudflare rate limiting and monitor D1 usage if deploying publicly.

### Deploying the progress service

Cross-device sync requires a Cloudflare account, a D1 database, and a deployed Worker. Until configured, profiles and pending changes remain on the current device and the game displays a configuration message.

1. Create a database with `npx wrangler d1 create bird-words-progress`. Copy its database ID into `database_id` in `wrangler.progress.jsonc`.
2. Set `ALLOWED_ORIGINS` in `wrangler.progress.jsonc` to the exact origin of the hosted game. For local testing, add the local server origin as a comma-separated value; CORS is not authentication.
3. Initialize the database with `npx wrangler d1 execute bird-words-progress --remote --file=progress-schema.sql --config=wrangler.progress.jsonc`. Re-run this command after schema changes; the statements are safe to run again.
4. Deploy with `npx wrangler deploy --config wrangler.progress.jsonc`, then set the `bird-progress-api` meta tag in `index.html` to the deployed Worker URL ending in `/progress`. Redeploy the static site.

The progress Worker is separate from the legacy eBird Worker. For local cross-device testing, serve the page from an allowed HTTP origin such as `http://localhost:8000` and configure that origin on the Worker; opening the page directly as `file:` does not use that HTTP origin. Maintain the explicit `id` field of existing entries in `birds.js` even if bird names or scientific classifications change.

### D1 read usage and upgrades

Apply `progress-schema.sql` **before** deploying an updated progress Worker. It creates indexed per-bird totals and per-profile leaderboard records, backfills existing history once, and installs insert triggers to keep those summaries current. Reapplying it does not add the historical counts again. Existing events and scores are retained; summaries assume history is append-only, so direct edits or deletions of historical records require a separate summary rebuild.

The daily-details view reads existing timestamped answer events using a new index. Reapply the schema, deploy the updated Worker, and then publish the updated details page. No history backfill is required for daily rates.

The cumulative-accuracy leaderboard uses schema migration 2, which also upgrades databases already using the best-round leaderboard. It backfills every recorded score into per-profile, per-game totals once; retried score IDs do not count twice. Deploy the updated Worker before the updated leaderboard page, which expects cumulative counts and accuracy in the API response. The profile progress API still returns personal best round scores.

Language selection requires schema migration 3. Re-run the schema command first, deploy the Worker second, and deploy the static pages including `languages.js`, `languages.css`, and the three `assets/flag-*.svg` images last. The migration copies legacy history into pair-aware `learning_*` tables as Polish–English, retains the original tables, and forwards inserts made by an older Worker during rollout. It is safe to retry after an interruption: IDs are preserved and do not increment summaries twice. Requests without a `pair` still mean `pl-en`; new requests use `pl-en`, `da-en`, or `pl-da`. This initial history copy, its indexes, and its summaries consume read/write quota and storage; a large database may require a temporary paid plan to complete the upgrade.

The weighted leaderboard requires the updated Worker to be deployed before the updated leaderboard page; it uses existing pair-aware summaries and requires no new schema migration. Progress reads fetch one summary row per bird recorded by that profile, at most one settings record, and one best score per scored mode using indexes, rather than scanning the profile's entire history. For each leaderboard mode, the Worker reads matching per-profile summaries and indexed summaries for the other games, then sorts them to return the top three. This can consume more D1 reads as the number of profiles grows; monitor usage.

Cloudflare D1's Free plan allows 5 million rows read and 100,000 rows written per day across the account. When exhausted, queries fail until the limit resets at **00:00 UTC**, or the account upgrades to Workers Paid; a code change does not restore today's allowance. The initial schema backfill and index creation also consume quota, so apply the upgrade after reset if queries are already blocked. See [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/). Check the database's **Metrics > Row Metrics** before and after deployment; SQLite query-plan tests verify index use locally, not actual production D1 billing.

The interface uses the locally bundled [Inter font](https://github.com/rsms/inter), licensed under the [SIL Open Font License](./fonts/Inter-LICENSE.txt).

## Tests

Run the Worker and game tests with `node --test tests/*.test.mjs`. They use Node's built-in test runner and do not require external packages. The progress Worker database tests require Node 22.13 or later with built-in SQLite; older versions skip those tests.
