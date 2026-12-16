import { forwardRef } from 'react';
import { ArrowRight, Check, ChevronLeft, ChevronRight, CircleAlert, CircleCheck } from 'lucide-react';
import { Button } from '@/components/ui/button.jsx';

/**
 * Thanh cố định dưới cột bài học: trái = chuyển bài, giữa = bài này còn gì, phải = MỘT việc nên làm tiếp.
 * Mép trên là vạch đọc tài liệu (biến CSS --read do LessonDocument cập nhật, không render lại theo mỗi lần cuộn).
 * strong=false: phần đang mở chưa xong → nút để dạng viền, không giục người học bỏ dở.
 */
export const LessonNextBar = forwardRef(function LessonNextBar({
  position, total, prevLesson, nextLesson, onPrev, onNext, action, strong, busy, reading, onPrimary, onSide,
}, ref) {
  const { kind, hint, label, side, tone } = action;
  const pager = 'press grid h-11 w-11 place-items-center sm:h-9 sm:w-9 rounded-md border border-edge bg-bg-1 text-ink-2 hover:bg-bg-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <div ref={ref} role="region" aria-label="Việc tiếp theo"
      className="relative z-10 flex shrink-0 items-center gap-3 border-t border-edge bg-bg-1 px-3 py-2.5 max-sm:flex-wrap max-sm:gap-y-2 sm:gap-5 sm:px-5">
      {reading && (
        <span aria-hidden="true" className="absolute inset-x-0 -top-px h-0.5 origin-left bg-accent" style={{ transform: 'scaleX(var(--read, 0))' }} />
      )}
      <div className="flex shrink-0 items-center gap-1.5">
        <button type="button" className={pager} disabled={!prevLesson} onClick={onPrev}
          aria-label={prevLesson ? `Bài trước: ${prevLesson.title}` : 'Bài trước'} title={prevLesson ? `Bài trước: ${prevLesson.title}` : 'Đây là bài đầu tiên'}>
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <span className="hidden min-w-[3.25rem] text-center text-[13px] tabular-nums text-ink-3 sm:block">{position} / {total}</span>
        <button type="button" className={pager} disabled={!nextLesson} onClick={onNext}
          aria-label={nextLesson ? `Bài sau: ${nextLesson.title}` : 'Bài sau'} title={nextLesson ? `Bài sau: ${nextLesson.title}` : 'Đây là bài cuối cùng'}>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div aria-live="polite" className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 text-[13px] leading-snug text-ink-2 max-sm:order-first max-sm:basis-full sm:justify-end sm:text-right">
        <p className="min-w-0">
          {tone === 'done' && <CircleCheck className="mr-1.5 inline h-4 w-4 align-[-3px] text-success" aria-hidden="true" />}
          {tone === 'warn' && <CircleAlert className="mr-1.5 inline h-4 w-4 align-[-3px] text-warn" aria-hidden="true" />}
          {hint}
        </p>
        {side && (
          <button type="button" onClick={() => onSide(side)}
            className="font-medium text-accent underline decoration-accent/40 underline-offset-[3px] hover:decoration-accent max-sm:min-h-[44px]">
            {side.label}
          </button>
        )}
      </div>

      {kind !== 'wait' && (
        <Button variant={strong ? 'primary' : 'ghost'} onClick={onPrimary} disabled={busy} className="shrink-0 max-sm:ml-auto max-sm:h-11">
          {kind === 'complete' && <Check className="h-4 w-4" aria-hidden="true" />}
          {busy ? 'Đang lưu…' : label}
          {kind !== 'complete' && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
        </Button>
      )}
    </div>
  );
});
