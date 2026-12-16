import { CircleCheck } from 'lucide-react';
import { firstGap } from '@/lib/use-watch-progress.js';

/**
 * Dải dưới video: đoạn nào đã xem (tô màu), đoạn nào bỏ qua (để trống), đã đủ mức tối thiểu chưa.
 * Có đoạn bị tua qua thì cho quay lại đúng đoạn đó.
 */
export function WatchMeter({ watch, onSeek }) {
  if (!watch?.required) return null;
  const { ranges, videoSeconds, percent, requiredPercent, met } = watch;
  const gap = met ? null : firstGap(ranges);
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2" data-watch-meter>
      <div role="progressbar" aria-label="Phần video đã xem" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
        className="relative h-1.5 min-w-[140px] flex-1 overflow-hidden rounded-full bg-ink/15">
        {ranges.map(([a, b]) => (
          <span key={a} className={met ? 'absolute inset-y-0 bg-success' : 'absolute inset-y-0 bg-accent'}
            style={{ left: `${(a / videoSeconds) * 100}%`, width: `${((b - a) / videoSeconds) * 100}%` }} />
        ))}
      </div>
      <p className="text-[13px] tabular-nums text-ink-2">
        {met
          ? <><CircleCheck className="mr-1.5 inline h-4 w-4 align-[-3px] text-success" aria-hidden="true" />Đã xem {percent}% video</>
          : <>Đã xem {percent}%, cần {requiredPercent}% để hoàn thành bài</>}
      </p>
      {gap && (
        <button type="button" onClick={() => onSeek(gap[0])}
          className="text-[13px] font-medium text-accent underline decoration-accent/40 underline-offset-[3px] hover:decoration-accent max-sm:min-h-[44px]">
          Xem lại đoạn đã tua qua
        </button>
      )}
    </div>
  );
}
