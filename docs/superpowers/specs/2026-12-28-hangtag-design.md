# Hangtag: "what is this and what's it worth?"

## Intent
A private phone app for a resale shop owner. Snap a photo or type a description; it
searches the web and returns what the item is, a resale range, and links to where the
numbers came from. Then, on request, it writes a post for eBay, Vinted, Poshmark, etc.

**Not goals:** connecting to any marketplace account, posting automatically, accounts for
other people. **Anti-goal:** a confident number with nothing behind it.

## Approaches considered
1. **AI reads the photo, then searches the web** (chosen by the owner). Best on marked or
   branded items; weaker on unmarked ones.
2. The same plus paid picture matching. Can be added later if unmarked items come up short.
3. Google Lens and no app. Free, but no value estimate and no saved items.

## Behaviour
- Up to 4 photos, a description, or both. Photos are shrunk on the phone before upload.
- Result: name, how sure and why, price range, whether prices are sold or asking, the
  reasoning, facts, things to check in hand, source links.
- Only links that really appeared in the search results are shown. No range without support.
- "Add a detail and search again" keeps the photos and earlier details.
- Make a post: eBay, Vinted, Poshmark, Mercari, Etsy, Depop, Facebook, or just ask in words.
  Titles are at most 80 characters. Unknown facts become things to fill in, never guesses.
- Lookups and posts are saved, newest first, and can be deleted.
- One passcode protects everything. With no passcode configured the app refuses to run.
- Each lookup shows its approximate AI cost.

## How it's made (builder's calls)
- Static page + Netlify Functions + Netlify Blobs. Netlify's AI Gateway supplies the AI
  credentials, so there is no separate AI account or key.
- Lookups run in a background function (they can exceed the 60-second limit), and the page
  polls. Posts are short and run directly.
- `HANGTAG_MODEL` can switch the AI model without a code change.
