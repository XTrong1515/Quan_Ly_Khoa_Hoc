import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, MonitorPlay, Star } from 'lucide-react';
import { Button } from '@/components/ui/button.jsx';
import { Chip } from '@/components/ui/chip.jsx';
import { CourseThumb } from '@/components/course-thumb.jsx';
import { InstructorAvatar } from '@/components/instructor-avatar.jsx';
import { PageFallback } from '@/components/page-fallback.jsx';
import { Seo } from '@/components/seo.jsx';
import { api } from '@/lib/api';
import { BROWSE } from '@/lib/live';
import { compactCount, formatPrice, hasRating, levelLabel, timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';
import { InstructorCv } from '@/components/instructor-cv.jsx';

/** Trang công khai của giảng viên: giới thiệu, các khóa đã xuất bản kèm danh sách bài, đánh giá của học viên. */
export default function InstructorProfilePage() {
  const { id } = useParams();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['instructor', id],
    queryFn: () => api.get(`/api/instructors/${id}`).then((r) => r.data),
    ...BROWSE,
    retry: (count, err) => err?.response?.status !== 404 && count < 2,
  });

  if (isLoading) return <PageFallback />;
  if (!data) {
    const notFound = error?.response?.status === 404;
    return (
      <div className="px-5 py-24 text-center">
        <h1 className="mb-1.5 font-display text-[17px] font-semibold text-ink">
          {notFound ? 'Không tìm thấy giảng viên' : 'Không tải được trang giảng viên'}
        </h1>
        <p className="mb-5 text-sm text-ink-2">
          {notFound ? 'Đường dẫn có thể sai, hoặc giảng viên không còn hoạt động.' : 'Có thể do mất kết nối hoặc máy chủ đang bận.'}
        </p>
        {notFound
          ? <Link to="/courses"><Button variant="ghost">Xem các khóa học</Button></Link>
          : <Button variant="ghost" onClick={() => refetch()}>Thử lại</Button>}
      </div>
    );
  }

  const { instructor, stats, courses, reviews } = data;
  const facts = [
    ['Khóa học', stats.courses],
    ['Bài học', stats.lessons],
    ['Học viên', compactCount(stats.students)],
    stats.rating !== null && ['Điểm đánh giá', `${stats.rating.toLocaleString('vi-VN')} / 5`, `${stats.reviews} lượt`],
  ].filter(Boolean);

  return (
    <div className="mx-auto max-w-5xl px-5 py-12 sm:py-16">
      <Seo
        title={`${instructor.name}, giảng viên LearningJS`}
        description={(instructor.headline || instructor.bio || `Các khóa học của ${instructor.name} trên LearningJS`).slice(0, 158)}
        type="profile"
      />

      <header className="flex flex-col gap-6 sm:flex-row sm:items-start sm:gap-8">
        <InstructorAvatar instructor={instructor} className="h-24 w-24 text-[36px]" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-ink-3">Giảng viên</p>
          <h1 className="font-display text-[32px] font-semibold leading-tight tracking-[-0.02em] text-ink text-balance sm:text-[38px]">{instructor.name}</h1>
          {instructor.headline && <p className="mt-1.5 text-[16px] text-ink-2">{instructor.headline}</p>}
          <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-4">
            {facts.map(([label, value, note]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="text-[13px] text-ink-3">{label}{note && ` (${note})`}</dt>
                <dd className="text-[22px] font-semibold tabular-nums text-ink">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </header>

      <section aria-labelledby="about" className="mt-12">
        <h2 id="about" className="font-display text-[20px] font-semibold text-ink">Giới thiệu</h2>
        <p className="mt-3 max-w-[70ch] whitespace-pre-line text-[15px] leading-[1.75] text-ink-2 [overflow-wrap:anywhere]">
          {instructor.bio?.trim() || 'Giảng viên chưa viết phần giới thiệu.'}
        </p>
      </section>

      {instructor.cv && (
        <section aria-labelledby="cv" className="mt-12">
          <h2 id="cv" className="font-display text-[20px] font-semibold text-ink">Kinh nghiệm và chuyên môn</h2>
          <InstructorCv cv={instructor.cv} className="mt-5 max-w-[80ch]" />
        </section>
      )}

      <section aria-labelledby="courses" className="mt-12">
        <h2 id="courses" className="font-display text-[20px] font-semibold text-ink">Khóa học đã xuất bản</h2>
        {courses.length ? (
          <ul className="mt-5 space-y-4">
            {courses.map((course) => <CourseRow key={course.id} course={course} />)}
          </ul>
        ) : (
          <p className="mt-3 text-[15px] text-ink-2">Giảng viên chưa xuất bản khóa học nào.</p>
        )}
      </section>

      {reviews.length > 0 && (
        <section aria-labelledby="reviews" className="mt-12">
          <h2 id="reviews" className="font-display text-[20px] font-semibold text-ink">Học viên nhận xét gần đây</h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {reviews.map((r) => <ReviewCard key={r.id} review={r} instructorName={instructor.name} />)}
          </ul>
        </section>
      )}
    </div>
  );
}

function CourseRow({ course }) {
  const [open, setOpen] = useState(false);
  const listId = `lessons-${course.id}`;
  // Gom bài theo phần, giữ thứ tự mục lục
  const sections = [];
  for (const lesson of course.curriculum) {
    const title = lesson.section ?? 'Bài học khác';
    if (sections.at(-1)?.title !== title) sections.push({ title, lessons: [] });
    sections.at(-1).lessons.push(lesson);
  }

  return (
    <li className="card overflow-hidden">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:gap-5">
        <Link to={`/courses/${course.slug}`} tabIndex={-1} aria-hidden="true" className="sm:w-[220px] sm:shrink-0">
          <CourseThumb course={course} />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="mb-2 flex flex-wrap gap-2">
            {course.category && <Chip variant="line">{course.category}</Chip>}
            <Chip variant="line">{levelLabel(course.level)}</Chip>
          </div>
          <h3 className="font-display text-[17px] font-semibold leading-snug text-ink">
            <Link to={`/courses/${course.slug}`} className="hover:text-accent hover:underline">{course.title}</Link>
          </h3>
          {course.short_description && <p className="mt-1 line-clamp-2 text-[14px] leading-[1.6] text-ink-2">{course.short_description}</p>}
          <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-3 text-[13px] text-ink-3">
            <span className="font-semibold text-ink">{formatPrice(course.price)}</span>
            <span>{compactCount(course.students)} học viên</span>
            {hasRating(course) ? <Stars value={Number(course.rating)} label={`${Number(course.rating).toFixed(1)} (${course.review_count})`} /> : <span>Chưa có đánh giá</span>}
          </div>
        </div>
      </div>

      {course.curriculum.length > 0 && (
        <div className="border-t border-line">
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={listId}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[14px] font-medium text-ink transition-colors hover:bg-bg-2">
            {open ? 'Ẩn danh sách bài' : `Xem ${course.curriculum.length} bài đã đăng`}
            <ChevronDown className={cn('h-4 w-4 text-ink-3 transition-transform', open && 'rotate-180')} aria-hidden="true" />
          </button>
          {open && (
            <div id={listId} className="space-y-4 px-4 pb-5 pt-1">
              {sections.map((s, i) => (
                <div key={`${i}-${s.title}`}>
                  <h4 className="text-[13px] font-semibold text-ink">{s.title}</h4>
                  <ol className="mt-1.5 divide-y divide-line">
                    {s.lessons.map((l) => (
                      <li key={l.id} className="flex items-baseline gap-3 py-2 text-[14px] text-ink-2">
                        <span className="min-w-0 flex-1">{l.title}</span>
                        {l.isPreview && (
                          <Link to={`/courses/${course.slug}?tab=curriculum`} className="inline-flex shrink-0 items-baseline gap-1.5 text-[13px] font-medium text-accent hover:underline">
                            <MonitorPlay className="h-3.5 w-3.5 translate-y-[2px]" aria-hidden="true" /> Xem thử
                          </Link>
                        )}
                        {l.durationMinutes > 0 && <span className="shrink-0 text-[13px] tabular-nums text-ink-3">{l.durationMinutes} phút</span>}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Stars({ value, label }) {
  return (
    <span className="inline-flex items-center gap-1 text-ink-2">
      <Star className="h-3.5 w-3.5 fill-accent text-accent" aria-hidden="true" />
      <span className="sr-only">{value} trên 5 sao, </span>{label}
    </span>
  );
}

function ReviewCard({ review, instructorName }) {
  return (
    <li className="card flex flex-col p-5">
      <div className="flex items-center justify-between gap-3 text-[13px]">
        <span className="font-semibold text-ink">{review.userName}</span>
        <Stars value={review.rating} label={String(review.rating)} />
      </div>
      <p className="mt-2 text-[14px] leading-[1.7] text-ink-2 [overflow-wrap:anywhere]">{review.comment}</p>
      {review.reply && (
        <p className="mt-3 rounded-md bg-bg-2 px-3 py-2 text-[13px] leading-[1.6] text-ink-2 [overflow-wrap:anywhere]">
          <span className="font-semibold text-ink">{instructorName}:</span> {review.reply}
        </p>
      )}
      <p className="mt-auto pt-3 text-[12px] text-ink-3">
        <Link to={`/courses/${review.courseSlug}?tab=reviews`} className="hover:text-accent hover:underline">{review.courseTitle}</Link>, {timeAgo(review.createdAt)}
      </p>
    </li>
  );
}
