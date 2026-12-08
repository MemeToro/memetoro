# Development Log

## 2026-12-08 — Hourly Railway Orchestrator

### Completed

- Added `agent/run-hourly.mjs`: one process produces a live (or dry-run) window, commits the new `published/` files to GitHub through the Git Data API, waits until the raw URL returns 200, then broadcasts `PublishWindow.s.sol`.
- Added `Dockerfile` and `railway.toml` with cron `0 * * * *` UTC so Railway can run that process hourly and exit.
- Documented the required Railway / GitHub env vars in `.env.example`.

### Decisions

- Host via the GitHub API rather than `git push` from the container, so a Docker image without a writable clone still works.
- Keep GitHub raw as the public URL for now; R2/S3 can replace it later without changing the on-chain factory.

### Known limitations

- Hourly runs can open overlapping 24-hour funding windows; the factory allows that.
- The website listing page still lives in a separate repository.
- The launch executor is still a mock.

## 2026-10-26 — Images, Factory, and a Single Window

### Completed

- The pipeline now generates a meme image with each proposal and commits to the prompt plus the file's SHA-256. A decline never asks for a picture. Dry runs use a frozen fixture; live runs call xAI.
- Added `RoundFactory`, which creates listed escrow rounds for an ERC-8004 agent and records declines. Only the wallet the official identity registry has recorded for that agent can publish, and every round launches through the executor fixed at factory deployment.
- Published the factory ABI next to the escrow's, with the same drift test.
- Added `agent/run-window.mjs`, one command that collects a window (or uses fixtures), writes the committed files under `published/`, and prints the summary `PublishWindow.s.sol` needs.
- Added scripts to register the agent on the official BSC testnet identity registry, deploy the factory, and create a round or record a decline from a published file. All three refuse mainnet.
- Reworded `SECURITY.md` so a private disclosure channel is required before real funds, not before a mock testnet round.

### Decisions

- Use the live ERC-8004 identity registry rather than shipping one. The factory reads `getAgentWallet` and nothing else. Reputation stays out.
- Image rules are fixed in code, like launch policy. Concept text comes from untrusted signals, so the style and safety lines are appended rather than left to the model.
- Published files are named after their digest and keep a fixed layout, so any static host can serve them and a manifest's relative image URI keeps working.
- The hourly loop is still a later step. A window has to be producible and publishable by hand first.

Testnet (BNB Smart Chain, chain 97):

| Item | Value |
| --- | --- |
| ERC-8004 identity registry | `0x8004A818BFB912233c491871b3d84c89A494BD9e` |
| Agent ID | 2673 |
| RoundFactory | `0x0241dF99166301C2Cc241f54D2db1b41C0ECBc21` |
| Mock launch executor | `0xc7FDCd551862a0C995F07d100DDB84bD0a0b155d` |

Addresses are also in `contracts/deployments/97.json`.

### Known limitations

- Files written under `published/` are not hosted until someone makes that directory reachable at the URL stored on-chain. No live window has been published to the factory yet for that reason.
- The factory still pins the mock executor, so a successful raise does not create a real token or liquidity.
- There is no scheduler and no website listing page yet.

## 2026-10-15 — Funding Interface Groundwork

### Completed

- Added `isContributable` and `contributableOf` to `FairLaunchEscrow`. Joining was the one action with no view saying whether it was available, so an interface would have had to restate the funding window and both caps. Now every action has one, and the maximum contribution is read from the contract.
- Added a fuzz test holding `contributableOf` to `contribute` itself, so sending the offered amount always succeeds and one wei more always reverts, plus an invariant that the offer never takes an address or the round past a cap and is zero once a round stops collecting or can launch.
- Published the escrow's ABI at `contracts/abi/FairLaunchEscrow.json`, with a Node exporter and a test that fails when the file falls behind the compiled contract.
- Added `DeployDemoRound.s.sol`, which deploys a short round through the mock executor for testing an interface and refuses every chain except Anvil and BNB Smart Chain testnet.
- Walked demo rounds on Anvil through every path an interface has to render: joining, the wallet cap rejection, withdrawing, the lock, a late contribution, launch by an unrelated address, claiming, a short round's refund, and a round that has not opened yet.
- Repeated the walk on BNB Smart Chain testnet with three short rounds, covering a launch with pro-rata claims, a round that fell short and refunded, and a round whose launch kept failing until its grace period expired and refunds opened.
- Deployed a long-lived demo round on testnet for the website team, with its source verified so it can also be used from the explorer.
- Documented how to make every call without the website.

