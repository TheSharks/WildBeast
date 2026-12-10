# WildBeast terminal dashboard

`@thesharks/tui` owns terminal rendering, keyboard interaction, bounded metric
history, and log capture. The Discord app owns fleet status and worker transport,
and `@thesharks/analytics` owns the OpenTelemetry reader. The UI uses Node's readline
and terminal APIs, with `string-width` for Unicode column measurement.

## Try it without a bot

From the repository root:

```sh
pnpm exec turbo run build --filter=@thesharks/tui
pnpm --filter @thesharks/tui demo
```

The demo uses clearly marked simulated data. It needs no Discord token,
Redis, database, or telemetry collector.

## Run with WildBeast

Build the Discord app, then run `pnpm --filter @thesharks/discord start` in an
interactive terminal. `WILDBEAST_TUI=auto` is the default. Use `off` for ordinary
logs or `on` to opt in even when `CI` is set. Piped output, non-TTY stdin, and
`TERM=dumb` always use ordinary logs. The cluster manager owns the dashboard.
`start:worker` always uses plain logs.

| Key | Action |
| --- | --- |
| `1`, `2`, `3` / `Tab` | Overview, metrics, logs |
| Arrows / `j`, `k` | Select a metric or scroll logs |
| `PageUp`, `PageDown` | Move ten rows |
| `Home`, `End` | First/last metric; oldest/live logs |
| `/` | Search metric names, meters, labels, or log text |
| `Enter`, `Esc` | Finish search, clear filter |
| `s` | Cycle metric source (manager or local shard) |
| `e` | Show only warnings/errors in the log view |
| `Space` | Pause/resume incoming display data |
| `?` | Help |
| `q` | Detach the dashboard; bot continues with plain logs |
| `Ctrl+C` | Graceful bot shutdown |

## Views

The overview has four rows. Each tile in the top row shows a current value, a
second figure and a trend. The smallest supported terminal, 51 columns, fits
two tiles and 141 columns fit all seven, in the order commands, gateway,
errors, guilds, queue, memory, CPU. Below the tiles, the shard table lists each local
shard with its status and latest figures, and adds columns as the terminal
widens. Top commands and gateway events rank by total since the worker started
and show the current rate where it fits. The health panel lists error
counters, and `▲` marks a counter that increased in the last 30 seconds.
Gateway events need 111 columns and health needs 73. The last row shows the
most recent logs.

The metrics view lists every series with its labels, source, value, rate and
a trend, and charts the selected series below the table. The logs view shows
the capture time and level of each line and highlights search matches. The
bot logger's own timestamp and level prefix is removed from each line because
the row already shows both.

## What the numbers mean

The local cumulative OpenTelemetry reader collects every two seconds, independently
of OTLP export. A collector is not required. It includes registered instruments
once they have emitted data, including runtime and queue metrics. Collection does
not change how often the underlying bot updates a gauge (some run every minute).
Only this manager and its shard workers are shown, not remote fleet members.

Counters show cumulative totals and per-second changes between samples, with
restart detection. Histograms show cumulative count, mean, minimum, and maximum.
Histogram trends follow the mean, and counter trends follow the rate. Trends
auto-scale and retain 60 samples. Histograms do not compute percentiles. Missing
values show `--`. Samples older than ten seconds are marked stale and excluded
from the overview totals. Departed workers are removed. Shared queue gauges use
the latest collected observation per queue name in the overview so shard workers
are not counted more than once.

The overview adds values across the manager and its shard workers, with three
exceptions. Gateway latency is the highest of the shards. Memory and CPU come
from the source that reports the most, because shard workers are threads of one
process and each reports the same resident memory and CPU time. Heap is the sum
of the workers' heaps. A counter has no series until it first increments, so the
overview shows `0` for an absent counter once any source has reported.

Each reader limits cardinality to 200 label sets per instrument and sends at most
2,000 series per snapshot. OpenTelemetry may emit an overflow series at its limit.
Partial collections and snapshot truncation are indicated in the footer. Logs
retain the last 1,000 lines, capped at 4,096 characters per line. Pause discards
incoming display samples and logs without pausing the bot or OTLP exporters.
Logs are filtered by text severity, with stderr treated as at least a warning.
The renderer strips terminal control sequences and clips Unicode text by display
width.

`q`, shutdown, and uncaught exceptions restore the cursor, terminal buffer, input
mode, and original output streams. The last 20 captured log lines are replayed on
detach. No dashboard key restarts shards or mutates bot configuration.
