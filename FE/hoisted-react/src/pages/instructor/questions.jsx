import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { AdminPageHeader } from '@/components/admin/page-header.jsx';
import { DiscussionThread, THREAD_REFRESH_MS, useThreadActions } from '@/components/lesson/discussion-thread.jsx';
import { Button } from '@/components/ui/button.jsx';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useAuth } from '@/store/auth';

const TABS = [
  { v: 'open', l: 'Chờ trả lời', empty: 'Không còn câu hỏi nào chờ bạn trả lời.' },
  { v: 'answered', l: 'Đã trả lời', empty: 'Chưa có câu nào đã trả lời mà chưa chốt.' },
  { v: 'resolved', l: 'Đã giải đáp', empty: 'Chưa có câu hỏi nào được đánh dấu đã giải đáp.' },
];

export default function InstructorQuestionsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const threadId = Number(params.get('thread')) || null; // mở từ thông báo: chỉ hiện đúng câu đó
  const [status, setStatus] = useState('open');
  const [courseId, setCourseId] = useState('');
  const [page, setPage] = useState(1);

  const query = threadId ? { thread: threadId } : { status, page, courseId: courseId || undefined };
  const { data, isLoading, isError, refetch, isPlaceholderData } = useQuery({
    queryKey: ['instructor-questions', query],
    queryFn: () => api.get('/api/instructor/questions', { params: query }).then((r) => r.data),
    placeholderData: keepPreviousData,
    refetchInterval: THREAD_REFRESH_MS,
  });
  const { data: coursesData } = useQuery({
    queryKey: ['instructor-courses', { search: '', status: '' }],
    queryFn: () => api.get('/api/instructor/courses').then((r) => r.data),
    staleTime: 30_000,
  });

  const actions = useThreadActions(() => {
    qc.invalidateQueries({ queryKey: ['instructor-questions'] });
    qc.invalidateQueries({ queryKey: ['instructor-question-summary'] });
    qc.invalidateQueries({ queryKey: ['discussions'] });
  });

  const questions = data?.questions ?? [];
  const totalPages = data?.totalPages ?? 1;
  const courses = coursesData?.courses ?? [];
  const pickStatus = (v) => { setStatus(v); setPage(1); };
  const pickCourse = (v) => { setCourseId(v); setPage(1); };

  // Trả lời hết trang cuối → trang đó không còn, lùi về trang cuối còn lại
  if (data && !isPlaceholderData && !threadId && page > totalPages) setPage(totalPages);

  return (
    <div className="p-5 sm:p-8">
      <AdminPageHeader title="Câu hỏi học viên" />

      {threadId ? (
        <button type="button" onClick={() => setParams({})}
          className="mb-5 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-2 hover:text-accent">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Xem tất cả câu hỏi
        </button>
      ) : (
        <div className="mb-5 flex flex-wrap gap-3">
          <div className="flex flex-wrap gap-1 rounded-sm border border-edge bg-bg-1 p-1" role="group" aria-label="Lọc theo trạng thái">
            {TABS.map(({ v, l }) => (
              <button key={v} type="button" aria-pressed={status === v} onClick={() => pickStatus(v)}
                className={cn('rounded-sm px-3 py-1 text-[13px] font-semibold transition-colors',
                  status === v ? 'bg-accent text-accent-ink' : 'text-ink-2 hover:bg-bg-2 hover:text-ink')}>
                {l}{data && <span className="ml-1.5 tabular-nums">{data.counts[v]}</span>}
              </button>
            ))}
          </div>
          {courses.length > 1 && (
            <select aria-label="Lọc theo khóa học" value={courseId} onChange={(e) => pickCourse(e.target.value)} className="field w-auto max-w-full">
              <option value="">Mọi khóa học</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          )}
        </div>
      )}

      {isLoading && (
        <div className="space-y-3" aria-hidden="true">
          {[0, 1, 2].map((i) => <div key={i} className="card h-28 animate-pulse bg-bg-3" />)}
        </div>
      )}

      {isError && !data && (
        <div className="card flex flex-wrap items-center gap-3 p-5" role="alert">
          <p className="flex-1 text-[13px] text-ink-2">Không tải được câu hỏi. Kiểm tra kết nối rồi thử lại.</p>
          <Button size="sm" variant="ghost" onClick={() => refetch()}>Thử lại</Button>
        </div>
      )}

      {data && questions.length === 0 && (
        <div className="card py-16 text-center">
          <p className="px-4 text-[14px] text-ink-2">
            {threadId ? 'Câu hỏi này đã bị xóa hoặc bài học đã ẩn.' : TABS.find((t) => t.v === status).empty}
          </p>
        </div>
      )}

      <ul className={cn('space-y-3', isPlaceholderData && 'opacity-60')}>
        {questions.map((q) => (
          <li key={q.id} className="card p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[13px]">
              <Link to={`/learn/${q.course.id}/${q.lesson.id}?discussion=${q.id}`}
                className="inline-flex min-w-0 items-baseline gap-1 font-medium text-ink-2 hover:text-accent">
                <span>{q.course.title} / {q.lesson.title}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 self-center" aria-label="Mở bài học" />
              </Link>
              {q.needsAnswer && <span className="text-warn">Hỏi {timeAgo(q.lastAt)}</span>}
            </div>
            <DiscussionThread thread={q} lessonId={q.lesson.id} currentUserId={user?.id} canModerate actions={actions}
              replyOpen={!!threadId && q.needsAnswer} />
          </li>
        ))}
      </ul>

      {!threadId && totalPages > 1 && (
        <div className="mt-5 flex items-center justify-center gap-2">
          <Button size="sm" variant="ghost" disabled={page <= 1} aria-label="Trang trước" onClick={() => setPage((p) => p - 1)}>←</Button>
          <span className="font-mono text-[13px] text-ink-2">{page} / {totalPages}</span>
          <Button size="sm" variant="ghost" disabled={page >= totalPages} aria-label="Trang sau" onClick={() => setPage((p) => p + 1)}>→</Button>
        </div>
      )}
    </div>
  );
}