### Decisions

- The website lives in a separate repository, so this one publishes what a page is built against (the ABI, the views, and rounds to test on) rather than containing the page.
- Separate views rather than an on-chain phase enum. Whether each action is available varies independently: a round stays open to contributions after it stops allowing withdrawals, and a full round can become launchable before its end time. Five answers describe that without a state machine that would have to be kept in step with the rules.
- `contributableOf` returns zero while funding is closed instead of reporting only cap room, so whether someone can join, and with how much, is a single read.
- `contribute` keeps its own checks and specific errors rather than calling the new view, so no code that moves funds changed.
- The demo script allows BSC testnet as well as Anvil, so a page on the public site can be tried by people who are not running a local node. Mainnet is refused outright, and demo rounds are not a deployment of the launch contracts, because their executor is a mock.
- No documented command contains a private key. Anvil commands use its unlocked accounts, and testnet commands use a Foundry keystore or a testnet-only key in the gitignored root `.env`.

### Notes

The drift test caught a real stale file on its first run. A build failed partway through this work, the exporter copied the old artifact that was still on disk, and the published ABI was missing both new views. The test reported it immediately, which is the failure it exists for.

The first testnet deployment broadcast nothing. Forge estimated a priority fee of 1 wei, BNB Smart Chain testnet rejects anything below 0.1 gwei, and every attempt was refused before reaching a block. The documented commands now set the gas price explicitly. The node's own `eth_maxPriorityFeePerGas` reports 0.1 gwei, so wallets that ask it should be unaffected, but the website should still be tried against testnet rather than only Anvil.

Testnet demo rounds:

| Round | Address | State it shows |
| --- | --- | --- |
| Long-lived, verified | `0x0f53D921Fe0b2e16B30db59131749b79E2283BC8` | Open until 2026-10-22, funding until 2026-10-25 |
| Launched | `0x7D8c514DA885eA8321edB9e7AAA638367481F8B2` | Launched, both contributors claimed |
| Fell short | `0xc9f71010ff018C46677289a9c128CA01b9eDaBe5` | Refunds open, fully refunded |
| Never launched | `0xaFf8Dd08B8Ba29Eee1a7929b53814295498EBad8` | Refunds open after the grace period |

### Known limitations

- There is no page yet. The frontend is built in the website repository against what this entry added.
- The demo executor keeps the raise and lets anyone change its behaviour, so a demo round tests the interface, not a launch.
- There is no factory or registry, so an interface has to be given a round's address.
- The executor is still a stub, no round with a real launch step has been deployed anywhere, and there has been no security review.

## 2026-09-22 — Manifest Commitment

### Completed

- Added canonical JSON serialization and a SHA-256 commitment, using Node's standard library so the repository stays dependency-free. Every launch manifest and no-proposal record now carries a digest of its own canonical form.
- Added `chainTerms`, restating every launch parameter in the units a contract constructor takes: wei as decimal strings, whole-second Unix timestamps, basis points, and supply in base units.
- Published the exit deadline, which the escrow has enforced since last week but the manifest had no field for.
- Moved launch timestamps to second precision so the ISO string and the integer describe the same instant exactly.
- Added validation that recomputes the enforceable terms from the readable ones and rejects any manifest where the two disagree, plus commitment verification on both document kinds.
- Pinned the produced manifest as `expected-manifest.json` and added a Foundry suite that reads it, deploys a launch round from exactly those numbers, and asserts every immutable equals the published term.
- Added `--out` to the pipeline CLI and bumped the manifest to schema 0.3.0.

### Decisions

