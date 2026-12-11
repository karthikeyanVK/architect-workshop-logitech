import fs from "node:fs";
import path from "node:path";

/** Write a JSON report (pretty-printed). Creates parent dirs if needed. */
export function writeJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf-8");
}

function escapeCsvField(value: unknown): string {
  const str = String(value ?? "");
  // Quote fields that contain commas, double-quotes, or newlines
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/** Write a CSV report. `rows` is an array of objects; headers derived from first row's keys. */
export function writeCsv(
  filePath: string,
  rows: Record<string, unknown>[],
): void {
  if (rows.length === 0) {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(filePath, "", "utf-8");
    return;
  }

  const headers = Object.keys(rows[0]);
  const lines: string[] = [headers.map(escapeCsvField).join(",")];

  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvField(row[h])).join(","));
  }

  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, lines.join("\n") + "\n", "utf-8");
}
