/** Starts the browser download of a file and tells the caller its name and size. */
export interface Downloaded { filename: string; size: number }

export function saveBlob(blob: Blob, filename: string): Downloaded {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { filename, size: blob.size };
}