- SHA-256 rather than keccak-256. Nothing recomputes the digest on-chain, so the deciding factor was that SHA-256 ships with Node and keccak would mean a dependency. Both are available as EVM precompiles if on-chain verification is ever wanted.
- Canonicalization accepts only safe integers. Floating point has several valid textual forms per value, and no manifest field needs a fraction, since amounts are published as base-unit strings precisely so they stay exact.
- Terms are published twice rather than only in chain units. "1 BNB" is what a reader understands and `1000000000000000000` is what gets enforced; publishing both and checking they agree serves both audiences without asking either to convert by hand.
- The executor address and chain ID stay out of the manifest. They are deployment details that do not exist when the manifest is written, and publishing an unverifiable value is worse than publishing nothing.
- Commitment verification runs last in validation, so an edited document reports the specific term that is wrong rather than only that something changed.

### Notes

The first attempt at generating the pinned fixture piped the pipeline's output through a shell, which re-encoded it and turned every non-ASCII character in the topic text into question marks. The committed digest was computed before that happened, so the file arrived with a hash that did not match its own contents. The commitment caught the corruption on the first test run, which is a reassuring way to find out it works. It is also why the CLI now writes files itself through `--out` instead of relying on redirection.

Tampering with the fixture's `walletCapWei` was checked to make the contract suite fail, on the same reasoning as the invariant reachability probes: a cross-check that cannot fail is not a check.

### Known limitations

- Nothing signs the commitment. It proves a document was not edited after the fact, not who produced it. That needs agent identity and belongs with ERC-8004.
- The manifest still has no formal JSON Schema; validation is hand-written.
- Canonicalization is a project-local scheme rather than RFC 8785 JCS. It is narrower on purpose, but it means an outside implementation has to follow this repository's rules rather than a standard.
- The executor remains a stub, nothing is deployed, and there has been no security review.

## 2026-09-15 — Contributor Exit Window

### Completed

- Added a withdrawal path to `FairLaunchEscrow`. Contributions can be taken back from the moment funding opens until a published `exitDeadline`, after which the round locks.
- Barred finalization until the exit deadline passes, so a round that fills its hard cap in the first minute can no longer launch early and cut the withdrawal period short.
- Required the exit deadline to sit inside the funding window, so there is never a moment when funds are locked but the round is still collecting.
- Tracked withdrawals separately from refunds in `totalWithdrawn`, keeping "changed my mind" distinguishable from "the round failed" in the public record.
- Added `isWithdrawable` alongside the existing state views, so an interface can render the three actions without replicating the timing rules.
- Added 9 unit and fuzz tests for the window, and an invariant asserting that a launch never happens inside it.

### Decisions

- Withdrawal takes the caller's whole balance rather than a chosen amount. Partial exits would be friendlier but add a reachable state for no clear benefit, since anyone wanting a smaller position can withdraw and contribute again.
- Withdrawing frees the caller's room under the per-wallet cap. That means cumulative inflow can exceed the hard cap as a round churns, so the cap is a statement about the round's composition at launch rather than about lifetime contributions. Tracking lifetime totals per wallet would close that, at the cost of a second ledger.
- A withdrawal is allowed to drop a round below its minimum. The alternative is trapping people once enough others have joined, which defeats the purpose of the window.

### Notes

The exit window invalidated an invariant rather than just adding one. `invariant_refundsNeverExceedContributions` bounded total outflow by the hard cap, which held only because contributions could previously shrink only after funding closed. Once withdrawing frees cap room, both inflow and outflow grow without limit as a round churns, and the bound is simply false. It is replaced by `invariant_nativeValueIsConserved`, which states the property that actually matters: every wei is either still held, back with the address that sent it, or in liquidity. That is stronger than the bound it replaces.

Re-running the reachability probe was necessary rather than optional, since gating finalization behind the exit deadline could easily have pushed the launched state back out of the fuzzer's reach. All five states, including withdrawals, are still reached.

### Known limitations

- The manifest has no field for the exit deadline, so this term cannot yet be published or committed to. That has to land alongside the canonical manifest hash.
- No per-wallet lifetime contribution tracking, as noted above.
- Everything from the previous entry still stands: the executor is a stub, nothing is deployed, and there has been no security review.

## 2026-09-07 — Fair-Launch Escrow

### Completed

