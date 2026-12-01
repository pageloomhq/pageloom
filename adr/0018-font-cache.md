# 0018. Parsed font cache

- Status: proposed
- Date: 2026-12-01

## Context

`docs/design/engine.md` asks for fonts to be parsed once per worker. Each render parsed its fonts anew.
Measured, loading a font took 0.2 to 0.7 ms and shaping the first line with a newly loaded one up to 5 ms more,
mostly for Devanagari; the SHA-256 of the same files took 1.2 to 5.6 ms. A cache that hashed every file on
every render would make Latin text slower.

## Decision

`contracts.md` is updated to match.

- Whoever runs the engine creates a `FontCache` (`createFontCache({ limit })`) and passes it as
  `fontCache`. Without one, nothing is kept. There is no cache hidden in the engine.
- It holds parsed fonts up to a limit in bytes of font files and drops the least recently used.
- A font is known by the length and SHA-256 of its file. A provider may give the hash as `FontData.sha256`, in
  64 lowercase hex characters; the in-memory provider does. Otherwise, or if it has another form, the cache
  works it out once for each bytes object.
- Font bytes must not be changed after a provider hands them over.
- After parsing, the engine and the cache wait one turn of the event loop, without which the memory of fonts
  no longer used is never freed.

## Measured

Three fonts and one line in each, for 200 documents, on the development machine under some load:

| | ms per document |
|---|---|
| No cache | 5.2 |
| Cache, hash given | 1.0 |
| Cache, new bytes each time and no hash | 6.6 |

## Consequences

- A provider is trusted for its hashes. A wrong or stale one gives, to every document sharing the cache, the
  glyphs and coverage of another file while this file is embedded and checked for permission: such a PDF can
  be unreadable. Only a different length is noticed.
- A host that gives no hash and new bytes each time is slower with a cache than without, and should not use
  one.
- The limit counts file sizes, not what HarfBuzz keeps for a font.
- Dropped fonts are freed when the JavaScript runtime collects them, which it does late, as it does not see
  how large they are. Over 8,000 distinct fonts through a four-font cache, memory rose from 213 to 778 MB and
  was still rising; with a collection forced every 100 fonts it stayed near 131 MB. A worker that sees many
  different fonts must watch its memory (item 3.3).
- HarfBuzz also keeps every distinct language tag it is given for the life of the process. Tags are limited
  to 35 characters, their number is not.
- Shaped text is not cached (item 1.2).

## Alternatives considered

- **Hash worked out by the cache only:** no gain for hosts that fetch fresh bytes.
- **A key made of the font's ID:** two files under one ID would be confused.
- **One cache for the process:** hidden state with a size nobody chose.
