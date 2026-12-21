# Ruby

Ruby sets a reading or a short note in small type above a word, such as furigana over kanji or
pinyin over Chinese characters.

## In the studio

Select the word, choose **Ruby** in the format bar, type the text that goes above it and press
Enter. To change or remove it, put the caret beside the word and choose **Ruby** again.

## In template JSON

A ruby run has the word as `base` and the reading as `text`. Marks such as `bold`, `size` or `color`
style both.

```json
{ "id": "p", "t": "paragraph", "runs": [
  { "r": "ruby", "base": "東京", "text": "とうきょう" },
  { "r": "text", "text": "に住んでいます。" }
] }
```

## How it lays out

- The reading is half the size of the word and is centred above it. A line with ruby is taller to
  make room for it.
- The word and its reading are never broken across lines. A reading wider than its word widens
  the word's room.
- Characters the template's font lacks need a fallback font that has them, as for any text.
- Word export writes Word's own ruby. HTML import reads `<ruby>`, `<rt>` and `<rp>`.
