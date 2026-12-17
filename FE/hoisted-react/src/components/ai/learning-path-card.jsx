import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Sparkles, RotateCcw, Code2, PlayCircle, Rocket, ShoppingBag, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { api, apiMessage } from '@/lib/api';
import { Button } from '@/components/ui/button.jsx';
import { cn } from '@/lib/utils';

const KIND = {
  review:   { label: 'Ôn lại',    icon: RotateCcw,   cls: 'bg-warn/15 text-warn' },
  practice: { label: 'Luyện tập', icon: Code2,       cls: 'bg-danger/10 text-danger' },
  continue: { label: 'Học tiếp',  icon: PlayCircle,  cls: 'bg-accent/10 text-accent' },
  start:    { label: 'Bắt đầu',   icon: Rocket,      cls: 'bg-accent/10 text-accent' },
  course:   { label: 'Khóa mới',  icon: ShoppingBag, cls: 'bg-bg-3 text-ink-2' },
};

export const learningPathKey = ['ai', 'learning-path'];

/**
 * Lộ trình học gợi ý (trang "Khóa học của tôi"): dựng từ kết quả quiz / bài tập / tiến độ thật.
 * Mặc định là lộ trình theo luật (tức thì); bấm "AI phân tích" để AI sắp xếp lại và viết lý do (lưu cho lần sau).
 */
export function LearningPathCard() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: learningPathKey,
    queryFn: () => api.get('/api/ai/learning-path').then((r) => r.data),
    staleTime: 60_000,
  });
  const generate = useMutation({
    // AI có thể phải chuyển model khi quá tải → cho phép chờ lâu hơn mặc định 10 s của axios
    mutationFn: () => api.post('/api/ai/learning-path', null, { timeout: 120_000 }).then((r) => r.data),
    onSuccess: (res) => qc.setQueryData(learningPathKey, res),
    onError: (err) => toast.error(apiMessage(err, 'AI chưa phân tích được lúc này. Lộ trình bên dưới vẫn dùng được.')),
  });

  const steps = data?.steps ?? [];
  const isAi = data?.generatedBy === 'AI';

  return (
    <section className="card p-4 sm:p-5" aria-labelledby="lp-title">
      <div className="flex flex-wrap items-start gap-3 mb-3">
        <div className="min-w-[14rem] flex-1">
          <h2 id="lp-title" className="font-display font-semibold text-[16px] text-ink flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-accent" aria-hidden="true" /> Lộ trình gợi ý cho bạn
          </h2>
          <p className="text-[12px] text-ink-3 mt-0.5">
            {isAi
              ? 'AI sắp xếp dựa trên điểm quiz, bài tập code và tiến độ của bạn.'
              : 'Dựa trên điểm quiz, bài tập code và tiến độ của bạn.'}
            {data?.stale && ' Việc học hoặc danh mục khóa đã thay đổi từ lần AI phân tích trước.'}
          </p>
        </div>
        {steps.length > 0 && (
          <Button size="sm" variant={isAi ? 'ghost' : 'primary'} onClick={() => generate.mutate()} disabled={generate.isPending}>
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {generate.isPending ? 'AI đang phân tích…' : isAi ? 'Phân tích lại' : 'AI phân tích'}
          </Button>
        )}
      </div>

      {isLoading && (
        <div className="space-y-2" aria-hidden="true">
          {[1, 2, 3].map((i) => <div key={i} className="h-14 rounded bg-bg-2 animate-pulse motion-reduce:animate-none" />)}
        </div>
      )}
      {isError && (
        <p className="text-[13px] text-ink-2">
          Không tải được lộ trình.{' '}
          <button type="button" onClick={() => refetch()} className="text-accent font-semibold hover:underline">Thử lại</button>
        </p>
      )}

      {data && (
        <>
          {isAi && data.summary && (
            <p className="text-[14px] text-ink-2 leading-relaxed mb-3 border-l-2 border-accent pl-3">{data.summary}</p>
          )}
          {steps.length === 0 ? (
            <p className="text-[13px] text-ink-2">
              Bạn đã học xong các khóa đang có.{' '}
              <Link to="/courses" className="text-accent font-semibold hover:underline">Xem thêm khóa học</Link>
            </p>
          ) : (
            <ol className="space-y-2">
              {steps.map((s) => {
                const kind = KIND[s.kind] ?? KIND.course;
                const Icon = kind.icon;
                return (
                  <li key={s.id}>
                    <Link to={s.link}
                      className="group flex items-start gap-3 p-3 rounded border border-line hover:border-accent bg-bg hover:bg-bg-2 transition-colors">
                      <span className="font-mono text-[12px] font-semibold text-ink-3 tabular-nums w-4 pt-0.5 shrink-0">{s.order}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block leading-snug">
                          <span className={cn('inline-flex items-center gap-1 h-5 px-1.5 mr-2 align-[1px] rounded-sm font-mono text-[11px] font-semibold', kind.cls)}>
                            <Icon className="w-3 h-3" aria-hidden="true" /> {kind.label}
                          </span>
                          <span className="text-[14px] font-semibold text-ink text-pretty group-hover:text-accent transition-colors">{s.title}</span>
                        </span>
                        <span className="block text-[13px] text-ink-2 mt-1 leading-relaxed">{s.reason}</span>
                      </span>
                      <ArrowRight className="w-4 h-4 text-ink-3 group-hover:text-accent shrink-0 mt-0.5" aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
