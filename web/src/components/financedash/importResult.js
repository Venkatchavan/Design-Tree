// Why the server did not add anything from a confirmed import ('' when it did).
export function rejected(result) {
  if (result?.added) return '';
  const row = result?.rows?.find((r) => r.message);
  return row?.message || 'Nothing was added. Check the values and try again.';
}
