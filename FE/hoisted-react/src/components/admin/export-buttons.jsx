import { useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';

const today = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

/**
 * Xuất báo cáo theo đúng bộ lọc đang xem: Excel (có định dạng, tổng, nhiều trang tính) hoặc CSV (dữ liệu thô).
 * name: phần giữa tên file, ví dụ "Don-hang" → LearningJS_Don-hang_2026-12-22.xlsx
 */
export function ExportButtons({ path, params, name }) {
  const [busy, setBusy] = useState(null);

  const run = async (format) => {
    setBusy(format);
    try {
      const { data } = await api.get(path, { params: { ...params, format }, responseType: 'blob', timeout: 60_000 });
      const url = URL.createObjectURL(data);
      const link = Object.assign(document.createElement('a'), { href: url, download: `LearningJS_${name}_${today()}.${format}` });
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(format === 'xlsx' ? 'Đã xuất file Excel' : 'Đã xuất file CSV');
    } catch {
      toast.error('Chưa xuất được báo cáo. Thử lại sau giây lát.');
    } finally {
      setBusy(null);
    }
  };

  const base = 'inline-flex items-center gap-1.5 h-9 px-3 text-[13px] text-ink-2 hover:bg-bg-2 hover:text-ink transition-colors disabled:opacity-60';
  return (
    <div className="inline-flex rounded-lg border border-edge divide-x divide-edge overflow-hidden" role="group" aria-label="Xuất báo cáo">
      <button type="button" className={base} disabled={Boolean(busy)} onClick={() => run('xlsx')}>
        <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> {busy === 'xlsx' ? 'Đang xuất…' : 'Xuất Excel'}
      </button>
      <button type="button" className={base} disabled={Boolean(busy)} onClick={() => run('csv')}
        aria-label="Xuất CSV" title="Dữ liệu thô, để nhập vào phần mềm khác">
        {busy === 'csv' ? 'Đang xuất…' : 'CSV'}
      </button>
    </div>
  );
}
