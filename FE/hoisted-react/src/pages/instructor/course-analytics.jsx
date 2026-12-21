import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Users, Activity, TrendingUp, GraduationCap, TrendingDown, HelpCircle, PauseCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { Button } from '@/components/ui/button.jsx';
import { cn } from '@/lib/utils';

const pct = (r) => (r === null || r === undefined ? '—' : `${Math.round(r * 100)}%`);

/**
 * Phân tích học tập của một khóa — dùng chung cho giảng viên (/instructor/courses/:id/analytics)
 * và admin (/admin/courses/:id/analytics). Số liệu chỉ tính học viên đã ghi danh.
 */
export default function CourseAnalyticsPage({ apiBase = '/api/instructor', backTo = '/instructor/courses' }) {
  const { id } = useParams();
  const { data, isLoading, isLoadingError: isError, refetch } = useQuery({
    queryKey: ['course-analytics', apiBase, id],
    queryFn: () => api.get(`${apiBase}/courses/${id}/analytics`).then((r) => r.data),
    ...LIVE,
    refetchInterval: 60_000, // nhiều phép đếm, số liệu đổi chậm
  });

  const ov = data?.overview;
  const cards = [
    { label: 'Học viên', value: ov?.students, icon: Users },
    { label: `Hoạt động ${data?.staleDays ?? 7} ngày`, value: ov?.active7d, icon: Activity },
    { label: 'Tiến độ trung bình', value: ov ? `${ov.avgProgress}%` : undefined, icon: TrendingUp },
    { label: 'Hoàn thành khóa', value: ov ? `${ov.completed} (${pct(ov.completionRate)})` : undefined, icon: GraduationCap },
  ];

  return (
    <div className="p-5 sm:p-8">
      <Link to={backTo} className="inline-flex items-center gap-1.5 min-h-6 text-[13px] text-ink-3 hover:text-ink mb-3">
        <ArrowLeft className="w-3.5 h-3.5" /> Danh sách khóa học
      </Link>
      <h1 className="display text-[28px] sm:text-[32px]">{data?.course.title ?? 'Phân tích học tập'}</h1>
      <p className="text-[13px] text-ink-3 mt-1 mb-6">Phân tích học tập của học viên đã ghi danh</p>

      {isError && (
        <div className="card p-8 text-center">
          <p className="text-sm text-ink-2 mb-4">Không tải được số liệu của khóa học. Kiểm tra kết nối rồi thử lại.</p>
          <Button variant="ghost" onClick={() => refetch()}>Thử lại</Button>
        </div>
      )}

      {!isError && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            {cards.map(({ label, value, icon: Icon }) => (
              <div key={label} className="card p-5">
                <div className="flex items-center gap-2 mb-2">
                  <Icon className="w-3.5 h-3.5 text-ink-3" aria-hidden="true" />
                  <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">{label}</p>
                </div>
                <p className="font-mono font-semibold tracking-tight text-[22px] text-ink leading-none tabular-nums">
                  {isLoading || value === undefined ? '…' : value}
                </p>
              </div>
            ))}
          </div>

          {data && data.overview.students === 0 && (
            <div className="card p-6 mb-6 text-[14px] text-ink-2">
              Khóa học chưa có học viên ghi danh — số liệu sẽ xuất hiện khi có người học.
            </div>
          )}

          {data && data.overview.students > 0 && (
            <>
              <div className="grid lg:grid-cols-3 gap-4 mb-6">
                <Insight icon={TrendingDown} title="Rơi rụng nhiều nhất">
                  {data.dropOff
                    ? <>Bài <b className="text-ink">{data.dropOff.title}</b>: ít hơn <b className="text-ink tabular-nums">{data.dropOff.drop}</b> người hoàn thành so với bài trước (“{data.dropOff.previousTitle}”).</>
                    : 'Chưa thấy điểm rơi rụng rõ rệt.'}
                </Insight>
                <Insight icon={PauseCircle} title={`Bài bị bỏ dở (≥ ${data.staleDays} ngày)`}>
                  {data.abandoned.length
                    ? <ul className="space-y-1">{data.abandoned.map((a) => (
                        <li key={a.lessonId}><b className="text-ink">{a.title}</b> — {a.abandoned}/{a.started} người</li>))}</ul>
                    : 'Không có bài nào bị bỏ dở.'}
                </Insight>
                <Insight icon={HelpCircle} title="Câu quiz khó nhất">
                  {data.hardQuestions[0]
                    ? <><b className="text-ink">{data.hardQuestions[0].question}</b> — sai {pct(data.hardQuestions[0].wrongRate)} lượt làm.</>
                    : 'Chưa có lượt làm quiz sai.'}
                </Insight>
              </div>

              <section className="card overflow-x-auto mb-6" aria-labelledby="funnel-title">
                <p id="funnel-title" className="px-5 pt-4 pb-3 font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">Tỷ lệ hoàn thành theo bài</p>
                <table className="w-full min-w-[760px] text-[13px]">
                  <thead>
                    <tr className="border-y border-line bg-bg-2">
                      {['Bài học', 'Hoàn thành', 'Đã bắt đầu', 'Bỏ dở', 'Quiz', 'Bài tập code'].map((h) => (
                        <th key={h} className="px-4 py-2 text-left font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.lessons.map((l, i) => (
                      <tr key={l.lessonId} className={cn(data.dropOff?.lessonId === l.lessonId && 'bg-danger/5')}>
                        <td className="px-4 py-2.5">
                          <span className="font-mono text-[11px] text-ink-3 mr-2 tabular-nums">{i + 1}</span>
                          <span className="text-ink">{l.title}</span>
                          {l.section && <span className="block font-mono text-[12px] text-ink-3 ml-5">{l.section}</span>}
                        </td>
                        <td className="px-4 py-2.5 w-[200px]">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 rounded-full bg-bg-3 overflow-hidden" aria-hidden="true">
                              <div className="h-full bg-accent" style={{ width: `${Math.round((l.completionRate ?? 0) * 100)}%` }} />
                            </div>
                            <span className="font-mono text-[12px] text-ink-2 tabular-nums w-[64px] text-right">{l.completed} · {pct(l.completionRate)}</span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[12px] text-ink-2 tabular-nums">{l.started}</td>
                        <td className={cn('px-4 py-2.5 font-mono text-[12px] tabular-nums', l.abandoned ? 'text-warn font-semibold' : 'text-ink-3')}>{l.abandoned || '—'}</td>
                        <td className="px-4 py-2.5 font-mono text-[12px] text-ink-2 tabular-nums">
                          {l.quiz ? (l.quiz.takers ? `${pct(l.quiz.passRate)} người đạt · điểm TB ${l.quiz.avgScore} (đạt ≥ ${l.quiz.passScore})` : 'chưa ai làm') : '—'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[12px] text-ink-2 tabular-nums">
                          {l.exercise ? (l.exercise.tried ? `${pct(l.exercise.solveRate)} của ${l.exercise.tried} người giải được${l.exercise.avgScore !== null ? ` · điểm TB ${l.exercise.avgScore}` : ''}` : 'chưa ai làm') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className="card overflow-x-auto" aria-labelledby="hard-title">
                <p id="hard-title" className="px-5 pt-4 pb-1 font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">Câu quiz hay sai</p>
                <p className="px-5 pb-3 text-[12px] text-ink-3">Phương án sai được chọn nhiều nhất cho thấy hiểu lầm phổ biến — cân nhắc giải thích thêm trong bài.</p>
                <table className="w-full min-w-[720px] text-[13px]">
                  <thead>
                    <tr className="border-y border-line bg-bg-2">
                      {['Câu hỏi', 'Bài', 'Sai', 'Phương án sai hay chọn'].map((h) => (
                        <th key={h} className="px-4 py-2 text-left font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.hardQuestions.length === 0 && (
                      <tr><td colSpan={4} className="px-4 py-6 text-center text-[12px] text-ink-3">Chưa có lượt làm quiz sai</td></tr>
                    )}
                    {data.hardQuestions.map((q) => (
                      <tr key={q.questionId}>
                        <td className="px-4 py-2.5 text-ink max-w-[360px]">{q.question}</td>
                        <td className="px-4 py-2.5 text-ink-2">{q.lessonTitle}</td>
                        <td className="px-4 py-2.5 font-mono text-[12px] text-danger tabular-nums whitespace-nowrap">{pct(q.wrongRate)} · {q.wrong}/{q.answered}</td>
                        <td className="px-4 py-2.5 font-mono text-[12px] text-ink-2">
                          {q.commonWrongAnswer ? `${q.commonWrongAnswer.text} (${q.commonWrongAnswer.count})` : 'bỏ trống / chọn thiếu'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Insight({ icon: Icon, title, children }) {
  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-2">
        <Icon className="w-3.5 h-3.5 text-ink-3" aria-hidden="true" />
        <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">{title}</p>
      </div>
      <div className="text-[13px] text-ink-2 leading-relaxed">{children}</div>
    </div>
  );
}
