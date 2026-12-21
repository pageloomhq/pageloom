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
- Wrap works for blocks directly in a section's body, header or footer. Inside columns, tables or
  stacks the picture stands on its own line. On a canvas, use frames (below).
- A picture with a caption does not wrap yet.
- Word export puts the text under the picture and lists a warning.

## On a canvas

In design mode, select a picture or shape on a canvas and tick **Wrap text in other frames around
it**. Text in a paragraph or heading frame that it overlaps then flows around it: above, beside and
below. In template JSON, the canvas item takes `textWrap`:

```json
{ "frame": { "x": 0, "y": 60, "w": 130, "h": 90 }, "block": { "id": "photo", "t": "image", "source": { "kind": "asset", "assetId": "team" } }, "textWrap": { "gap": 8 } }
```

The item stands at the side where its centre is. Text wraps around one item per frame, and only when
it starts at the top of its frame and is not shrunk to fit.

## Linked frames

On a canvas, text that one frame cannot hold can continue in another frame. Add an empty paragraph
where the text should continue, select the frame with the text, and choose the empty frame under
**Text that does not fit continues in**. Link that frame to a third the same way to make a chain.
In template JSON, the canvas item takes `flowInto`, the ID of the next frame's block:

```json
{ "frame": { "x": 0, "y": 0, "w": 250, "h": 300 }, "block": { "id": "story", "t": "paragraph", "runs": [{ "text": "..." }] }, "flowInto": "story-2" },
{ "frame": { "x": 290, "y": 0, "w": 250, "h": 300 }, "block": { "id": "story-2", "t": "paragraph" } }
```

- The text is set again at each frame's width. The last frame holds the rest and runs on below if
  it needs to.
- Only a paragraph or heading continues, and only in a frame holding an empty paragraph. Two frames
  cannot continue in the same one, and a chain cannot come back round.
- Word export keeps the whole paragraph in the first frame.

## Vertical text

On a canvas, a frame holding a paragraph or heading can be set vertically: columns read top to
bottom, starting at the right. Select the frame and tick **Vertical text (columns from the right)**.
In template JSON, the item takes `writingMode`:

```json
{ "frame": { "x": 300, "y": 40, "w": 160, "h": 400 }, "block": { "id": "poem", "t": "paragraph", "runs": [{ "r": "text", "text": "吾輩は猫である。" }] }, "writingMode": "vertical-rl" }
```

- Han, kana and Hangul stand upright; Latin words and digits lie on their side. Brackets and the
  long vowel mark turn with the column, and the comma and full stop sit in the upper right.
- The text must fit in the frame: more columns than the frame is wide is an error.
- A vertical frame does not take part in linked frames.
