---
"@thesharks/discord": patch
"@thesharks/analytics": patch
"@thesharks/tagscript": patch
---

Keep search queries inside inline code in no-results replies and remove unused
Urban Dictionary interpolation. Normalize telemetry endpoints and TagScript fetch
hostnames with linear scans so long slash or dot sequences cannot cause excessive
regex backtracking.
