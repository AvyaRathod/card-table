# A cafe's look

`setTheme(theme | null, logoUrl)` puts a cafe's look on the whole app and remembers it on the phone; `null` goes back to Card Table's own and forgets it. `ThemeBoot` puts the remembered one on before the first paint. `ThemePreview` shows a look in its own small phones and touches nothing around it.

With no cafe there is no `data-cafe` on `<html>`, no `--t-*` variable, and today's stylesheets apply untouched, light and dark.

## For new screens: use these, never a colour

| For | Variable |
|---|---|
| Page background | `--felt` (`main.home` already has it) |
| Sheet, popup | `--felt-2`, `--felt-3` |
| Panel, row | `--panel`; stronger, or a quiet button: `--panel-2` |
| Words, quieter words | `--ink`, `--muted` |
| Border | `--line` |
| Main button | class `primary` or `btn primary-btn`; by hand: `var(--button, var(--accent))` with `var(--button-ink, var(--accent-ink))` |
| Highlight, link, selected | `--accent`, with `--accent-ink` on it |
| Good, bad | `--good`, `--danger` (white words on it) |
| A see-through layer under words | `rgba(var(--shade), 0.2)` |
| A see-through layer that must show against the background | `rgba(var(--tint), 0.2)` |
| Heading font | `font-family: var(--head)` |

Inside `.bt` (home, join, `/c`, `/t`) use its own set: `--b-bg` page, `--b-card` panel, `--b-tx` / `--b-mu` words, `--b-bd` border, `--b-chip` quiet button, `--b-lime` / `--b-onlime` accent and its ink, `--b-font`; main button `bt-pri`.

Never use `--t-*` outside `theme.css`: they don't exist without a cafe.

## What follows a cafe, and what doesn't

| Follows the theme | Fixed artwork |
|---|---|
| Page, panels, sheets, words, borders | Card faces, suit colours, the colour deck's faces |
| Main buttons, highlights, links | Board pieces and boards (Four in a Row, Sea Battle, Land Grab, Housie, Same Same, Who) |
| The card table, its bars and glow | Truth or Dare's table and bottle, Bluff's wooden rail and dark bar |
| Card backs | Game pictures and the tile colours behind them, players' round pictures |
| Heading font, corners | Role colours, truth / dare / have / haven't, warnings, right and wrong, shadows and dimming |

Party, quiz, bluff and stage games follow only if the cafe chose `gameColours: 'cafe'`. Their setup, lobby and sheets always follow.

A new colour written straight into a stylesheet fails `colours.test.ts`. Use a variable; if it really is artwork, add its line to `artwork.txt` (the test prints it).

## How it works

`deriveTheme` (`theme.ts`) is the only place shades are worked out. `theme.css` points the app's variables at them, once for the page and once for the card table. It is loaded last and is stronger than the game skins, which set the same variables on `<body>`.
