# Admin table controls

The CRM inquiry table and staff account table now share compact, resizable table controls.

- Rows default to approximately 42 px high, with long messages truncated. Select a record to read the complete message in its detail panel.
- Drag the bottom-right handle of a row to expand it, or focus the handle and use Up/Down arrow keys.
- Drag a column header's right edge to resize it, or focus its handle and use Left/Right arrow keys.
- Drag the bottom-right corner of the table viewport to adjust the visible table area; scroll to see additional rows within it.
- Tables display 25 records per page. Previous/Next controls appear above the table when more records are available. Search and filters operate on the full dataset before pagination.
- Row and column sizes are local UI preferences and reset when the page reloads; no database migrations are needed.

Other admin views currently use cards and forms rather than HTML data tables, so their layouts are unchanged. No application data or API logic was modified.
