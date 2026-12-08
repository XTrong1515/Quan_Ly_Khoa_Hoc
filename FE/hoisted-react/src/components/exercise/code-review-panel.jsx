import { useState } from 'react';
import { Sparkles, CheckCircle2, AlertTriangle, XCircle, ThumbsUp, ThumbsDown, Lightbulb } from 'lucide-react';
import { toast } from 'sonner';
import { api, apiMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

const VERDICT = {
  correct:   { label: 'Đúng hết test',  icon: CheckCircle2,  cls: 'bg-success text-success-ink' },
  partial:   { label: 'Đúng một phần',  icon: AlertTriangle, cls: 'bg-warn text-pop-ink' },
  incorrect: { label: 'Chưa đúng',      icon: XCircle,       cls: 'bg-danger text-danger-ink' },
};
const SEVERITY = {
  error:   { label: 'Lỗi',      cls: 'text-danger' },
  warning: { label: 'Lưu ý',    cls: 'text-warn' },
  style:   { label: 'Cách viết', cls: 'text-ink-3' },
};

/** Nhận xét của AI cho code bài tập (kết luận đúng / sai lấy từ test thật, AI chỉ giải thích). */
export function CodeReviewPanel({ lessonId, data }) {
  const [helpful, setHelpful] = useState(null);
  const verdict = VERDICT[data.verdict] ?? VERDICT.incorrect;
  const VerdictIcon = verdict.icon;
  const { review } = data;

  const rate = async (value) => {
    const next = helpful === value ? null : value;
    setHelpful(next);
    try {
      await api.put(`/api/lessons/${lessonId}/exercise/reviews/${data.reviewId}/feedback`, { value: next });
    } catch (err) {
      setHelpful(helpful);
      toast.error(apiMessage(err, 'Chưa lưu được đánh giá.'));
    }
  };

  return (
    <div className="mb-3 rounded border border-edge bg-bg-1 p-3">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-3 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" /> AI nhận xét
        </span>
        <span className={cn('inline-flex items-center gap-1 h-5 px-1.5 rounded-sm border border-edge font-mono text-[10.5px] font-semibold', verdict.cls)}>
          <VerdictIcon className="w-3 h-3" aria-hidden="true" /> {verdict.label} · {data.result.passed}/{data.result.total}
        </span>
      </div>

      <p className="text-[13px] text-ink leading-relaxed">{review.summary}</p>

      {review.strengths?.length > 0 && (
        <ul className="mt-2 space-y-1">
          {review.strengths.map((s) => (
            <li key={s} className="flex gap-1.5 text-[12.5px] text-ink-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" aria-hidden="true" /> {s}
            </li>
          ))}
        </ul>
      )}

      {review.issues?.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {review.issues.map((i, idx) => {
            const sev = SEVERITY[i.severity] ?? SEVERITY.warning;
            return (
              <li key={idx} className="text-[12.5px] text-ink-2 leading-relaxed">
                <span className={cn('font-mono text-[11px] font-semibold mr-1.5', sev.cls)}>
                  {sev.label}{i.line ? ` · dòng ${i.line}` : ''}
                </span>
                {i.message}
              </li>
            );
          })}
        </ul>
      )}

      {review.nextStep && (
        <p className="mt-2 flex gap-1.5 text-[12.5px] text-ink">
          <Lightbulb className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
          <span><span className="font-semibold">Bước tiếp theo:</span> {review.nextStep}</span>
        </p>
      )}

      {data.blocked && (
        <p className="mt-2 text-[11.5px] text-ink-3">Nhận xét của AI có chứa lời giải nên đã được thay bằng nhận xét từ kết quả test.</p>
      )}

      <div className="mt-2 flex items-center gap-1 text-[11.5px] text-ink-3">
        <span className="mr-1">Nhận xét có hữu ích?</span>
        <button type="button" onClick={() => rate(1)} aria-pressed={helpful === 1} title="Hữu ích"
          className={cn('p-1 rounded hover:bg-bg-2', helpful === 1 ? 'text-accent' : 'text-ink-3')}>
          <ThumbsUp className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={() => rate(-1)} aria-pressed={helpful === -1} title="Chưa hữu ích"
          className={cn('p-1 rounded hover:bg-bg-2', helpful === -1 ? 'text-danger' : 'text-ink-3')}>
          <ThumbsDown className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
