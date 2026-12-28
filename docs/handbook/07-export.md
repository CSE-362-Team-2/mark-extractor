# 7. Spreadsheet export

[Handbook](README.md) · Previous: [Review and concurrency](06-review-and-concurrency.md) · Next: [Extractor: the service](08-extractor-service.md)

## The idea

The user chooses columns, renames and orders them, corrects cells, and sees exactly the table that will be downloaded. This design is called a **plan**:

```json
{
  "version": 3,
  "columns": [
    { "id": "roll", "name": "Student ID", "kind": "text", "source": "roll", "regions": {} },
    { "id": "source-2", "name": "Name", "kind": "text", "source": "region",
      "regions": { "1": [0.27, 0.14, 0.55, 0.51] } },
    { "id": "marks", "name": "Score", "kind": "number", "source": "mark", "regions": {} }
  ],
  "overrides": { "p1-r1": { "marks": "32.5", "source-2": "Amina Example" } }
}
```

- `source` says where values come from: the reviewed roll, the reviewed mark, or a region of the page.
- `kind` decides whether Excel gets text or a number.
- `regions` has one box per page.

| Endpoint | Saves? | Purpose |
| :-- | :-- | :-- |
| `GET /columns` | No | Available columns, saved overrides and the first preview |
| `POST /columns/preview` | No | Shows the plan as a table |
| `PUT /columns` | Yes | Saves the plan |
| `GET /export/:format?version=` | No | Builds the file |

**Why is the preview a POST if it changes nothing?** The plan is too large and structured for a URL, and GET requests should not have a body.

## Checking a plan

`parsePlan` in [`exportPlan.ts`](../../server/src/utils/exportPlan.ts) accepts 1 to 32 columns with unique ids and headings (ignoring case), at most one roll and one mark column, regions inside existing pages, and overrides only for selected columns.

[`server/src/utils/exportPlan.ts`](../../server/src/utils/exportPlan.ts)

```ts
const columns = choices.map((choice) => parseColumn(choice, pages));
const ids = new Set(columns.map((column) => column.id));
const names = new Set(columns.map((column) => column.name.toLowerCase()));
const builtins = columns.filter((c) => c.source !== "region").map((c) => c.source);
if (
  ids.size !== columns.length ||
  names.size !== columns.length ||
  new Set(builtins).size !== builtins.length
) {
  throw new HttpError(
    400,
    456,
    "Use unique IDs and headings and select each built-in column once",
  );
}
```

A `Set` stores each value once. If it is smaller than the list, there was a duplicate.

Edits are collected in `Object.create(null)`, an object without a prototype. Its keys come from the request, and a key such as `__proto__` would have a special meaning on a normal object.

## Where an edit goes

[`server/src/utils/exportPlan.ts`](../../server/src/utils/exportPlan.ts)

```ts
export function applyExportPlan(records: MarkRecord[], plan: ExportPlan) {
  const rows = records.map((row) => ({ ...row }));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const overrides: ExportOverrides = Object.create(null);
  for (const [rowId, edits] of Object.entries(plan.overrides)) {
    const row = byId.get(rowId);
    if (!row) throw new HttpError(400, 458, "This row no longer exists. Reload the preview");
    for (const { id, source } of plan.columns) {
      if (!Object.hasOwn(edits, id)) continue;
      const value = edits[id].trim();
      if (source === "region") {
        (overrides[rowId] ??= Object.create(null))[id] = value;
      } else if (row[source] !== value) {
        row[source] = value;
        row.reviewed = true;
      }
    }
  }
  return { records: rows, columns: plan.columns, overrides };
}
```

| Edited cell | Stored in | Why |
| :-- | :-- | :-- |
| Roll or mark | The record itself, marked as reviewed | It is the same fact as in the review. Two different marks for one student would be a disaster |
| Any other column | `export_overrides` | It exists only in the export. The original reading stays available |

It is a **pure function**: it works on copies and touches neither the database nor the network. That lets the preview and the save use the same code, so they cannot disagree. Afterwards `/validate` runs, because a changed roll can create a duplicate.

## Saving

[`server/src/controllers/columnController.ts`](../../server/src/controllers/columnController.ts)

```ts
export const saveColumns = async (c: ColumnContext) => {
  const { document, table } = await readPlan(c);
  // Direct PUT clients may skip preview. Reject any layout that the
  // extractor cannot render (including Unicode-equivalent headings).
  await extract(extractorClient.buildTable(table));
  const { id, user_id, version } = document;
  const saved = await DocumentModel.mutate(id, user_id, version, async (client) => {
    await ExportModel.saveLayout(client, id, table.columns, table.overrides);
    await RecordModel.replaceAll(client, id, table.records);
  });
  return c.json({ document: saved });
};
```

