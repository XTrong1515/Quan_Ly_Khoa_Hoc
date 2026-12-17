import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Search, Lock, BookOpen } from 'lucide-react';
import { api } from '@/lib/api';

/**
 * Tìm trong nội dung bài học theo NGHĨA (embedding) — gõ câu hỏi tự nhiên, vd. "vì sao biến let không dùng được
 * trước khi khai báo". Bài đã sở hữu có đoạn trích + mở thẳng trình học; bài của khóa chưa mua chỉ có tên.
 * Chỉ tìm khi bấm Enter / nút (mỗi lần tìm tốn 1 lần gọi embedding).
 */
export function LessonSearch() {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const { data, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['ai', 'lesson-search', query],
    queryFn: () => api.get('/api/ai/search', { params: { q: query } }).then((r) => r.data),
    enabled: query.length >= 2,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const submit = (e) => {
    e.preventDefault();
    const q = input.trim();
    if (q.length >= 2) setQuery(q);
  };

  const results = data?.results ?? [];

  return (
    <section className="card p-4 sm:p-5" aria-labelledby="ls-title">
      <h2 id="ls-title" className="font-display font-semibold text-[16px] text-ink flex items-center gap-2">
        <Search className="w-4 h-4 text-accent" aria-hidden="true" /> Tìm trong bài học
      </h2>
      <p className="text-[12px] text-ink-3 mt-0.5 mb-3">Hỏi bằng câu tự nhiên — tìm theo nghĩa, không cần đúng từ khóa.</p>

      <form onSubmit={submit} className="flex gap-2" role="search">
        <label htmlFor="lesson-search" className="sr-only">Tìm trong nội dung bài học</label>
        <input
          id="lesson-search"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={200}
          placeholder="vd. closure giữ biến thế nào?"
          className="field flex-1 min-w-0 h-9 py-0"
        />
        <button type="submit" disabled={input.trim().length < 2 || isFetching}
          className="h-9 px-3 rounded-sm border border-edge bg-accent text-accent-ink text-[13px] font-semibold press disabled:opacity-50">
          {isFetching ? 'Đang tìm…' : 'Tìm'}
        </button>
      </form>

      <div className="mt-3" aria-live="polite">
        {isError && (
          <p className="text-[13px] text-ink-2">
            {error?.response?.status === 429 ? error.response.data?.message : 'Chưa tìm được lúc này.'}{' '}
            <button type="button" onClick={() => refetch()} className="text-accent font-semibold hover:underline">Thử lại</button>
          </p>
        )}
        {data && !isFetching && results.length === 0 && (
          <p className="text-[13px] text-ink-2">Không có bài học nào nói về “{query}”. Thử diễn đạt khác hoặc hỏi trợ lý AI.</p>
        )}
        {results.length > 0 && (
          <>
            <ul className="space-y-2">
              {results.map((r) => (
                <li key={r.lessonId}>
                  <Link
                    // Bài chưa mở của khóa đã có: trình học tự đưa về bài cần học tiếp (trang khóa đã ngừng bán thì không còn)
                    to={r.accessible || r.locked ? `/learn/${r.courseId}/${r.lessonId}` : `/courses/${r.courseSlug}`}
                    className="group block p-3 rounded border border-line hover:border-accent bg-bg hover:bg-bg-2 transition-colors"
                  >
                    <span className="flex items-center gap-1.5 text-[14px] font-semibold text-ink group-hover:text-accent transition-colors">
                      {r.accessible
                        ? <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        : <Lock className="w-3.5 h-3.5 shrink-0 text-ink-3" aria-label={r.locked ? 'Bài chưa mở' : 'Khóa chưa sở hữu'} />}
                      <span className="truncate">{r.lessonTitle}</span>
                    </span>
                    <span className="block font-mono text-[11px] text-ink-3 truncate mt-0.5">
                      {r.courseTitle}{r.heading ? ` › ${r.heading}` : ''}
                    </span>
                    {r.snippet
                      ? <span className="block text-[13px] text-ink-2 mt-1 line-clamp-2">{r.snippet}</span>
                      : <span className="block text-[12px] text-ink-3 mt-1">{r.locked ? 'Bài chưa mở, học xong các bài trước để xem' : 'Bài của khóa bạn chưa sở hữu — xem khóa học'}</span>}
                  </Link>
                </li>
              ))}
            </ul>
            {data.mode === 'keyword' && (
              <p className="mt-2 text-[12px] text-ink-3">Tìm kiếm theo nghĩa tạm thời không khả dụng — đang hiển thị kết quả theo từ khóa.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