- Added a Foundry project under `contracts/`, pinning `forge-std` v1.16.2 as a submodule and targeting Solidity 0.8.28.
- Implemented `FairLaunchEscrow`, the funding escrow for a single launch round: contributions, per-wallet cap, minimum and maximum thresholds, funding window, permissionless finalization, pro-rata claims, and refunds.
- Made the fairness claims structural: all terms are immutables with no owner, admin, or upgrade path; native value can exit only as a refund to its contributor or as the whole raise to the launch executor; and the constructor rejects any allocation split that does not assign the entire supply, so an insider share cannot be represented.
- Committed each round to a `manifestHash` at construction, so on-chain terms can be checked against the published document.
- Added a refund path that opens when a round closes below its minimum and again when the finalization grace period expires, with finalization barred from the moment refunds open so the two can never overlap.
- Put token creation and liquidity behind `ILaunchExecutor`, keeping the escrow testable without a DEX.
- Added 26 unit and fuzz tests plus 8 invariants over randomized action sequences, covering caps against split contributions, hard-cap rejection, the finalization deadline, misbehaving executors, refund recipients that reject value, and tokens whose transfers fail.

### Decisions

- Reaching the hard cap reverts rather than partially filling the last contribution. Partial fills avoid a failed transaction at the boundary but make the accounting harder to reason about, which is the wrong trade for a first draft.
- No `receive` fallback. A bare transfer reverts instead of being silently credited or lost.
- Refunds use a raw call rather than `transfer`, so contract contributors are not broken by the gas stipend.
- Public immutables keep camelCase getter names against Foundry's style lint, because those names are the ABI that off-chain consumers read.

### Known limitations

- The launch executor is a stub. Token deployment, liquidity provision, and LP handling do not exist.
- The escrow accepts a manifest hash but the agent does not compute one, so the two halves of the project are still unconnected.
- No factory, deployment scripts, or testnet deployment.
- Unaudited, with no security review of any kind.

### Notes

The first invariant run passed all eight properties, which turned out to mean very little. A throwaway probe asserting the opposite of each interesting state showed the handler never finalized a round, never paid a claim, and never filled the hard cap: the fixture's thresholds were unreachable for its actor set, and its time steps jumped past the funding window before contributions could accumulate. Four invariants were describing an escrow that never left its initial state. Retuning the window, thresholds, and step size, and adding an action that contributes an actor's full remaining allowance, brought all four states into reach. `test_fixtureCanReachHardCapLaunchAndClaims` and `test_fixtureCanReachRefunds` now guard that, so a future parameter change fails loudly rather than quietly hollowing out the suite.

### Next steps

- Define a canonical manifest serialization and hash so the commitment can be reproduced from a published manifest.
- Implement the launch executor against a DEX router, with liquidity locking.
- Add a factory and deployment scripts, then deploy to BNB Smart Chain testnet.
- Add continuous integration that runs the agent tests and the contract suite.

## 2026-08-13 — Transparency and Refusal

### Completed

- Split the pipeline into testable modules for signals, concept, manifest, and rendering.
- Carried evidence context through to the manifest: link titles, publication dates, X accounts, per-post descriptions, and news key points that were previously discarded.
- Added countable source facts per candidate covering link counts, distinct domains, permalinks against publisher section fronts, and dated-link counts.
- Published the full candidate shortlist with each candidate's stated risks and whether it was selected.
- Added a refusal path that emits a `memetoro.no-proposal` record instead of forcing a concept, and confirmed with a live call that the model declines when every candidate is high-harm.
- Added a deterministic manifest-to-markdown renderer so the readable view cannot drift from the enforced terms.
- Added 22 offline tests, including fabricated-evidence, cross-signal evidence, prompt-injection, hidden-candidate, and insider-allocation cases.
- Added `--save-concept` to archive the raw model response from a live run.
- Bumped the manifest to schema version 0.2.0 and updated the example manifest to match.

### Decisions

- No composite signal-strength score. The collection sources expose no volume or engagement data, so a rating would be invented rather than measured.
- Human-readable output is rendered from the manifest rather than stored in it, to avoid a second source of truth for launch terms.
- Rejected candidates are published with their risk notes, which means sensitive topics appear in the record by design.

