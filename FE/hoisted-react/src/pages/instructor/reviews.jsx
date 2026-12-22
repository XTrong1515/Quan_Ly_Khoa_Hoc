import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Edit2, MessageSquareReply, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '@/components/admin/page-header.jsx';
import { Button } from '@/components/ui/button.jsx';
import { api, apiMessage } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';
import { askConfirm } from '@/lib/confirm';

const TABS = [
  { v: 'unreplied', l: 'Chưa trả lời', empty: 'Không có đánh giá nào chờ bạn trả lời.' },
  { v: 'replied', l: 'Đã trả lời', empty: 'Bạn chưa trả lời đánh giá nào.' },
];

export default function InstructorReviewsPage() {
  const [params, setParams] = useSearchParams();
  const reviewId = Number(params.get('review')) || null; // mở từ thông báo: chỉ hiện đúng đánh giá đó
  const [status, setStatus] = useState('unreplied');
  const [courseId, setCourseId] = useState('');
  const [page, setPage] = useState(1);

  const query = reviewId ? { review: reviewId } : { status, page, courseId: courseId || undefined };
  const { data, isLoading, isError, refetch, isPlaceholderData } = useQuery({
    queryKey: ['instructor-reviews', query],
    queryFn: () => api.get('/api/instructor/reviews', { params: query }).then((r) => r.data),
    placeholderData: keepPreviousData,
    ...LIVE,
  });
  const { data: coursesData } = useQuery({
    queryKey: ['instructor-courses', { search: '', status: '' }],
    queryFn: () => api.get('/api/instructor/courses').then((r) => r.data),
    staleTime: 30_000,
  });

  const reviews = data?.reviews ?? [];
  const totalPages = data?.totalPages ?? 1;
  const courses = coursesData?.courses ?? [];
  const pickStatus = (v) => { setStatus(v); setPage(1); };
  const pickCourse = (v) => { setCourseId(v); setPage(1); };

  // Trả lời hết trang cuối → trang đó không còn, lùi về trang cuối còn lại
  if (data && !isPlaceholderData && !reviewId && page > totalPages) setPage(totalPages);

  return (
    <div className="p-5 sm:p-8">
      <AdminPageHeader title="Đánh giá của học viên" desc="Câu trả lời hiện công khai dưới đánh giá ở trang khóa học." />

      {reviewId ? (
        <button type="button" onClick={() => setParams({})}
          className="mb-5 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-2 hover:text-accent">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Xem tất cả đánh giá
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
          <p className="flex-1 text-[13px] text-ink-2">Không tải được đánh giá. Kiểm tra kết nối rồi thử lại.</p>
          <Button size="sm" variant="ghost" onClick={() => refetch()}>Thử lại</Button>
        </div>
      )}

      {data && reviews.length === 0 && (
        <div className="card py-16 text-center">
          <p className="px-4 text-[14px] text-ink-2">
            {reviewId ? 'Đánh giá này đã bị xóa hoặc đã bị quản trị viên ẩn.' : TABS.find((t) => t.v === status).empty}
          </p>
        </div>
      )}

      <ul className={cn('space-y-3', isPlaceholderData && 'opacity-60')}>
        {reviews.map((r) => <ReviewItem key={r.id} review={r} replyOpen={!!reviewId && !r.reply} />)}
      </ul>

      {!reviewId && totalPages > 1 && (
        <div className="mt-5 flex items-center justify-center gap-2">
          <Button size="sm" variant="ghost" disabled={page <= 1} aria-label="Trang trước" onClick={() => setPage((p) => p - 1)}>←</Button>
          <span className="font-mono text-[13px] text-ink-2">{page} / {totalPages}</span>
          <Button size="sm" variant="ghost" disabled={page >= totalPages} aria-label="Trang sau" onClick={() => setPage((p) => p + 1)}>→</Button>
        </div>
      )}
    </div>
  );
}

