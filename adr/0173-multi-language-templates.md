# 0173. Templates in several languages

- Status: accepted
- Date: 2026-12-20

## Context

Build item 5.5 asks for multi-language templates; the feature backlog (#8) describes them as "fixed
template text translated per locale, chosen by a locale field in the payload". Customers who send the
same invoice or letter in several languages keep one template per language today, and every design
change has to be made in each copy. The model change must stay small, keep old templates valid and
leave the engine deterministic.

## Decision

- **Model (formatVersion 2, additive).** `language` is the BCP 47 tag of the template's own text.
  `translations` maps a language tag to a map from the ID of a paragraph or heading to the runs it
  shows in that language. `languageFrom` names a data path whose value picks the language. All three
  are optional; a template without them is unchanged.
- **Only paragraphs and headings.** They hold nearly all fixed text, also inside lists, tables,
  headers, footers and components. A translation replaces the block's runs whole, so it may have its
  own fields and marks. Pictures, alt text, key-value labels and canvas text boxes can follow later
  with the same map.
- **Choosing a language.** The request's `language` wins, then the value at `languageFrom`, then the
  template's own text. Tags match exactly (case aside), then by primary language (`pt` for `pt-BR`). A
  language the template lacks is not an error: its own text is used and the report warns
  `render.language_unavailable`. A block without a translation keeps its own text.
- **Core does the work before layout.** `translateTemplate(template, language)` in core returns the
  template as that language shows it; the engine calls it after checking the template, so layout,
  pagination and the display list see one plain template. The chosen language becomes the default
  `lang` (hyphenation, shaping) and the PDF's `/Lang` unless the host names one. `report.language`
  says which language was used.
- **Checks.** The linter refuses tags that are not BCP 47 (`lint.language`) and warns about a
  translation whose block is gone (`lint.unknown_translation`). At most 20 languages. Fields used only
  in translations count for the data schema, as the walker visits them.
- **API.** `language` on generate and the dry run (validated as a tag). Jobs and schedules pick each
  record's language through `languageFrom`; no job-level option yet.
- **Studio.** A Languages tab in the editor: the template's language, the data field, languages
  added or removed, and each paragraph's and heading's text per language as plain text with
  `{{path}}` fields (read by hand, no pattern). A page of the translation is drawn by the shared
  worker. Editing on the page stays in the template's own language.

## Consequences

- Formatting inside a translated text is lost when it is edited in the Languages tab (plain text);
  the JSON keeps marks if written by hand or by the API.
- Dates and money in fields still follow their format settings, not the chosen language.
- Moving fixed text out to a translation table (keys shared between templates) would be a new ADR.
