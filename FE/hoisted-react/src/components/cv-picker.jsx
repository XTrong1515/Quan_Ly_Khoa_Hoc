import { useId, useRef, useState } from 'react';
import { Download, Eye, EyeOff, FileText, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button.jsx';
import { apiMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { CV_MAX_MB } from '@/lib/instructor-cv';

/**
 * Ô chọn file CV riêng: bấm hoặc kéo thả. `file` = file vừa chọn, chưa gửi; `saved` = tên file đã có trên máy chủ.
 * onDownload: mở file đã lưu; busy: chữ hiện khi đang tải lên / gỡ.
 */
export function CvPicker({ file, saved, savedNote = 'CV từ đơn trước', error, busy, onPick, onClear, onDownload }) {
  const input = useRef(null);
  const id = useId();
  const [over, setOver] = useState(false);
  const name = file?.name ?? saved;
  const take = (f) => { if (f && !busy) onPick(f); };

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[14px] font-medium text-ink">File CV <span className="font-normal text-ink-3">(không bắt buộc)</span></label>
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}
        className={cn('flex flex-wrap items-center gap-3 rounded-sm border border-dashed border-edge p-4 transition-colors focus-within:border-accent',
          over && 'border-accent bg-accent/5', error && 'border-danger')}
      >
        {/* Đặt lại value để chọn lại cùng một file vẫn có sự kiện change */}
        <input ref={input} id={id} type="file" accept="application/pdf,.pdf" className="sr-only" aria-describedby={`${id}-note`}
          onChange={(e) => { take(e.target.files[0]); e.target.value = ''; }} />
        {name ? (
          <>
            <FileText className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium text-ink">{name}</p>
              <p className="text-[12px] text-ink-3">{busy || (file ? `${Math.max(1, Math.round(file.size / 1024))} KB` : savedNote)}</p>
            </div>
            {onDownload && !file && <Button type="button" size="sm" variant="ghost" onClick={onDownload} disabled={Boolean(busy)}><Download className="h-3.5 w-3.5" aria-hidden="true" /> Tải xuống</Button>}
            <Button type="button" size="sm" variant="ghost" onClick={() => input.current.click()} disabled={Boolean(busy)}>Đổi file</Button>
            <button type="button" onClick={onClear} disabled={Boolean(busy)} aria-label="Bỏ CV" className="grid h-8 w-8 cursor-pointer place-items-center rounded-sm text-ink-3 hover:bg-bg-2 hover:text-ink">
              <X className="h-4 w-4" />
            </button>
          </>
        ) : (
          <>
            <p className="min-w-[180px] flex-1 text-[13px] text-ink-2">{busy || 'Đã có CV thiết kế sẵn? Kéo file PDF vào đây để người duyệt xem thêm.'}</p>
            <Button type="button" size="sm" variant="ghost" onClick={() => input.current.click()} disabled={Boolean(busy)}><Upload className="h-3.5 w-3.5" aria-hidden="true" /> Chọn file PDF</Button>
          </>
        )}
      </div>
      <p id={`${id}-note`} role={error ? 'alert' : undefined} className={cn('mt-1.5 text-[12px]', error ? 'text-danger' : 'text-ink-3')}>
        {error || `PDF, tối đa ${CV_MAX_MB} MB. Chỉ bạn và quản trị viên duyệt đơn xem được.`}
      </p>
    </div>
  );
}

/**
 * File CV đã nộp: xem ngay trong trang hoặc tải xuống. getUrl(view) → Promise<link ký sẵn>; link chỉ sống vài phút nên xin mới mỗi lần bấm.
 */
export function CvFileRow({ name, getUrl }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [viewUrl, setViewUrl] = useState(null);
  const frameId = useId();

  const request = async (view, use) => {
    setBusy(true);
    setError(null);
    try { use(await getUrl(view)); } catch (err) { setError(apiMessage(err, 'Chưa mở được CV. Thử lại sau giây lát.')); } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="overflow-hidden rounded border border-edge bg-bg-1">
        <div className="flex flex-wrap items-center gap-2 p-4">
          <FileText className="mr-1 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
          <div className="min-w-[140px] flex-1">
            <p className="truncate text-[14px] font-medium text-ink">{name}</p>
            <p className="text-[12px] text-ink-3">File CV riêng, PDF</p>
          </div>
          <Button type="button" size="sm" variant="ghost" disabled={busy} aria-expanded={Boolean(viewUrl)} aria-controls={viewUrl ? frameId : undefined}
            aria-label={`${viewUrl ? 'Ẩn' : 'Xem'} CV: ${name}`} onClick={() => (viewUrl ? setViewUrl(null) : request(true, setViewUrl))}>
            {viewUrl ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />} {viewUrl ? 'Ẩn' : 'Xem'}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={`Tải CV: ${name}`}
            onClick={() => request(false, (url) => window.location.assign(url))}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> Tải xuống
          </Button>
        </div>
        {viewUrl && (
          <iframe id={frameId} src={viewUrl} title={`CV: ${name}`} referrerPolicy="no-referrer"
            onLoad={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
            className="block h-[70dvh] w-full border-0 border-t border-edge bg-bg-2" />
        )}
      </div>
      {error && <p role="alert" className="mt-1.5 text-[12px] text-danger">{error}</p>}
    </div>
  );
}
