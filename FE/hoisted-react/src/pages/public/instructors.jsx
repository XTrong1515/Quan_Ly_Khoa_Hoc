import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { QueryError } from '@/components/ui/query-error.jsx';
import { InstructorAvatar } from '@/components/instructor-avatar.jsx';
import { PageFallback } from '@/components/page-fallback.jsx';
import { Seo } from '@/components/seo.jsx';
import { api } from '@/lib/api';
import { BROWSE } from '@/lib/live';
import { compactCount } from '@/lib/format';

/** Danh sách giảng viên đang có khóa học xuất bản. */
export default function InstructorsPage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['instructors'],
    queryFn: () => api.get('/api/instructors').then((r) => r.data.instructors),
    ...BROWSE,
  });

  if (isLoading) return <PageFallback />;

  let list;
  if (!data || (isError && data.length === 0)) {
    list = <QueryError className="mt-10" message="Không tải được danh sách giảng viên." onRetry={refetch} />;
  } else if (data.length === 0) {
    list = <p className="mt-10 text-sm text-ink-2">Chưa có giảng viên nào xuất bản khóa học.</p>;
  } else {
    list = (
      <ul className="mt-8 grid gap-x-10 border-t border-line md:grid-cols-2">
        {data.map((i) => (
          <li key={i.id} className="border-b border-line">
            <Link to={`/instructors/${i.id}`} className="group flex h-full gap-4 py-5">
              <InstructorAvatar instructor={i} className="h-14 w-14 text-[20px]" />
              <div className="min-w-0">
                <h2 className="font-display text-[16px] font-semibold text-ink transition-colors group-hover:text-accent">{i.name}</h2>
                {i.headline && <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-2">{i.headline}</p>}
                <p className="mt-2 text-[13px] text-ink-3">{i.courses} khóa học, {i.lessons} bài, {compactCount(i.students)} học viên</p>
                <p className="mt-1 text-[13px] text-ink-2">{i.topCourses.join(' · ')}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-5 py-12 sm:py-16">
      <Seo title="Giảng viên — LearningJS" description="Những người soạn khóa học JavaScript trên LearningJS: chuyên môn và các khóa học đã xuất bản." />
      <h1 className="display text-[30px] leading-tight sm:text-[36px]">Giảng viên</h1>
      <p className="mt-3 max-w-[60ch] text-[15px] text-ink-2">Chọn một người để xem phần giới thiệu, toàn bộ khóa học và đánh giá của học viên.</p>
      {list}
    </div>
  );
}