### Known limitations

- No symbol or name collision checking against existing tokens.
- No evidence liveness checking; several collected news links are publisher section fronts that prove nothing.
- No visual identity fields or asset generation.
- Refusal quality rests on prompt instructions rather than an independent safety classifier.
- Still no scheduler, persistence, publication, signing, or formal JSON Schema.

### Next steps

- Add collision search across token indexers, published as disclosure rather than a uniqueness guarantee.
- Add evidence liveness checks that distinguish an unreachable link from a deleted one.
- Prefer permalinks over section fronts when selecting evidence.
- Add a structured visual identity field before considering asset generation.

## 2026-08-10 — Agent Pipeline Dry Run

### Completed

- Added a dependency-free pipeline that normalizes news and X trend signals.
- Added an optional xAI concept-generation step with structured output.
- Kept token and funding parameters in explicit code policy instead of model output.
- Added evidence allow-listing and launch-manifest validation.
- Added standard-input piping between collection and generation.
- Consolidated credentials into one repository-root `.env` and `.env.example` instead of per-directory copies.
- Raised the provider request timeout to 180 seconds after a live X Search request exceeded 60 seconds.
- Completed live end-to-end provider runs that produced the validated draft concepts **Prompt Pace (PPACE)** and **Cat Day Overlords (CATDAY)**.
- Replaced the initial synthetic fixtures with a verbatim frozen capture of the real run, including its public news and X post URLs.
- Confirmed the credential-free dry run reproduces the live concept and that the model skipped war, disaster, and polarized signals in favor of a low-harm one.

### Known limitations

- No hourly scheduler, retries, persistence, signing, or publication.
- No dedicated market-data connector.
- Safety checks are prompt- and rule-based, not a complete moderation system.
- The manifest format does not yet have a finalized JSON Schema.
- Live provider behavior and concept quality do not yet have automated evaluation.
- Fixture content is frozen, unverified, and will not reflect current events.

### Next steps

- Add fixture-based negative tests for malformed and unsafe inputs.
- Define a formal launch-manifest JSON Schema.
- Add a market-data connector and cross-source deduplication.
- Add an explicit no-proposal outcome for unsuitable trend windows.
- Schedule dry-run generation hourly only after quality and safety evaluation.

## 2026-08-05 — Initial Trend Data Sources

### Completed

- Added the first data-source connector under `agent/data-sources/news-x-trends/`.
- Adapted the initial news and X search prototype into a dependency-free Node.js script.
- Added structured prompts for multiple ranked candidates, evidence links, meme relevance, and risk notes.
- Added consistent combined JSON output for worldwide-news and X signals.
- Added local setup and credential-handling documentation.
- Added an example environment file without copying private API credentials into the repository.

### Known limitations

- Provider output remains untrusted and requires downstream verification.
- Ranking quality and resistance to manipulated trends have not been evaluated.
- The connector depends on external Perplexity and xAI APIs.
- No scheduler, persistence layer, deduplication, or automated tests yet.
- No live AI proposal-generation pipeline.

### Next steps

- Define validation and normalization rules for collected signals.
- Add deduplication across news and X candidates.
- Design safety and suitability filters before concept generation.
- Add fixture-based tests without making paid network requests.
- Connect verified trend signals to a transparent proposal-generation stage.

## 2026-07-29 — Foundation & Architecture

### Completed

- Created the MemeToro repository foundation.
- Defined the initial project positioning: **AI finds the meme. Fair contracts launch it.**
- Created the initial folders for the agent, contracts, documentation, and manifests.
- Documented the first architecture and trust boundaries.
- Added a non-production example launch manifest.

### Known limitations

- No production contracts.
- No live AI agent.
- No ERC-8004 registration yet.
- No testnet deployment.
- No security audit.

### Next steps

- Define a formal, versioned manifest schema.
- Research ERC-8004 identity and reputation integration.
- Specify contract invariants and fair-launch test cases.
- Prototype the agent's source and trend-analysis pipeline.
- Plan a BNB Smart Chain testnet deployment after implementation and review.
