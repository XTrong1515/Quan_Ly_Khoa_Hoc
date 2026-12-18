import { useEffect, useId, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button.jsx';
import { CommentForm, DiscussionThread, THREAD_REFRESH_MS, useThreadActions } from '@/components/lesson/discussion-thread.jsx';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAuth } from '@/store/auth';

/**
 * Thảo luận ở cuối mọi phần của bài học.
 * Mở từ thông báo (?discussion=<id>): chuỗi đó nằm đầu danh sách, trang cuộn tới và tô nền.
 */
export function DiscussionSection({ lessonId, canModerate, className }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const titleId = useId();
  const [params] = useSearchParams();
  const focusId = Number(params.get('discussion')) || null;

  const { data, isLoading, isError, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['discussions', lessonId, focusId],
    queryFn: ({ pageParam }) => api
      .get(`/api/lessons/${lessonId}/discussions`, { params: { page: pageParam, focus: focusId ?? undefined } })
      .then((r) => r.data),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
    refetchInterval: THREAD_REFRESH_MS,
  });
  const actions = useThreadActions(() => qc.invalidateQueries({ queryKey: ['discussions', lessonId] }));

  // Chuỗi được đưa lên đầu, hoặc có bình luận mới chen vào, có thể lặp lại ở trang sau
  const threads = useMemo(() => {
    const seen = new Map();
    for (const page of data?.pages ?? []) for (const d of page.discussions) if (!seen.has(d.id)) seen.set(d.id, d);
    return [...seen.values()];
  }, [data]);
  const total = data?.pages[0]?.total ?? 0;

  const focusRef = useRef(null);
  const focusReady = !!focusId && threads.some((t) => t.id === focusId);
  useEffect(() => {
    if (!focusReady) return undefined;
    // Trang học cũng cuộn cột nội dung về đầu khi mở bài → đợi qua lượt đó
    const timer = setTimeout(() => focusRef.current?.scrollIntoView({ block: 'center' }), 150);
    return () => clearTimeout(timer);
  }, [focusReady, focusId]);

  return (
    <section aria-labelledby={titleId} className={cn('mt-12 max-w-3xl border-t border-edge pt-8', className)}>
      <h2 id={titleId} className="mb-4 font-display text-[19px] font-semibold tracking-[-0.01em] text-ink">
        Thảo luận{total > 0 && <span className="ml-2 text-[15px] font-medium tabular-nums text-ink-3">{total}</span>}
      </h2>

      <div className="space-y-6">
        <CommentForm
          placeholder={canModerate ? 'Nhắn học viên của bài này…' : 'Hỏi giảng viên hoặc chia sẻ với học viên khác…'}
          onSubmit={(content) => actions.post.mutateAsync({ lessonId, content })}
        />

        {isLoading && (
          <div className="space-y-3" aria-hidden="true">
            {[0, 1].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-bg-2" />)}
          </div>
        )}

        {isError && !data && (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="text-[13px] text-ink-2">Không tải được thảo luận.</p>
            <Button size="sm" variant="ghost" onClick={() => refetch()}>Thử lại</Button>
          </div>
        )}

        {data && threads.length === 0 && !focusId && (
          <p className="text-[13px] text-ink-3">
            {canModerate
              ? 'Chưa có học viên nào hỏi ở bài này.'
              : 'Chưa có ai hỏi ở bài này. Vướng chỗ nào, cứ hỏi giảng viên ở đây.'}
          </p>
        )}

        {focusId && data && !focusReady && (
          <p className="text-[13px] text-ink-3">Bình luận bạn tìm đã bị xóa hoặc không thuộc bài này.</p>
        )}

        {threads.map((t) => (
          <div key={t.id} ref={t.id === focusId ? focusRef : undefined}
            className={cn(t.id === focusId && '-mx-3 rounded-lg bg-accent/[0.06] px-3 py-3')}>
            <DiscussionThread thread={t} lessonId={lessonId} currentUserId={user?.id} canModerate={canModerate} actions={actions} />
          </div>
        ))}

        {hasNextPage && (
          <Button size="sm" variant="ghost" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
            {isFetchingNextPage ? 'Đang tải…' : 'Xem thêm thảo luận'}
          </Button>
        )}
      </div>
    </section>
  );
}
