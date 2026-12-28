# Hangtag

A private phone app for resale: snap a photo or type a description, and it searches the web
for what the item is and what it's worth. Then it writes a post for eBay, Vinted, Poshmark
and others. It isn't connected to any marketplace and never posts by itself.

## Settings (Netlify → Project configuration → Environment variables)

| Name | Needed | What it does |
|---|---|---|
| `APP_PASSCODE` | Yes | The passcode to open the app. Use something long. Changing it signs every device out. |
| `HANGTAG_MODEL` | No | AI model. Default `claude-opus-5-6`. `claude-sonnet-5-6` has half the token price. |

The AI runs through Netlify's AI Gateway, so there is no API key to add. Each lookup uses
Netlify credits, and the app shows its approximate cost (about $0.49, or 88 credits,
in the first real lookup with the eight-search limit). The gateway only starts working after
the first production deploy.

## Working on it

    npm install
    npm run dev        # http://localhost:8888, passcode "preview", sample answers only
    npm test
    npm run typecheck

`lib/ai.mts` holds the instructions given to the AI. `lib/app.mts` is the server logic.
`public/` is the page. The design is in `docs/superpowers/specs/`.
