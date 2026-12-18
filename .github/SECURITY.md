# Security policy

Report suspected security vulnerabilities in WildBeast privately using one of the methods below.

## Reporting security issues

Please report security issues privately, never in a public issue, discussion, or Discord channel.

- **Preferred:** open the [Security tab](https://github.com/TheSharks/WildBeast/security) and choose **Report a vulnerability**. This creates a private advisory that only the maintainers can see.
- Alternatively, email us at `security@thesharks.xyz`.

We will review the report and send updates at least once every two weeks.

## Verifying releases

Container images are signed and carry build provenance. [Verifying an image](https://wildbeast.guide/self-hosting/running-in-production/#verifying-an-image) shows how to check one. The npm packages `@thesharks/analytics` and `@thesharks/tagscript` are published with provenance, which `npm audit signatures` verifies.

## Supported versions

We're interested in issues for the current major release, code in the default branch, and code in any active development branch.
