# pi-sub-anthropic (local fork)

Vendored from [`pi-sub-anthropic`](https://github.com/spksoft/pi-sub-anthropic)
**0.1.13** (MIT, see `LICENSE`) so `pi update` can't replace it. It loads as a
plain extension directory, so it must NOT also be listed in `packages`, or the
provider registers twice.

Upstream 0.1.12/0.1.13 were reviewed without code changes: the fork already has
the tool-pairing repair (`tool-pairing.ts`) and the pi 1.8.0 catalog sync. The
Mythos 5.2/5.1 entries were not taken: they need an organization verified by
Anthropic and are not in pi's catalog.

## Changes from upstream

- **Prompt caching with extension-appended messages** (`stream.ts`,
  `applyMessageCacheBreakpoints`). Upstream only marks the last message for
  caching when its content is an array. pi-lens (turn findings) and
  context-mode (memory) append transient user messages with *string* content,
  so those requests had no message-level breakpoint at all: `cacheRead` stuck
  at the system prompt, `cacheWrite` 0, and the whole history billed as fresh
  input (hundreds of dollars a day on long Opus sessions). Now a string tail is
  promoted to a cached text block, as pi's built-in anthropic provider does, and
  the newest assistant message gets a second breakpoint so the next request
  still has a stable prefix to hit when the transient tail changes.
- **Cache health monitor** (`cache-health.ts`, wired in `index.ts`). Watches
  the usage on every response. It warns in the UI, adds a red "cache broken"
  footer status, and logs to `~/.pi/agent/cache-health.log` (headless runs and
  subagents print to stderr instead of the UI) when:
  - a request sends more than 8k uncached input tokens (healthy is about 2-4,
    since the tail is always a breakpoint), or
  - two warm requests in a row read less than half the previous prompt from
    cache (the prefix is changing between turns).
  Replayed over ~35k recorded requests: it fired on the first request of 294 of
  352 pre-fix sessions and never on healthy ones.
- **Tool-call pairing repair** (`tool-pairing.ts`, applied in `stream.ts`
  before `convertMessages`). pi's built-in providers run history through
  pi-ai's `transformMessages`, which this fork skipped (pi doesn't export it to
  extensions). An abort mid-stream (restart, interrupt, stop, timeout) left an
  assistant message with a tool call and no result, and every later request
  failed with `tool_use ids were found without tool_result blocks`. Now, before
  each request: an aborted/errored assistant message with an unanswered call is
  dropped (with any partial results after it), any other unanswered call gets an
  error `tool_result`, and orphan/duplicate results are dropped. A history that
  needs no repair is passed through as the same array, so the request and its
  cache prefix are unchanged. Tests: `pi/tests/pi-sub-anthropic-tool-pairing.test.ts`.
  Upstream 0.1.12 added its own `repairToolPairing` in `convertMessages`; this
  one is kept instead (it also drops orphan/duplicate results and leaves an
  intact history as the same array, so the cache prefix never moves).
- **Cache retention** (`stream.ts` `resolveCacheRetention`/`cacheControlFor`).
  Mirrors pi-ai's anthropic provider: the `cacheRetention` stream option, else
  `PI_CACHE_RETENTION=long`, picks the TTL. `long` sends `ttl: "1h"` on every
  breakpoint (all four share one TTL, so the 1h-before-5m rule holds), `none`
  sends no `cache_control`, default/short stays 5-minute. The 1h TTL is GA and
  needs no beta header on either auth path. The cache monitor's expected-expiry
  window follows the same env var. Upstream always sent plain `ephemeral`, so
  Helm captains (started with `long`) re-wrote their whole history after any
  5-60 min gap.
- **Model catalog** (`models.ts`) mirrors pi's anthropic catalog
  (`~/.pi/agent/models-store.json`; `pi/tests/pi-sub-anthropic-models.test.ts`
  diffs against it), not upstream's list. Upstream's Mythos 5.2/5.1 are kept as
  allowlisted extras with the same specs as Fable 5.2/5.1.
- **Regression tests** in `pi/tests/pi-sub-anthropic-cache.test.ts` send
  agent-loop requests through the real stream with a fake `fetch` and check
  the breakpoint layout, including that each request reads the previous one
  from cache through its last assistant turn. Reverting either half of the
  caching fix fails them. Run `bun test pi/tests` after touching `stream.ts`.

## Updating from upstream

<<<<<<< HEAD
Diff a new upstream release against 0.1.13, carry its changes over by hand, keep
=======
Diff a new upstream release against 0.1.13 (upstream commit 721a229), carry its changes over by hand, keep
>>>>>>> 5b4ff25 (pi-sub-anthropic: merge upstream 0.1.13 (Mythos 5.2/5.1))
the fixes above (or drop it if upstream fixed the same bug), and bump the version
at the top of this file. Restart pi afterwards; `/reload` doesn't re-import
providers.
