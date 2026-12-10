---
'@thesharks/discord': minor
---

Added `WILDBEAST_HEALTH_PORT`, which makes the cluster manager serve `/livez` and `/readyz` for container health checks. The image sets it to `8081` and its `HEALTHCHECK` probes `/livez`.
