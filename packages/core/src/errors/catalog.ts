// Stable, namespaced error codes (docs/design/contracts.md, section 7).
// Messages may change; codes never.

export type ValidationStage = 'template' | 'data' | 'expressions' | 'resources' | 'render';

export const ERROR_CODES = {
  'template.not_json': 'The template is not plain JSON data.',
  'template.version': 'The format version is not supported.',
  'template.schema': 'The template does not match the schema.',
  'template.depth': 'The template is nested too deeply.',
  'template.blocks': 'The template has too many blocks.',
  'template.string_length': 'A string is too long.',
  'template.key_length': 'A property name is too long.',
  'template.sample_data_size': 'The sample data is too large.',
  'template.block_type': 'The block type is not supported.',
  'template.lang': 'A language must be a BCP 47 tag, such as en or zh-Hant.',
  'template.format': 'A format cannot be used.',
  'engine.profile': 'The compatibility profile is not one this engine has.',
  'engine.too_old': 'The template needs a newer engine than this one.',
  'plugin.missing': 'The template uses a block type that this engine does not have.',
  'plugin.too_old': 'The template needs a newer version of a block type than this engine has.',
  'lint.duplicate_id': 'An ID is used more than once.',
  'lint.unknown_style': 'The named style does not exist.',
  'lint.unknown_font': 'The font is not listed in the template.',
  'lint.unknown_component': 'The component does not exist.',
  'lint.unknown_target': 'No block has the referenced ID.',
  'lint.unsafe_link': 'A link must be #blockId, https, http, mailto or tel.',
  'lint.image_alt': 'An image has no alternative text, so screen readers skip it.',
  'lint.footnote_place':
    'A footnote stands in the body of a section only, and never inside another.',
  'lint.expression': 'An expression cannot be read.',
  'lint.computed_name': 'A computed name must be a plain name, such as grandTotal.',
  'lint.shadowed_computed': 'An item would stand before this computed value; write $root.name.',
  'lint.format': 'A format does not have the settings it needs, or has others.',
  'lint.computed_cycle': 'Computed values use each other in a cycle.',
  'lint.computed_depth': 'Computed values use each other too deeply.',
  'lint.component_cycle': 'Components include each other in a cycle.',
  'lint.expanded_depth': 'Blocks are nested too deeply once components are expanded.',
  'lint.expanded_blocks': 'There are too many blocks once components are expanded.',
  'command.unknown_target': 'The command refers to something that does not exist.',
  'command.duplicate_id': 'The ID is already used.',
  'command.invalid_position': 'The command cannot act at this position.',
  'command.frame_required': 'A block placed on a canvas needs a frame.',
  'command.frame_not_allowed': 'Only a block placed on a canvas has a frame.',
  'command.invalid_value': 'The command value does not match the schema.',
  'command.invalid_range': 'The text offset or range is not valid.',
  'convert.pdfme_invalid': 'This is not a pdfme template.',
  'convert.pdfme_too_large': 'The pdfme template has too many pages or fields.',
  'convert.pdfme_base_pdf':
    'A template on an existing PDF needs that PDF and the size of each page.',
  'convert.pdfme_padding': 'Page padding is not kept.',
  'convert.pdfme_unnamed': 'A field without a name is left out, as pdfme does not draw it.',
  'convert.pdfme_renamed': 'The field name cannot be used as a data name and was changed.',
  'convert.pdfme_expression': 'The expression is too complex and stays as text.',
  'convert.pdfme_embedded': 'Embedded file content in a value is replaced by an asset reference.',
  'convert.pdfme_content': 'The field content cannot be used.',
  'convert.pdfme_color': 'The colour is not valid and is left out.',
  'convert.pdfme_opacity': 'Transparency is only kept for images.',
  'convert.pdfme_size': 'A negative size is set to zero.',
  'convert.pdfme_font': 'The font file has to be uploaded.',
  'convert.pdfme_vertical_align':
    'Vertical text alignment is not supported; text starts at the top.',
  'convert.pdfme_auto_size': 'Automatic font sizing is not supported.',
  'convert.pdfme_markdown': 'Markdown formatting stays as text.',
  'convert.pdfme_select': 'A select field becomes plain text; its options are kept as metadata.',
  'convert.pdfme_date_format': 'The date pattern is replaced by the locale date format.',
  'convert.pdfme_svg': 'SVG graphics become image assets.',
  'convert.pdfme_radius': 'Corner radius is not supported for shapes.',
  'convert.pdfme_barcode_style': 'Barcode colours are not kept.',
  'convert.pdfme_fixed_choice': 'A fixed check box or radio button becomes a form field.',
  'convert.pdfme_table_style':
    'Table borders, padding, cell colours, and header alignment and line height are not kept.',
  'convert.pdfme_table_header_color':
    'The light header text is darkened, as its background is not kept.',
  'convert.pdfme_table_size': 'The fixed table has too many cells and is left out.',
  'convert.pdfme_table_images': 'Image cells in tables stay as text.',
  'convert.pdfme_list_size': 'The fixed list has too many items and is left out.',
  'convert.pdfme_list_spacing': 'List marker and item spacing are not kept.',
  'convert.pdfme_list_levels': 'Levels of a list filled from data are not kept.',
  'convert.pdfme_unknown_type': 'The field type is unknown and becomes a placeholder block.',
  'data.required': 'A required value is missing.',
  'data.pattern': 'A value does not have the required form.',
  'data.type': 'A value does not have the expected type.',
  'expr.syntax': 'An expression cannot be read.',
  'expr.type': 'An expression uses a value of the wrong type.',
  'expr.limit': 'An expression, or a number in it, is too large to work out.',
  'expr.divide_by_zero': 'An expression divides by zero.',
  'data.too_long': 'A value is too long to show.',
  'resource.font_missing': 'A font is not available.',
  'resource.face_substituted': 'Another weight or style of a font is used.',
  'resource.font_invalid': 'A font file cannot be read.',
  'resource.font_forbidden': 'A font does not allow itself to be embedded.',
  'resource.font_preview_only':
    'A font allows embedding only for viewing and printing the document.',
  'resource.font_whole': 'A font may not be subset, so the document holds all of it.',
  'math.parse_error': 'A formula cannot be read.',
  'image.not_found': 'An image is not available.',
  'image.unsupported': 'This kind of image is not supported.',
  'image.corrupt': 'An image file is damaged and cannot be read.',
  'image.too_large': 'An image is, or the images together are, larger than allowed.',
  // The parser's own codes first; the engine reports a background's failure with the codes after them.
  'pdf.not_pdf': 'The file is not a PDF.',
  'pdf.damaged': 'The PDF is damaged and cannot be read.',
  'pdf.encrypted': 'The PDF is encrypted, which is not supported.',
  'pdf.limit': 'The PDF is larger or more complex than the parser allows.',
  'pdf.not_found': 'A background PDF is not available.',
  'pdf.corrupt': 'A background PDF is damaged and cannot be read.',
  'pdf.unsupported': 'This kind of PDF cannot be a background, such as one that is encrypted.',
  'pdf.too_large': 'A background PDF is, or the backgrounds together are, larger than allowed.',
  'pdf.no_page': 'A background names a page that the PDF does not have.',
  'render.generation_time': 'A date or time needs the generation time, which was not given.',
  'render.page_limit': 'The document has more pages than allowed.',
  'render.block_limit': 'The data makes more blocks than a document may have.',
  'render.item_limit': 'The data has more repeated items than a document may have.',
  'render.text_limit': 'The document shows more text than it may.',
  'render.unsupported': 'The engine cannot render this yet.',
  'render.text': 'The text cannot be set.',
  'render.symbol': 'The value cannot be shown as this code.',
  'render.symbol_limit': 'The document has more codes, or more in them, than it may encode.',
  'render.draw_limit': 'The document draws more lines and shapes than it may.',
  'render.link': 'A link does not have an address that can be written.',
  'render.block_too_tall': 'Part of a block is taller than a page.',
  'render.no_sections': 'Every section is left out by its condition, so no page is made.',
  'render.running_height': 'A header or footer changes its height between pages.',
  'html.unsupported': 'Part of the HTML is not supported and is left out.',
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export interface PageloomError {
  code: ErrorCode;
  message: string;
  path?: string;
  stage: ValidationStage;
  details?: Record<string, unknown>;
}

export function templateError(code: ErrorCode, path: string, message?: string): PageloomError {
  return { code, message: message ?? ERROR_CODES[code], path, stage: 'template' };
}
