---
title: Commands
description: The slash commands WildBeast provides and how to use them.
sidebar:
  order: 1
---

Use WildBeast through Discord slash commands. Type `/` and pick a command
from the list. Command names and descriptions are localized, so Discord shows
them in your client's language when a translation exists.

![Two chat messages from WildBeast above a slash command being typed](~/assets/illustrations/chat-scene.svg)

:::note
WildBeast 9 is under active development. Screenshots below were captured
during v9 development and may lag the current UI, so trust the text where
the two differ.
:::

## Where commands work

Commands work in servers the bot is in and in a DM with the bot. You can
also add WildBeast to your own account: open the bot's profile, select
**Add App**, and choose your account instead of a server. Its commands
then follow you into group DMs, DMs with other people, and servers the bot
isn't in.

Three commands need more than that:

| Command | Where it works |
| --- | --- |
| [`/tag`](#tags) and **Save as tag** | Servers the bot is in |
| [`/serverinfo`](#serverinfo) | Servers the bot is in |
| [`/roleinfo`](#roleinfo) | Any server |

A server can turn off the **Use External Apps** permission for its
members. You can still run commands from your account there, but only you
see the replies.

## General

### /ping

Checks whether the bot responds and reports its latency. The reply is
ephemeral, which means only you can see it.

```
/ping
```

The bot first answers "Pong!", then edits the reply with two numbers: how long
the round trip to Discord took, and the websocket latency of the shard serving
your server. Use these measurements as a starting point when investigating slow
replies.

![The bot replying to /ping with how long the reply took and the websocket latency](~/assets/screenshots/ping.png)

### /info

Shows what the bot is running: guild count, uptime, shard and cluster,
version, and resource usage. Only you can see the reply.

### /invite

Gives you a button that adds the bot to your own server. If the bot is
marked private, it tells you who to ask instead. Only you can see the reply.

## Information

### /userinfo

Shows a user's ID, when they made their account, and whether they're a bot.
In a server it adds when they joined, their nickname, and their roles.

```
/userinfo user:@dougley
```

Leave `user` out to look at yourself.

### /avatar

Shows a user's avatar at full size, with a button that opens the image.
When they set a different avatar for the server you're in, you get both.

### /serverinfo

Shows the server's ID, owner, age, and its member, channel, role, emoji,
and boost counts.

### /roleinfo

Shows a role's ID, color, age, position, and whether it's shown separately,
mentionable, or managed by an integration.

```
/roleinfo role:@Moderators
```

## Reminders

### /remind set

Sends you a reminder after the time you give.

```
/remind set in:2h 30m about:Take the pizza out
```

`in` takes a length of time between one minute and one year. Combine units
freely: `90s`, `10m`, `2h 30m`, `3 days`, `1w 2d`, `6mo`.

The reminder arrives as a DM. If the bot can't DM you, it posts the
reminder with a mention in the channel where you set it, provided that
channel is in a server the bot is in. A reminder set anywhere else with
DMs closed is lost, so allow DMs from the bot if you rely on reminders
outside servers.

Reminders are checked every 15 seconds. You can have 10 waiting at a
time, and a premium subscription for your account raises that to 100.

### /remind list

Lists your waiting reminders and when each is due. Only you can see the
reply.

### /remind cancel

Cancels one of your reminders. Pick it from the list that appears while
you type.

## Fun

### /8ball

Returns a random magic 8-ball answer to your question.

### /advice

A random piece of life advice, courtesy of adviceslip.com.

### /cat and /dog

A random cat or dog picture with an animal fact attached. The refresh
button under the image fetches a new one.

### /coinflip

Flips a coin. Pass `times` to flip up to 100 at once and get the totals.

### /choose

Picks one of the options you list, separated by commas or `|`.

```
/choose options:pizza, sushi, tacos
```

### /rps

Plays a round of rock paper scissors against the bot.

### /trivia

Asks a multiple-choice question from the Open Trivia Database. You can
narrow it to a category and a difficulty. Anyone who can see the question
can answer it, and each person only sees their own result.

### /dice

Rolls the number of dice you choose, with a configurable number of sides.

```
/dice dice:2 sides:20
```

Both options are optional. By default, the command rolls one six-sided die.
You can roll up to 100 dice with up to 1,000 sides each.

### /inspire

Generates a motivational poster through inspirobot.me. Use the refresh
button to generate another.

### /booru

Searches imageboards, with tag autocompletion where the site supports it.

```
/booru e621 query:wolf
/booru rule34 query:...
/booru derpibooru query:pony
```

Use the arrow buttons to move through results, the shuffle button for a
random result, and the close button to dismiss the image. `rule34` (served
by rule34.paheal.net) and `derpibooru` only work in NSFW-marked channels
and in a DM with the bot. `e621` works anywhere. Outside those places it
switches to e926, the safe-rated mirror of the same site.

In a group DM, a DM with another person, or a server the bot isn't in,
the bot can't tell who is reading, so it treats the conversation as not
NSFW.

### /urbandictionary

Searches Urban Dictionary, with autocompletion while you type. Use the
arrow buttons to page through definitions and the shuffle button to jump
to a random one.
Definitions come from community submissions and may contain explicit language.

## Lookups

### /weather

Shows the current weather and a three-day forecast for a place, from
Open-Meteo.

```
/weather location:Amsterdam units:Metric
```

Without `units`, you get imperial units when your Discord language is
English (US) and metric otherwise.

### /wikipedia

Shows the summary of a Wikipedia article, with autocompletion while you
type. It searches the Wikipedia edition in your Discord language.

### /define

Looks up an English word and shows its pronunciation and up to three
meanings.

### /xkcd

Shows the latest xkcd comic, or the one whose number you pass. Use the
arrow buttons to move between comics and the shuffle button for a random
one.

### /anime

Looks up an anime on AniList and shows its format, year, status, episode
count, score, genres, and synopsis. Adult titles never show up.

### /pokemon

Looks up a Pokémon by name or National Pokédex number and shows its types,
abilities, size, and base stats. Hidden abilities are in italics.

```
/pokemon name:mr. mime
/pokemon name:25
```

## Tools

### /timestamp

Makes a timestamp that Discord shows to every reader in their own time
zone. The reply lists each display format next to the code to paste into
a message. Only you can see it.

```
/timestamp at time:18:30 date:2027-01-31 timezone:Europe/Amsterdam
/timestamp in duration:2h 30m
```

`time` uses a 24-hour clock. `date` defaults to today and `timezone` to
UTC.

### /color

Shows a color swatch with its hex, RGB, HSL, and decimal values. Pass a
hex code (`#1abc9c`, `abc`) or an RGB value (`26, 188, 156`), or leave
`color` out for a random one.

### /calc

Works out a math expression.

```
/calc expression:sqrt(2) ^ 2 + 10 % 3
```

It understands `+ - * / % ^`, parentheses, the constants `pi`, `e`, and
`tau`, and these functions: `abs`, `ceil`, `floor`, `round`, `sqrt`,
`cbrt`, `exp`, `ln`, `log`, `log2`, `sin`, `cos`, `tan`, `asin`, `acos`,
`atan`, `min`, and `max`. Angles are in radians.

## Tags

Tags are named snippets of text anyone can save and recall. Each server
has its own tags, so the commands only work in servers, not DMs. Tag
content can use [TagScript](/tagscript/overview/), so a tag can greet
whoever runs it, do math, or pick a random reply.

### /tag show

Renders a tag and posts the result in the channel.

```
/tag show name:hello args:world
```

The optional `args` field passes space-separated arguments to the tag,
readable through the [argument tags](/tagscript/tags/). Mentions in tag
output never ping anyone.

![The bot rendering the hello tag as "Hi, dougley!"](~/assets/screenshots/tag-show.png)

### /tag create

Saves a new tag. Names are unique within the server, up to 32 characters.

```
/tag create name:hello content:Hi, {usertag}!
```

![The tag create command composed in the Discord message box with name and content filled in](~/assets/screenshots/tag-create-compose.png)

![The bot confirming it created the hello tag](~/assets/screenshots/tag-create.png)

A server can hold up to 50 tags, and a premium subscription for the server
raises that to 500.

### Save as tag

Turns a message into a tag. Right-click the message (or long-press it on
mobile), choose **Apps**, then **Save as tag**. A form opens with the
message's text, where you name the tag and can edit the text before saving.

### /tag edit and /tag delete

Change or remove a tag. You must be its author or have the **Manage Server**
permission.

### /tag list

Lists tag names, up to 100 at a time. Pass a user to only show tags they
made. Promoted tags show as the slash command they answer to, like
`/hello`.

![The bot listing one tag, shown as the promoted command /hello](~/assets/screenshots/tag-list.png)

### /tag info

Shows who made a tag, how long its content is, and whether it has been
promoted to a command.

### /tag raw

Shows a tag's content as stored, without rendering the TagScript in it.
The reply stops after 1,900 characters. Only you can see the reply. Use it to copy a tag you want to build
on.

### /tag promote and /tag demote

Promoting a tag turns it into a slash command of its own in your server.
Instead of `/tag show name:hello`, members run `/hello`.

```
/tag promote name:hello description:Greet someone
```

![The tag promote command composed in the Discord message box with name and description filled in](~/assets/screenshots/tag-promote-compose.png)

![The bot confirming the hello tag now answers to /hello in this server](~/assets/screenshots/tag-promote.png)

The description is optional and shows up in Discord's command picker.
Promoted commands keep the optional `args` field, so arguments work the
same way they do with `/tag show`. `/tag demote` removes the command again
but keeps the tag.

![The Discord command picker showing /hello as a command of its own, with the description "Greet someone"](~/assets/screenshots/hello-picker.png)

Members now run the tag like any other command:

![The bot replying "Hi, dougley!" after a member used /hello](~/assets/screenshots/hello-run.png)

You need the **Manage Server** permission to promote or demote. Command
names follow Discord's rules: up to 32 characters, letters, numbers,
dashes, and underscores only, and they can't have the same name as one of
the bot's own commands. Tag names get lowercased on promotion. The bot
rejects a name Discord won't accept and tells you why.

A server can promote 2 tags, and a premium subscription for the server
raises that to 25. If the server's subscription lapses, existing commands
keep working, but nightly maintenance removes the newest promotions over the
cap once the bot has confirmed the change with Discord.

If Discord refuses to register the command (for example because the server
has reached Discord's own command limit), the reply tells you why. The bot
saves the request and retries it during nightly maintenance, so the
command appears once the problem is resolved.

## Commands don't show up?

- The bot must be invited with the `applications.commands` scope. Reinviting
  with the invite link from the [FAQ](/using/faq/) fixes a missing scope.
- `/tag` and `/serverinfo` only appear in servers the bot is in. See
  [Where commands work](#where-commands-work).
- `/flags` is an operator command. It exists only in servers the bot's
  operators configured for it, and only they can run it.
- If you host WildBeast yourself and no commands appear, see
  [troubleshooting](/self-hosting/troubleshooting/#slash-commands-dont-appear).
