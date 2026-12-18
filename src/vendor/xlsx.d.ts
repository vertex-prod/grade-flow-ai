declare module '*/xlsx.cjs' {
  const XLSX: {
    read(data: unknown, opts?: Record<string, unknown>): { SheetNames: string[]; Sheets: Record<string, unknown> };
    utils: {
      sheet_to_json(ws: unknown, opts?: Record<string, unknown>): unknown[][];
      decode_range(range: string): { s: { c: number; r: number }; e: { c: number; r: number } };
    };
  };
  export default XLSX;
}
