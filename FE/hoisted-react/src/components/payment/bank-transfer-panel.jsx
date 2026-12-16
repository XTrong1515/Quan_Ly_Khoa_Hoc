import { useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Copy, Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { formatVND } from '@/lib/format';
import { cn } from '@/lib/utils';

async function copy(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`Đã sao chép ${label}`);
  } catch {
    toast.error('Trình duyệt không cho sao chép. Hãy chọn và chép tay.');
  }
}

/** Mã VietQR và thông tin chuyển khoản thẳng tới tài khoản giảng viên. */
export function BankTransferPanel({ transfer, payeeName, orderCode }) {
  const qrRef = useRef(null);
  const rows = [
    { label: 'Ngân hàng', value: transfer.bankName },
    { label: 'Chủ tài khoản', value: transfer.accountName },
    { label: 'Số tài khoản', value: transfer.accountNumber, copy: 'số tài khoản', mono: true },
    { label: 'Số tiền', value: formatVND(transfer.amount), raw: String(transfer.amount), copy: 'số tiền', mono: true },
    { label: 'Nội dung', value: transfer.content, copy: 'nội dung chuyển khoản', mono: true },
  ];

  const download = () => {
    const a = document.createElement('a');
    a.href = qrRef.current.toDataURL('image/png');
    a.download = `VietQR-${orderCode}.png`;
    a.click();
  };

  return (
    <section aria-labelledby="transfer-heading" className="card mb-5 p-5 sm:p-6">
      <h2 id="transfer-heading" className="font-display text-[16px] font-semibold text-ink">Chuyển khoản cho giảng viên {payeeName}</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
        Quét mã bằng ứng dụng ngân hàng, số tiền và nội dung được điền sẵn. Tiền vào thẳng tài khoản của giảng viên.
      </p>

      <div className="mt-5 flex flex-col items-center gap-6 sm:flex-row sm:items-start">
        <div className="shrink-0 text-center">
          {/* Nền trắng cố định: máy quét cần tương phản cao ở cả giao diện tối */}
          <div className="rounded-md border border-edge bg-white p-2">
            <QRCodeCanvas ref={qrRef} value={transfer.qr} size={600} level="M" marginSize={2} className="!h-[184px] !w-[184px]"
              role="img" aria-label={`Mã VietQR chuyển ${formatVND(transfer.amount)} tới ${transfer.accountName}`} />
          </div>
          <Button size="sm" variant="quiet" className="mt-2" onClick={download}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> Tải ảnh QR
          </Button>
        </div>

        <dl className="w-full min-w-0 flex-1 divide-y divide-line">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center gap-3 py-2 first:pt-0">
              <div className="min-w-0 flex-1">
                <dt className="text-[12px] text-ink-3">{r.label}</dt>
                <dd className={cn('break-words text-[14px] font-semibold text-ink', r.mono && 'font-mono tabular-nums')}>{r.value}</dd>
              </div>
              {r.copy && (
                <button type="button" onClick={() => copy(r.raw ?? r.value, r.copy)} aria-label={`Sao chép ${r.copy}`}
                  className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-sm border border-edge text-ink-2 transition-colors hover:bg-bg-2 hover:text-ink">
                  <Copy className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
        </dl>
      </div>
      <p className="mt-4 text-[12px] leading-relaxed text-ink-3">
        Giữ nguyên nội dung chuyển khoản để giảng viên nhận ra đơn của bạn. Khóa học mở sau khi giảng viên xác nhận đã nhận tiền.
      </p>
    </section>
  );
}
