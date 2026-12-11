---
'@thesharks/discord': minor
---

Buttons and replies now use grey icons drawn from Tabler Icons in place of Unicode emojis, and `/userinfo`, `/serverinfo`, and `/roleinfo` label each row with one. The bot uploads the icons to the application as emojis at boot and shows Unicode emojis until they exist. Set `features.tasks.emojiSync` to `false` to stop the uploads.

Cards follow one layout: IDs sit in a copyable footnote, the close button is grey, `/urbandictionary` and `/info` lose their accent colors, `/weather` separates the current conditions from the forecast, and `/invite` replies with a link button. The info cards show dates without the relative time so rows fit a phone, `/userinfo` keeps only the name beside the avatar, `/rps` names each move next to its icon, `/weather` writes `mph`, and `/urbandictionary` hides vote counts when the API reports none.

Translation strings are ICU messages, read by `i18next-icu`: placeholders take single braces (`{name}`), and plurals live in the string. `/tag list`, `/tag info`, and `/remind list` use them, so one tag reads "1 tag" in place of "1 tag(s)". Existing translations that use `{{name}}` need the new syntax.
