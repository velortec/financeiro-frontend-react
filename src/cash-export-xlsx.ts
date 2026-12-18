import writeExcelFile, { type CellObject, type SheetData } from 'write-excel-file/browser';
import type { CashCell, prepareCashExport } from './cash-export-model';

function cell(value: CashCell): CellObject | null {
  if (!value) return null;
  // Explicit String cells use shared strings; external text never becomes a Formula cell.
  return value.type === 'text'
    ? { value: value.value, type: String, format: '@' }
    : { value: value.value, type: Number, format: value.format };
}

function sheet(rows: CashCell[][], header: boolean): SheetData {
  return rows.map((row, index) => row.map(value => {
    const result = cell(value);
    return header && index === 0 && result && typeof result === 'object'
      ? { ...result, fontWeight: 'bold' as const, backgroundColor: '#E2E8F0' } : result;
  }));
}

export async function generateCashWorkbook(data: ReturnType<typeof prepareCashExport>): Promise<Blob> {
  return writeExcelFile([
    { sheet: 'Resumo', data: sheet(data.summary, false), columns: [{width: 32}, {width: 48}] },
    { sheet: 'Eventos', data: sheet(data.events, true), stickyRowsCount: 1,
      columns: [24, 20, 18, 18, 26, 22, 38, 42, 28, 38, 38, 38, 28, 38, 18, 24, 18, 18, 16, 18, 20].map(width => ({width})) },
  ]).toBlob();
}

export function downloadCashWorkbook(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
