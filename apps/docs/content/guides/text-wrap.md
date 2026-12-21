# Text wrap

Set a picture at the left or right of the column and the paragraphs after it run beside it, then use
the whole width again under it.

## In the studio

Select a picture in the page flow and choose **Wrap text**: **Picture on the left** or **Picture on
the right**. A picture without a width gets 150 points; change it with **Width**.

## In template JSON

```json
{
  "id": "photo",
  "t": "image",
  "source": { "kind": "asset", "assetId": "team" },
  "width": 160,
  "wrap": { "side": "left", "gap": 8 }
}
```

`gap` is the room between the picture and the text beside and under it, in points (default 8).
`width` is required.

## How it lays out

- The paragraphs and headings after the picture wrap beside it until its bottom. A table, list or
  other block stands under the picture.
- The picture and the lines beside it stay on one page. If they would not fit on any page together,
  the picture and the text stand one under another instead.
- Wrap works for blocks directly in a section's body, header or footer. Inside columns, tables,
  stacks or canvases the picture stands on its own line.
- A picture with a caption does not wrap yet.
- Word export puts the text under the picture and lists a warning.
