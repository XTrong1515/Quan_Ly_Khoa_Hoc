import { useEffect } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';

const POLL_MS = 15_000;

/**
 * Khung video khi bài có video nhưng học viên chưa xem được: video vừa tải lên đang mã hóa HLS
 * (học viên chỉ xem bản mã hóa — link MP4 nguyên file không cấp cho học viên) hoặc mã hóa lỗi.
 * Đang xử lý → tự hỏi lại mỗi 15 s để phát ngay khi xong.
 */
export function VideoProcessing({ status, onCheck }) {
  const failed = status === 'FAILED';

  useEffect(() => {
    if (failed || !onCheck) return undefined;
    const timer = setInterval(onCheck, POLL_MS);
    return () => clearInterval(timer);
  }, [failed, onCheck]);

  return (
    <div role="status" className="w-full h-full flex flex-col items-center justify-center gap-3 px-6 text-center">
      {failed
        ? <AlertTriangle className="w-8 h-8 text-white/40" aria-hidden="true" />
        : <Loader2 className="w-8 h-8 text-white/40 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
      <p className="text-[14px] text-white/80 max-w-sm leading-relaxed">
        {failed
          ? 'Video của bài này đang được giảng viên cập nhật. Bạn vẫn học được phần nội dung và bài tập bên dưới.'
          : 'Video vừa được cập nhật và đang xử lý — sẽ tự phát khi xong (thường vài phút). Trong lúc chờ, bạn có thể đọc nội dung bên dưới.'}
      </p>
    </div>
  );
}