function ReviewItem({ review, replyOpen }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(replyOpen);
  const [value, setValue] = useState(review.reply ?? '');

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['instructor-reviews'] });
    qc.invalidateQueries({ queryKey: ['course'] });
  };
  const saveMutation = useMutation({
    mutationFn: () => api.put(`/api/instructor/reviews/${review.id}/reply`, { reply: value }),
    onSuccess: () => { toast.success(review.reply ? 'Đã lưu câu trả lời' : 'Đã đăng câu trả lời'); setEditing(false); refresh(); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa đăng được câu trả lời. Nội dung vẫn còn, thử lại sau giây lát.')),
  });
  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/api/instructor/reviews/${review.id}/reply`),
    onSuccess: () => { toast.success('Đã xóa câu trả lời'); setValue(''); refresh(); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa xóa được câu trả lời. Thử lại sau giây lát.')),
  });

  const label = `Trả lời đánh giá của ${review.userName}`;
  return (
    <li className="card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[14px] font-medium text-ink">{review.userName}</span>
        <span className="flex gap-0.5" role="img" aria-label={`${review.rating} trên 5 sao`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className={cn('h-3.5 w-3.5', n <= review.rating ? 'fill-accent text-accent' : 'text-line')} aria-hidden="true" />
          ))}
        </span>
        <time dateTime={review.createdAt} title={new Date(review.createdAt).toLocaleString('vi-VN')} className="text-[12px] text-ink-3">
          {timeAgo(review.createdAt)}
        </time>
      </div>
      <p className="mt-0.5 text-[13px] text-ink-3">{review.courseTitle}</p>
      {review.comment
        ? <p className="mt-3 max-w-3xl whitespace-pre-line text-[14px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{review.comment}</p>
        : <p className="mt-3 text-[13px] text-ink-3">Học viên chỉ chấm sao, không viết nhận xét.</p>}

      {editing ? (
        <div className="mt-4 max-w-3xl space-y-2">
          <textarea aria-label={label} value={value} onChange={(e) => setValue(e.target.value)} maxLength={1000} rows={3}
            placeholder="Viết câu trả lời…" className="field resize-y" />
          <div className="flex gap-2">
            <Button size="sm" disabled={!value.trim() || saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              {saveMutation.isPending ? 'Đang đăng…' : review.reply ? 'Lưu' : 'Đăng câu trả lời'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setValue(review.reply ?? ''); }}>Hủy</Button>
          </div>
        </div>
      ) : review.reply ? (
        <div className="mt-4 max-w-3xl rounded-lg bg-bg-2 px-4 py-3">
          <p className="mb-1 text-[13px]"><span className="font-semibold text-ink">Bạn trả lời</span> <span className="text-[12px] text-ink-3">{timeAgo(review.repliedAt)}</span></p>
          <p className="whitespace-pre-line text-[14px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{review.reply}</p>
          <div className="mt-2 flex gap-4 text-[12px] text-ink-3">
            <button type="button" onClick={() => setEditing(true)} className="inline-flex min-h-6 items-center gap-1 hover:text-ink">
              <Edit2 className="h-3 w-3" aria-hidden="true" /> Sửa
            </button>
            <button type="button" disabled={deleteMutation.isPending}
              onClick={async () => {
                if (await askConfirm({ title: 'Xóa câu trả lời?', body: 'Câu trả lời của bạn sẽ không còn hiện dưới đánh giá này.', confirmLabel: 'Xóa câu trả lời' })) deleteMutation.mutate();
              }}
              className="inline-flex min-h-6 items-center gap-1 hover:text-danger disabled:opacity-60">
              <Trash2 className="h-3 w-3" aria-hidden="true" /> Xóa
            </button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="ghost" className="mt-4" aria-label={label} onClick={() => setEditing(true)}>
          <MessageSquareReply className="h-3.5 w-3.5" aria-hidden="true" /> Trả lời
        </Button>
      )}
    </li>
  );
}