The plan is built into a table once before saving, and the result is not used. It proves that this layout can be exported, so an unusable layout is never stored. The rest is the same `mutate` as in [chapter 6](06-review-and-concurrency.md).

## Reading a consistent state

Building a table needs the document, its pages and its rows: three queries. Someone could save between them, and we would mix old columns with new rows.

[`server/src/controllers/columnController.ts`](../../server/src/controllers/columnController.ts)

```ts
async function snapshot(c: ColumnContext, version?: number) {
  const document = await owned(c, version);
  const [pages, records] = await Promise.all([
    DocumentModel.getPageData(document.id),
    DocumentModel.getRecords(document.id),
  ]);
  await owned(c, document.version);
  return {
    document,
    table: {
      pages,
      records,
      columns: document.export_columns,
      overrides: document.export_overrides,
    },
  };
}
```

The version is checked **again after reading**. If it is unchanged, nothing changed in between, because every edit increases it. A single `REPEATABLE READ` transaction would also work. The second check is simple and reuses code we already have.

## Downloading

[`server/src/controllers/columnController.ts`](../../server/src/controllers/columnController.ts)

```ts
export const download = async (c: ColumnContext) => {
  const format = c.req.param("format");
  if (format !== "xlsx" && format !== "csv") {
    throw new HttpError(400, 461, "Choose xlsx or csv");
  }
  const version = parseVersion(Number(c.req.query("version")));
  const { document, table } = await snapshot(c, version);
  const result = await extract(extractorClient.buildTable(table));
  const filename = parse(document.filename).name + ".results." + format;
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (s) => "%" + s.charCodeAt(0).toString(16).toUpperCase(),
  );
  const excel = format === "xlsx";
  const body = excel ? new Uint8Array(await xlsx(result, document)) : csv(result);
  await owned(c, version);
  return c.body(body, 200, {
    "Cache-Control": "private, no-store",
    "Content-Type": excel
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename*=UTF-8''${encoded}`,
  });
};
```

- **`version` is required.** The download is exactly the state the user saved and previewed. If another tab changed it, the answer is 409 instead of a surprising file.
- **`Content-Disposition`** makes the browser download the file and suggests a name. Headers are limited to basic characters, so `filename*=UTF-8''…` carries Bengali names in percent encoding.
- **`no-store`** keeps student data out of caches.

## Excel

An `.xlsx` file is a ZIP archive of XML files. ExcelJS writes them.

[`server/src/utils/spreadsheet.ts`](../../server/src/utils/spreadsheet.ts)

```ts
// ExcelJS treats plain strings as literals, including strings starting with '='.
// Only convert decimal numbers, keeping absent codes and fractions as entered.
function numericCell(value: string) {
  const text = value
    .trim()
    .replaceAll("−", "-")
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));
  const number = Number(text);
  return /^-?\d+(\.\d+)?$/.test(text) && Number.isFinite(number) ? number : value;
}
```

| Requirement | How |
| :-- | :-- |
| `007` stays `007` | Text columns are written as strings with the format `@` |
| Marks can be summed | Number columns contain real numbers |
| `AB` or `12/15` in a number column | Stays text, exactly as entered |
| A blank stays blank | `null`, not 0. A zero would change averages |
| Easy to use | Styled header, frozen first row, filter |
| Traceable | A second sheet, `Source and review`, lists page, status, issues, method, exported values and original readings |

## CSV

[`server/src/utils/spreadsheet.ts`](../../server/src/utils/spreadsheet.ts)

```ts
const csvCell = (value: string): string => {
  const text = /^[=+@\t\r-]/.test(value) ? "'" + value : value;
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
};

export function csv({ columns, rows }: TableResult): string {
  const lines = [columns.map(({ name }) => csvCell(name)).join(",")];
  for (const row of rows) {
    lines.push(columns.map(({ id }) => csvCell(row.values[id])).join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
```

- A value with a comma, quote or line break is put in quotes, and quotes inside are doubled (the usual CSV rule, RFC 4180).
- `\uFEFF` at the start is the **byte order mark**. Without it, Excel may show Bengali names as unreadable characters.
- CSV has no types. If you open one directly, Excel may turn `007` into 7. That is why Excel is the main format.

## Formula injection

A cell that starts with `=`, `+`, `-` or `@` can run as a formula when a spreadsheet opens it. A marksheet or a heading might contain `=HYPERLINK("http://evil…")`.

- **Excel file:** ExcelJS writes a string as a string. It never becomes a formula.
- **CSV:** there are no types, so we put an apostrophe in front. The side effect is that a negative number becomes `'-5`. Negative marks are flagged as an issue anyway.

We tested the heading `=Score` and the cell `=1+1`: the workbook contained no formulas.
