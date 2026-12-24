import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import { financeTeamApi } from '../../lib/financeTeamApi.js';
import { toCsv } from './sheets.js';

const ROOT = 'finance-team';
export const useMeta = (enabled = true) => useQuery({ queryKey: [ROOT, 'meta'], queryFn: financeTeamApi.meta, enabled, retry: false });
export const useRecords = (kind, enabled = true) => useQuery({ queryKey: [ROOT, kind], queryFn: () => financeTeamApi.list(kind), enabled });
export const useRefresh = () => {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: [ROOT] });
};

// Runs one save at a time, keeps its error for the form and refreshes the lists.
export function useAction() {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (work) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (err) {
      setError(err);
      return false;
    } finally {
      await refresh();
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

export function downloadExcel(sheets, name) {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([s.header, ...s.rows]), s.name.slice(0, 31));
  XLSX.writeFile(wb, `${name}.xlsx`);
}
export function downloadCsv(tables, name) {
  // The leading byte-order mark makes Excel read the rupee sign correctly.
  const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff), toCsv(tables)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
// Prints only the .ft-print block, A4 landscape.
export function printTab() {
  const style = document.createElement('style');
  style.textContent = '@page { size: A4 landscape; margin: 10mm; }';
  document.head.appendChild(style);
  document.body.classList.add('ft-printing');
  const done = () => {
    document.body.classList.remove('ft-printing');
    style.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
export const sameName = (list, name) => list.find((x) => x.name.toLowerCase() === String(name ?? '').trim().toLowerCase());
