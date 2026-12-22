import { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { useParams, Link, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Star, Clock, BookOpen, Users, ChevronDown, ChevronRight, Play,
  ShoppingCart, Zap, Check, X, Lock, Trash2, Gift, Heart, MonitorPlay,
} from 'lucide-react';
import { Mp4Player } from '@/components/video/hls-player.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Dialog } from '@/components/ui/dialog.jsx';
import { Chip } from '@/components/ui/chip.jsx';
import { CourseThumb } from '@/components/course-thumb.jsx';
import { Seo } from '@/components/seo.jsx';
import { InstructorAvatar } from '@/components/instructor-avatar.jsx';
import { api, apiMessage } from '@/lib/api';
import { BROWSE } from '@/lib/live';
import { returnState } from '@/lib/return-to';
import { useCart } from '@/store/cart';
import { useAuth } from '@/store/auth';
import { formatVND, formatPrice, formatHours, hasRating, levelLabel, timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { useWishlistIds, useWishlistToggle } from '@/hooks/useWishlist';
import { askConfirm } from '@/lib/confirm';

// react-markdown + DOMPurify chiếm ~1/3 chunk chính (trang này không lazy theo route) → chỉ tải khi hiển thị mô tả
const RichContent = lazy(() => import('@/components/rich-content.jsx').then((m) => ({ default: m.RichContent })));

function useCourseDetail(slug) {
  return useQuery({
    queryKey: ['course', slug],
    queryFn: () => api.get(`/api/courses/${slug}`).then((r) => r.data),
    ...BROWSE,
    enabled: !!slug,
    // 404 là câu trả lời dứt khoát — không thử lại 3 lần rồi mới báo "không tìm thấy"
    retry: (count, err) => err?.response?.status !== 404 && count < 2,
  });
}

const TAB_IDS = ['overview', 'curriculum', 'reviews', 'instructor'];

export default function CourseDetailPage() {
  const { slug }       = useParams();
  const { role }       = useAuth();
  const { add, items } = useCart();
  // Nút "Thêm vào giỏ" biến mất sau khi bấm → chuyển focus sang "Xem giỏ hàng" thay vì rơi về <body>
  const cartLinkRef = useRef(null);
  const navigate       = useNavigate();
  const location       = useLocation();
  const queryClient    = useQueryClient();
  const { data: wishlistIds = [] } = useWishlistIds();
  const wishlistToggle = useWishlistToggle();
  // Thông báo "Giảng viên đã trả lời đánh giá" mở thẳng ?tab=reviews
  const [params]       = useSearchParams();
  const linkedTab      = TAB_IDS.includes(params.get('tab')) ? params.get('tab') : 'overview';
  const [tab, setTab]  = useState(linkedTab);
  useEffect(() => { setTab(linkedTab); }, [linkedTab, slug]);
  const [previewLesson, setPreviewLesson] = useState(null);

  const { data, isLoading, isError, error, refetch } = useCourseDetail(slug);

  const enrollFreeMutation = useMutation({
    mutationFn: (courseId) => api.post('/api/enrollments', { courseId }),
    onSuccess: () => {
      toast.success('Đã đăng ký khóa học. Bấm "Vào học" để bắt đầu.');
      queryClient.invalidateQueries({ queryKey: ['course', slug] });
      queryClient.invalidateQueries({ queryKey: ['enrolled-course-ids'] });
    },
    onError: (err) => toast.error(apiMessage(err, 'Không đăng ký được khóa học. Thử lại sau giây lát.')),
  });

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const jsonLd = useMemo(() => {
    const course = data?.course;
    if (!course) return null;
    const url = `${origin}/courses/${course.slug ?? course.id}`;
    const breadcrumb = {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Trang chủ', item: `${origin}/` },
        { '@type': 'ListItem', position: 2, name: 'Khóa học', item: `${origin}/courses` },
        { '@type': 'ListItem', position: 3, name: course.title, item: url },
      ],
    };
    return {
      '@context': 'https://schema.org',
      '@graph': [breadcrumb, {
      '@type': 'Course',
      name: course.title,
      description: course.short_description || course.title,
      url,
      inLanguage: 'vi',
      ...(course.thumbnail_url && { image: course.thumbnail_url }),
      ...(data.instructor?.name && { instructor: { '@type': 'Person', name: data.instructor.name } }),
      provider: { '@type': 'Organization', name: 'LearningJS', url: origin },
      ...(course.rating > 0 && course.review_count > 0 && {
        aggregateRating: {
          '@type': 'AggregateRating',
          ratingValue: course.rating,
          reviewCount: course.review_count,
        },
      }),
      offers: {
        '@type': 'Offer',
        price: Number(course.price) || 0,
        priceCurrency: 'VND',
        availability: 'https://schema.org/InStock',
        url,
      },
      }],
    };
  }, [data, origin]);

  if (isLoading) return <CourseDetailSkeleton />;
  // Chỉ báo 404 khi máy chủ thật sự trả 404 — lỗi mạng / 5xx thì cho thử lại
  const notFound = !isError || error?.response?.status === 404;
  // Đã có dữ liệu mà lần tự cập nhật lỗi mạng: giữ trang; chỉ 404 (khóa vừa bị gỡ) mới thay trang
  if (!data?.course || (isError && notFound)) {
    return (
      <div className="py-24 text-center relative overflow-hidden">
        <div className="relative px-5">
          {notFound ? (
            <>
              <p className="font-mono text-[42px] font-semibold text-ink/15 mb-2">404</p>
              <p className="font-display font-semibold text-[17px] text-ink mb-1.5">Không tìm thấy khóa học</p>
              <p className="text-sm text-ink-2 mb-5">Đường dẫn có thể sai, hoặc khóa học đã ngừng bán.</p>
              <Link to="/courses"><Button variant="ghost">← Xem các khóa học khác</Button></Link>
            </>
          ) : (
            <>
              <p className="font-display font-semibold text-[17px] text-ink mb-1.5">Không tải được khóa học</p>
              <p className="text-sm text-ink-2 mb-5">Có thể do mất kết nối hoặc máy chủ đang bận.</p>
              <Button variant="ghost" onClick={() => refetch()}>Thử lại</Button>
            </>
          )}
        </div>
      </div>
    );
  }

  const {
    course, lessons = [], includes, reviews = [], ratingCounts, sequential = true, isEnrolled = false, isOwner = false, instructor, nextLessonId,
  } = data;
  // Số đánh giá thật (mọi trang), không phải số đang tải về
  const reviewTotal = ratingCounts ? Object.values(ratingCounts).reduce((s, n) => s + n, 0) : Number(course.review_count) || reviews.length;
  const instructorName = instructor?.name ?? course.instructor;
  const isFree       = parseFloat(course.price) === 0;
  const inCart       = items.some((i) => i.courseId === course.id);
  const isWishlisted = wishlistIds.includes(course.id);
  const previewCount = lessons.filter((l) => l.is_preview).length;
  const discount     = course.originalPrice > course.price
    ? Math.round((1 - course.price / course.originalPrice) * 100)
    : 0;

  const handleWishlist = () => {
    if (role === 'guest') { toast.error('Đăng nhập để lưu khóa học vào danh sách yêu thích'); navigate('/login', { state: returnState(location) }); return; }
    wishlistToggle.mutate({ courseId: course.id, isWishlisted });
  };

  const handleAddCart = () => {
    add(course.id);
    toast.success(`Đã thêm "${course.title}" vào giỏ`);
    requestAnimationFrame(() => cartLinkRef.current?.focus());
  };
  const handleBuyNow = () => {
    add(course.id);
    navigate('/cart');
  };
  const handleEnrollFree = () => {
    if (role === 'guest') {
      toast.error('Đăng nhập để đăng ký khóa học miễn phí này');
      navigate('/login', { state: returnState(location) });
      return;
    }
    enrollFreeMutation.mutate(course.id);
  };
  const handleGoLearn = () => navigate(`/learn/${course.id}/${nextLessonId ?? lessons[0]?.id}`);

  // Group lessons by section — bài chưa thuộc phần nào nằm cuối, cùng tên nhóm với trình phát bài học
  const sections = Object.groupBy(lessons, (l) => l.section_title ?? 'Bài học khác');

  const TABS = [
    { id: 'overview',   label: 'Mô tả' },
    { id: 'curriculum', label: `Nội dung (${lessons.length})` },
    { id: 'reviews',    label: `Đánh giá (${reviewTotal})` },
    { id: 'instructor', label: 'Giảng viên' },
  ];

  return (
    <>
      <Seo
        title={`${course.title} — LearningJS`}
        description={(course.short_description || course.title).slice(0, 158)}
        image={course.thumbnail_url || undefined}
        jsonLd={jsonLd}
      />

      {/* Preview modal (UC04) */}
      {previewLesson && (
        <PreviewModal lesson={previewLesson} isEnrolled={isEnrolled} isFree={isFree} onClose={() => setPreviewLesson(null)} />
      )}

      <div className="relative">
        {/* Cinematic hero band — content flows over its faded edge */}
        <div className="absolute inset-x-0 top-0 h-[460px] overflow-hidden pointer-events-none" aria-hidden="true">
          <div className="absolute inset-0 bg-bg-2" />
          <div className="absolute inset-0 bg-grid mask-fade-y" />
          <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-bg" />
        </div>

        <div className="relative max-w-[1200px] mx-auto px-5 sm:px-8 pt-10 pb-16 lg:grid lg:grid-cols-[1fr_330px] lg:gap-12 lg:items-start">
          {/* ── Left: content ─────────────────────────────────────── */}
          <div className="min-w-0">
            {/* Breadcrumb */}
            <nav className="flex items-center gap-1.5 font-mono text-[12px] text-ink-3 mb-5" aria-label="Breadcrumb">
              <Link to="/courses" className="hover:text-accent transition-colors">Khóa học</Link>
              <ChevronRight className="w-3 h-3" aria-hidden="true" />
              {course.categorySlug
                ? <Link to={`/courses?category=${course.categorySlug}`} className="text-ink-2 hover:text-accent transition-colors">{course.category}</Link>
                : <span className="text-ink-2">{course.category}</span>}
            </nav>

            <div className="flex flex-wrap gap-2 mb-4">
              <Chip variant="line">{course.category}</Chip>
              <Chip variant="line">{levelLabel(course.level)}</Chip>
              {course.tag && <Chip>{course.tag}</Chip>}
            </div>

            <h1 className="display text-[30px] sm:text-[38px] leading-[1.12] mb-4">{course.title}</h1>
            <p className="text-ink-2 text-[15px] leading-[1.7] max-w-[620px] mb-6">{course.short_description}</p>

            {/* Meta strip */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mb-6">
              <span className="flex items-center gap-1.5 text-[14px]">
                <Star className={cn('w-4 h-4', hasRating(course) ? 'fill-accent text-accent' : 'text-ink-3')} aria-hidden="true" />
                {hasRating(course) ? (
                  <>
                    <b className="text-ink font-mono">{Number(course.rating).toFixed(1)}</b>
                    <span className="text-ink-3">({Number(course.review_count).toLocaleString('vi-VN')} đánh giá)</span>
                  </>
                ) : (
                  <span className="text-ink-3">Chưa có đánh giá</span>
                )}
              </span>
              <span className="flex items-center gap-1.5 text-[14px] text-ink-2">
                <Users className="w-4 h-4 text-ink-3" aria-hidden="true" />
                {course.students?.toLocaleString('vi-VN')} học viên
              </span>
              {Number(course.hours) > 0 && (
                <span className="flex items-center gap-1.5 text-[14px] text-ink-2">
                  <Clock className="w-4 h-4 text-ink-3" aria-hidden="true" />
                  {formatHours(course.hours)}
                </span>
              )}
              <span className="flex items-center gap-1.5 text-[14px] text-ink-2">
                <BookOpen className="w-4 h-4 text-ink-3" aria-hidden="true" />
                {course.lessons} bài học
              </span>
            </div>

            {/* Instructor line */}
            <div className="flex items-center gap-3 mb-10">
              <InstructorAvatar instructor={{ name: instructorName, avatar: instructor?.avatar }} className="w-9 h-9 text-[13px]" />
              <div className="text-[13px] leading-tight">
                <span className="text-ink-3">Giảng viên</span>
                {instructor ? (
                  <Link to={`/instructors/${instructor.id}`} className="block text-ink font-semibold hover:text-accent hover:underline">{instructorName}</Link>
                ) : (
                  <p className="text-ink font-semibold">{instructorName}</p>
                )}
              </div>
            </div>

            {/* Tabs */}
            <div className="flex gap-1 border-b border-line mb-7 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Nội dung khóa học">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'px-4 py-2.5 text-[14px] font-medium border-b-2 -mb-px whitespace-nowrap transition-colors cursor-pointer',
                    tab === t.id
                      ? 'border-accent text-ink'
                      : 'border-transparent text-ink-3 hover:text-ink-2',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Tab panels */}
            {tab === 'overview' && (
              // Khung chờ giữ chỗ để mô tả hiện ra không đẩy layout (CLS)
              <Suspense fallback={<div className="min-h-[160px] animate-pulse motion-reduce:animate-none rounded-lg bg-bg-2/60" aria-hidden="true" />}>
                <RichContent content={course.description || course.short_description} />
              </Suspense>
            )}

            {tab === 'curriculum' && (
              <div className="space-y-3">
                {previewCount > 0 && (
                  <p className="flex items-center gap-2 text-[13px] text-ink-3 font-mono mb-4">
                    <MonitorPlay className="w-4 h-4 text-accent" aria-hidden="true" />
                    {previewCount} bài học xem thử miễn phí — bấm "Xem thử" để mở
                  </p>
                )}
                {sequential && lessons.length > 1 && (
                  <p className="text-[13px] text-ink-3 mb-4">Các bài mở lần lượt theo thứ tự dưới đây: học xong bài trước thì bài sau mới mở.</p>
                )}
                {Object.entries(sections).length === 0 ? (
                  <div className="card p-8 text-center">
                    <p className="text-sm text-ink-2">Giảng viên chưa đăng bài học nào cho khóa này.</p>
                  </div>
                ) : (
                  Object.entries(sections).map(([sectionTitle, sectionLessons], si) => (
                    <SectionAccordion
                      key={sectionTitle}
                      index={si + 1}
                      title={sectionTitle}
                      lessons={sectionLessons}
                      isEnrolled={isEnrolled}
                      isFree={isFree}
                      onPreview={setPreviewLesson}
                    />
                  ))
                )}
              </div>
            )}

            {tab === 'reviews' && (
              <>
                {isEnrolled && <WriteReviewSection courseId={course.id} instructorName={instructorName} />}
                <ReviewsList key={course.id} slug={course.slug} reviews={reviews} ratingCounts={ratingCounts} total={reviewTotal}
                  course={course} instructorName={instructorName} />
              </>
            )}

            {tab === 'instructor' && (
              <div className="card p-6 flex flex-col sm:flex-row gap-5 items-start">
                <div className="p-[3px] rounded-2xl bg-pop flex-shrink-0">
                  {instructor?.avatar ? (
                    <img src={instructor.avatar} alt={instructorName} width="64" height="64" loading="lazy"
                      className="w-16 h-16 rounded object-cover bg-bg-1" />
                  ) : (
                    <div className="w-16 h-16 rounded bg-bg-1 grid place-items-center font-display font-semibold text-[22px] text-ink">
                      {instructorName?.[0]?.toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-display font-semibold text-[18px] mb-1">{instructorName}</p>
                  {instructor?.headline && <p className="text-ink-3 text-[13px] mb-3">{instructor.headline}</p>}
                  <div className="flex flex-wrap gap-4 text-[13px] text-ink-2">
                    {hasRating(course) && (
                      <span className="flex items-center gap-1.5">
                        <Star className="w-3.5 h-3.5 fill-accent text-accent" aria-hidden="true" />
                        {Number(course.rating).toFixed(1)} điểm đánh giá
                      </span>
                    )}
                    <span className="flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-ink-3" aria-hidden="true" />
                      {(instructor?.studentCount ?? course.students)?.toLocaleString('vi-VN')} học viên
                    </span>
                    {instructor && (
                      <span className="flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-ink-3" aria-hidden="true" />
                        {instructor.courseCount} khóa học
                      </span>
                    )}
                  </div>
                  {instructor?.bio && (
                    <p className="mt-4 text-[14px] text-ink-2 leading-[1.7] whitespace-pre-line">{instructor.bio}</p>
                  )}
                  {instructor && (
                    <Link to={`/instructors/${instructor.id}`} className="mt-4 inline-flex items-center gap-1 text-[14px] font-semibold text-accent hover:underline">
                      Xem hồ sơ, các khóa và bài đã đăng <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* ── Right: floating purchase card ─────────────────────── */}
          <aside className="mt-10 lg:mt-0 lg:sticky lg:top-20">
            <div className="card overflow-hidden shadow-2xl lg:rounded-2xl">
              <div className="relative">
                <CourseThumb course={course} className="rounded-none border-0 border-b" priority />
                {discount > 0 && (
                  <span className="absolute top-3 right-3 h-6 px-2.5 rounded-sm bg-[#0B0F19] text-white font-mono text-[12px] font-semibold grid place-items-center">
                    -{discount}%
                  </span>
                )}
              </div>
              <div className="p-5">
                <div className="flex items-end gap-2.5 mb-5">
                  <span className={cn('font-mono font-semibold tracking-tight text-[30px] leading-none', isFree ? 'text-accent' : 'text-ink')}>
                    {formatPrice(course.price)}
                  </span>
                  {discount > 0 && (
                    <span className="font-mono text-[14px] text-ink-3 line-through">
                      {formatVND(course.originalPrice)}
                    </span>
                  )}
                </div>

                {isEnrolled ? (
                  <Button size="lg" className="w-full justify-center mb-2" onClick={handleGoLearn}>
                    <Play className="w-4 h-4" aria-hidden="true" /> Vào học
                  </Button>
                ) : isOwner ? (
                  <Link to="/instructor/courses" className="block mb-2">
                    <Button size="lg" variant="ghost" className="w-full justify-center">Quản lý khóa học của bạn →</Button>
                  </Link>
                ) : isFree ? (
                  <Button
                    size="lg"
                    className="w-full justify-center mb-2 shadow"
                    disabled={enrollFreeMutation.isPending}
                    onClick={handleEnrollFree}
                  >
                    <Gift className="w-4 h-4" aria-hidden="true" />
                    {enrollFreeMutation.isPending ? 'Đang đăng ký…' : 'Đăng ký miễn phí'}
                  </Button>
                ) : (
                  <>
                    {inCart ? (
                      <Link to="/cart" ref={cartLinkRef} className="block mb-2">
                        <Button size="lg" className="w-full justify-center">
                          <ShoppingCart className="w-4 h-4" aria-hidden="true" /> Xem giỏ hàng →
                        </Button>
                      </Link>
                    ) : (
                      <Button
                        size="lg"
                        className="w-full justify-center mb-2 shadow"
                        onClick={handleAddCart}
                      >
                        <ShoppingCart className="w-4 h-4" aria-hidden="true" /> Thêm vào giỏ
                      </Button>
                    )}
                    {!inCart && (
                      <Button size="lg" variant="ghost" className="w-full justify-center" onClick={handleBuyNow}>
                        <Zap className="w-4 h-4" aria-hidden="true" /> Mua ngay
                      </Button>
                    )}
                  </>
                )}

                {role !== 'guest' && !isEnrolled && !isOwner && (
                  <button
                    onClick={handleWishlist}
                    disabled={wishlistToggle.isPending}
                    className={cn(
                      'w-full mt-2 flex items-center justify-center gap-2 h-10 rounded-lg border text-[13px] font-medium transition-colors cursor-pointer',
                      isWishlisted
                        ? 'border-danger/40 text-danger bg-danger/5 hover:bg-danger/10'
                        : 'border-edge text-ink-2 hover:bg-bg-2',
                    )}
                  >
                    <Heart className={cn('w-3.5 h-3.5', isWishlisted && 'fill-danger')} aria-hidden="true" />
                    {isWishlisted ? 'Xóa khỏi yêu thích' : 'Thêm vào yêu thích'}
                  </button>
                )}

                <CourseIncludes includes={includes} sequential={sequential} />
              </div>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}

/* ── Khóa học có gì: số liệu đếm từ nội dung thật, mục nào không có thì không hiện ── */
function CourseIncludes({ includes, sequential }) {
  const { lessons = 0, videos = 0, documents = 0, attachments = 0, quizzes = 0, exercises = 0 } = includes ?? {};
  const items = [
    lessons > 0 && (videos === lessons ? `${lessons} bài học có video` : `${lessons} bài học${videos ? `, ${videos} bài có video` : ''}`),
    documents > 0 && `${documents} bài có tài liệu đọc`,
    attachments > 0 && `${attachments} tài liệu tải về`,
    quizzes > 0 && `${quizzes} quiz, đạt mới tính hoàn thành bài`,
    exercises > 0 && `${exercises} bài tập code chấm tự động`,
    sequential && lessons > 1 && 'Học lần lượt: xong bài trước mới mở bài sau',
    'Truy cập trọn đời, không gia hạn',
  ].filter(Boolean);

  return (
    <section aria-labelledby="course-includes" className="mt-5 pt-5 border-t border-line">
      <h2 id="course-includes" className="mb-3 text-[14px] font-semibold text-ink">Khóa học có gì</h2>
      <ul className="space-y-2">
        {items.map((text) => (
          <li key={text} className="flex items-start gap-2.5 text-[13px] leading-5 text-ink-2">
            <Check className="mt-0.5 w-4 h-4 text-accent flex-shrink-0" aria-hidden="true" />
            {text}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ── Section Accordion (curriculum tab) ────────────────────────── */
function SectionAccordion({ index, title, lessons, isEnrolled, isFree, onPreview }) {
  const [open, setOpen] = useState(index === 1);
  const totalMin = lessons.reduce((s, l) => s + (l.duration_minutes ?? 0), 0);

  return (
    <div className={cn('card overflow-hidden transition-colors', open && 'border-accent/25')}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-bg-2 transition-colors text-left cursor-pointer"
      >
        <span className="font-mono text-[12px] font-semibold text-accent w-6 flex-shrink-0" aria-hidden="true">
          {String(index).padStart(2, '0')}
        </span>
        <span className="flex-1 font-display font-semibold text-[14px] text-ink">{title}</span>
        <span className="flex items-center gap-3 text-ink-3 font-mono text-[12px] flex-shrink-0">
          <span className="hidden sm:inline">{lessons.length} bài · {Math.round(totalMin / 60 * 10) / 10}h</span>
          <ChevronDown className={cn('w-4 h-4 transition-transform duration-200', open && 'rotate-180')} aria-hidden="true" />
        </span>
      </button>
      {open && (
        <div className="border-t border-line divide-y divide-line">
          {lessons.map((l, li) => (
            <div key={l.id} className="flex items-center gap-3 pl-5 pr-4 py-3 hover:bg-bg-2 transition-colors group">
              <span className="font-mono text-[11px] text-ink-3 w-6 flex-shrink-0" aria-hidden="true">
                {String(li + 1).padStart(2, '0')}
              </span>
              <span className="flex-1 text-[13px] text-ink-2 group-hover:text-ink transition-colors min-w-0 truncate">
                {l.title}
              </span>
              {l.duration_minutes > 0 && (
                <span className="font-mono text-[12px] text-ink-3 flex-shrink-0">{l.duration_minutes}m</span>
              )}
              {l.is_preview ? (
                <button
                  onClick={() => onPreview(l)}
                  className="flex items-center gap-1.5 h-7 px-2.5 rounded-sm bg-accent text-accent-ink ring-1 ring-inset ring-accent/30 font-mono text-[11px] font-semibold transition-colors flex-shrink-0 cursor-pointer"
                >
                  <Play className="w-3 h-3" aria-hidden="true" /> Xem thử
                </button>
              ) : isEnrolled ? (
                // Đã có khóa nhưng bài có thể chưa tới lượt (mở lần lượt) → không ghi "đã mở khóa"
                <Play className="w-3.5 h-3.5 text-ink-3 flex-shrink-0" aria-label="Có trong khóa học của bạn" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-ink-3 flex-shrink-0" aria-label={isFree ? 'Cần đăng ký khóa học' : 'Cần mua khóa học'} />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Reviews list + rating distribution ─────────────────────────── */
/** Câu trả lời công khai của giảng viên, nằm dưới đánh giá. */
function InstructorReply({ name, reply, repliedAt }) {
  return (
    <div className="mt-3 rounded-lg bg-bg-2 px-4 py-3">
      <p className="mb-1 flex flex-wrap items-center gap-x-2 text-[13px]">
        <span className="font-semibold text-ink">{name}</span>
        <span className="rounded-sm bg-accent/[0.12] px-1.5 py-px text-[11px] font-medium text-accent">Giảng viên</span>
        {repliedAt && <span className="text-[12px] text-ink-3">{timeAgo(repliedAt)}</span>}
      </p>
      <p className="whitespace-pre-line text-[14px] leading-[1.7] text-ink-2 [overflow-wrap:anywhere]">{reply}</p>
    </div>
  );
}

function ReviewsList({ slug, reviews: firstPage, ratingCounts, total, course, instructorName }) {
  // Trang 1 đi kèm chi tiết khóa học; "Xem thêm" tải tiếp từng trang 10 đánh giá
  const [more, setMore] = useState({ items: [], page: 1, ended: false });
  useEffect(() => { setMore({ items: [], page: 1, ended: false }); }, [firstPage]);
  const loadMore = useMutation({
    mutationFn: (page) => api.get(`/api/courses/${slug}`, { params: { reviewsPage: page } }).then((r) => ({ page, list: r.data.reviews ?? [] })),
    onSuccess: ({ page, list }) => setMore((m) => {
      const seen = new Set([...firstPage, ...m.items].map((r) => r.id));
      return { items: [...m.items, ...list.filter((r) => !seen.has(r.id))], page, ended: list.length === 0 };
    }),
    onError: (err) => toast.error(apiMessage(err, 'Chưa tải thêm được đánh giá. Thử lại sau giây lát.')),
  });
  const reviews = [...firstPage, ...more.items];
  const hasMore = !more.ended && reviews.length < total;

  if (!reviews.length) {
    return (
      <div className="card p-10 text-center">
        <Star className="w-8 h-8 text-ink-3/40 mx-auto mb-3" aria-hidden="true" />
        <p className="text-sm text-ink-2">Khóa học này chưa có đánh giá nào.</p>
      </div>
    );
  }

  // Phân bố tính trên mọi đánh giá (máy chủ đếm), không chỉ trang đang xem
  const dist = [5, 4, 3, 2, 1].map((s) => ({
    star: s,
    n: ratingCounts?.[s] ?? reviews.filter((r) => Math.round(r.rating) === s).length,
  }));
  const distTotal = dist.reduce((sum, d) => sum + d.n, 0) || 1;

  return (
    <div>
      {/* Summary panel */}
      <div className="card p-6 mb-6 grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-7 items-center">
        <div className="text-center sm:pr-7 sm:border-r sm:border-line">
          <div className="font-mono font-semibold tracking-tight text-[50px] text-ink leading-none tabular-nums">{Number(course.rating).toFixed(1)}</div>
          <div className="flex gap-0.5 mt-2 justify-center" aria-label={`${Number(course.rating).toFixed(1)} trên 5 sao`}>
            {[1, 2, 3, 4, 5].map((s) => (
              <Star key={s} className={cn('w-4 h-4', s <= Math.round(course.rating) ? 'fill-accent text-accent' : 'text-line')} aria-hidden="true" />
            ))}
          </div>
          <div className="font-mono text-[11px] text-ink-3 mt-2">{total} đánh giá</div>
        </div>
        <div className="space-y-1.5" aria-hidden="true">
          {dist.map(({ star, n }) => (
            <div key={star} className="flex items-center gap-3">
              <span className="font-mono text-[12px] text-ink-3 w-6 text-right">{star}★</span>
              <div className="flex-1 h-2 rounded-full bg-bg-2 overflow-hidden">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${(n / distTotal) * 100}%` }}
                />
              </div>
              <span className="font-mono text-[12px] text-ink-3 w-6">{n}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Review cards */}
      <div className="space-y-3">
        {reviews.map((r) => (
          <div key={r.id} className="card p-5 flex gap-4">
            <div
              className="w-10 h-10 rounded-full grid place-items-center font-mono font-semibold text-sm text-accent flex-shrink-0"
              style={{ background: 'rgb(var(--accent) / 0.12)' }}
              aria-hidden="true"
            >
              {r.userName?.[0]?.toUpperCase() ?? '?'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mb-1.5">
                <span className="font-display font-semibold text-[14px]">{r.userName}</span>
                <span className="flex gap-0.5" aria-label={`${r.rating} trên 5 sao`}>
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star key={s} className={cn('w-3 h-3', s <= r.rating ? 'fill-accent text-accent' : 'text-line')} aria-hidden="true" />
                  ))}
                </span>
                <span className="font-mono text-[11px] text-ink-3">
                  {new Date(r.created_at).toLocaleDateString('vi-VN')}
                </span>
              </div>
              {r.comment && <p className="text-[14px] text-ink-2 leading-[1.7]">{r.comment}</p>}
              {r.reply && <InstructorReply name={instructorName} reply={r.reply} repliedAt={r.repliedAt} />}
            </div>
          </div>
        ))}
      </div>
      {hasMore && (
        <div className="mt-4 text-center">
          <Button variant="ghost" disabled={loadMore.isPending} onClick={() => loadMore.mutate(more.page + 1)}>
            {loadMore.isPending ? 'Đang tải…' : `Xem thêm đánh giá (còn ${total - reviews.length})`}
          </Button>
        </div>
      )}
    </div>
  );
}

/* ── Write/Edit review section (UC18) ───────────────────────────── */
function WriteReviewSection({ courseId, instructorName }) {
  const queryClient = useQueryClient();
  const [rating, setRating]   = useState(0);
  const [hover, setHover]     = useState(0);
  const [comment, setComment] = useState('');

  const { data: myData } = useQuery({
    queryKey: ['my-review', courseId],
    queryFn: () => api.get(`/api/courses/${courseId}/reviews/me`).then(r => r.data),
    ...BROWSE,
  });
  const existing = myData?.review ?? null;
  // Bị quản trị viên ẩn: chỉ người viết còn thấy; sửa nội dung cũng không tự hiện lại
  const isHidden = existing?.status === 'HIDDEN';

  // Pre-fill form when existing review loads
  useEffect(() => {
    if (existing) {
      setRating(existing.rating);
      setComment(existing.comment ?? '');
    }
  }, [existing?.rating, existing?.comment]); // eslint-disable-line

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['my-review', courseId] });
    queryClient.invalidateQueries({ queryKey: ['course'] });
  };

  const submitMutation = useMutation({
    mutationFn: () => api.post(`/api/courses/${courseId}/reviews`, { rating, comment }),
    onSuccess: () => {
      if (isHidden) toast.success('Đã lưu. Đánh giá vẫn đang bị ẩn nên người khác chưa thấy.');
      else toast.success(existing ? 'Đã cập nhật đánh giá' : 'Đã đăng đánh giá của bạn');
      invalidate();
    },
    onError: (err) => toast.error(apiMessage(err, 'Chưa đăng được đánh giá. Nội dung vẫn còn — thử lại.')),
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/api/courses/${courseId}/reviews/me`),
    onSuccess: () => {
      toast.success('Đã xóa đánh giá');
      setRating(0); setComment('');
      invalidate();
    },
    onError: (err) => toast.error(apiMessage(err, 'Chưa xóa được đánh giá. Thử lại sau giây lát.')),
  });

  return (
    <div className="card p-6 mb-6 border-accent/20 relative overflow-hidden">
      <div className="relative">
        <h3 className="font-display font-semibold text-[15px] mb-4">
          {existing ? 'Đánh giá của bạn' : 'Viết đánh giá'}
        </h3>
        {isHidden && (
          <p role="status" className="mb-4 rounded-lg border border-warn/25 bg-warn/10 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink-2">
            Đánh giá này đã bị quản trị viên ẩn: chỉ bạn thấy, không tính vào điểm khóa học. Sửa nội dung không làm nó hiện lại.
          </p>
        )}

        {/* Star picker */}
        <div className="flex gap-1 mb-4">
          {[1, 2, 3, 4, 5].map(s => (
            <button
              key={s}
              onMouseEnter={() => setHover(s)}
              onMouseLeave={() => setHover(0)}
              onClick={() => setRating(s)}
              aria-label={`${s} sao`}
              className="cursor-pointer"
            >
              <Star className={cn(
                'w-7 h-7 transition-colors',
                s <= (hover || rating) ? 'fill-accent text-accent' : 'text-line hover:text-ink-3',
              )} />
            </button>
          ))}
          {rating > 0 && (
            <span className="ml-2 font-mono text-[12px] text-accent self-center">
              {['', 'Rất tệ', 'Tệ', 'Bình thường', 'Tốt', 'Xuất sắc'][rating]}
            </span>
          )}
        </div>

        <label htmlFor="review-comment" className="sr-only">Nội dung đánh giá</label>
        <textarea
          id="review-comment"
          value={comment}
          onChange={e => setComment(e.target.value)}
          maxLength={1000}
          rows={3}
          placeholder="Chia sẻ trải nghiệm của bạn về khóa học…"
          className="w-full px-3.5 py-3 text-[14px] bg-bg border border-edge rounded-xl text-ink placeholder:text-ink-3 focus:outline-none focus:border-accent resize-none transition-colors mb-3"
        />

        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] text-ink-3">{comment.length}/1000</span>
          <div className="flex gap-2">
            {existing && !isHidden && (
              <Button size="sm" variant="ghost"
                disabled={deleteMutation.isPending}
                onClick={async () => {
                  if (await askConfirm({ title: 'Xóa đánh giá của bạn?', body: 'Số sao và nhận xét của bạn cho khóa học này sẽ bị xóa.', confirmLabel: 'Xóa đánh giá' })) deleteMutation.mutate();
                }}>
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Xóa đánh giá
              </Button>
            )}
            <Button size="sm"
              disabled={rating === 0 || submitMutation.isPending}
              onClick={() => submitMutation.mutate()}>
              {existing ? 'Cập nhật đánh giá' : 'Đăng đánh giá'}
            </Button>
          </div>
        </div>
        {existing?.reply && <InstructorReply name={instructorName} reply={existing.reply} repliedAt={existing.repliedAt} />}
      </div>
    </div>
  );
}

/* ── Preview modal (UC04) ────────────────────────────────────────── */
function PreviewModal({ lesson, isEnrolled, isFree, onClose }) {
  // Link video chỉ cấp qua endpoint preview (danh sách bài học công khai không chứa link)
  const { data, isLoading, isError } = useQuery({
    queryKey: ['lesson-preview', lesson.id],
    queryFn: () => api.get(`/api/lessons/${lesson.id}/preview`).then(r => r.data),
    staleTime: 60_000,
  });
  const videoUrl = data?.lesson?.videoUrl;

  return (
    <Dialog onClose={onClose} aria-label={`Xem thử: ${lesson.title}`} className="max-w-[760px] rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
          <div>
            <p className="font-mono text-[11px] text-accent uppercase tracking-[0.08em] mb-0.5">● Xem thử miễn phí</p>
            <p className="font-display font-semibold text-[14px] text-ink">{lesson.title}</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Đóng"
            className="w-9 h-9 rounded-lg border border-edge text-ink-3 hover:text-ink hover:bg-bg-2 grid place-items-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="aspect-video bg-black">
          {isLoading ? (
            <div className="w-full h-full grid place-items-center font-mono text-[13px] text-ink-3">Đang tải video…</div>
          ) : videoUrl ? (
            <Mp4Player src={videoUrl} autoPlay />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3">
              <div className="w-14 h-14 rounded-sm border border-edge bg-bg-1 grid place-items-center">
                <Play className="w-7 h-7 text-ink-3" aria-hidden="true" />
              </div>
              <p className="font-mono text-[13px] text-ink-3">
                {isError ? 'Không tải được video xem thử. Đóng và thử lại.' : 'Bài học này chưa có video.'}
              </p>
            </div>
          )}
        </div>
        <div className="px-5 py-3 flex items-center justify-between">
          <span className="font-mono text-[12px] text-ink-3">
            {lesson.duration_minutes ? `${lesson.duration_minutes} phút` : ''}
          </span>
          <span className="text-[12px] text-ink-3">
            {isEnrolled ? 'Bạn đã có khóa này — bấm "Vào học" để học tiếp' : isFree ? 'Đăng ký miễn phí để học cả khóa' : 'Mua khóa học để học cả khóa'}
          </span>
        </div>
    </Dialog>
  );
}

/* ── Skeleton ────────────────────────────────────────────────────── */
function CourseDetailSkeleton() {
  return (
    <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-10 animate-pulse motion-reduce:animate-none" aria-hidden="true">
      <div className="lg:grid lg:grid-cols-[1fr_330px] lg:gap-12">
        <div className="space-y-4">
          <div className="h-3 bg-bg-3 rounded w-1/4" />
          <div className="h-9 bg-bg-3 rounded w-3/4" />
          <div className="h-9 bg-bg-3 rounded w-1/2" />
          <div className="h-4 bg-bg-3 rounded w-full" />
          <div className="h-4 bg-bg-3 rounded w-2/3" />
          <div className="h-24 bg-bg-3 rounded-xl w-full mt-8" />
        </div>
        <div className="mt-10 lg:mt-0">
          <div className="aspect-video bg-bg-3 rounded-xl mb-4" />
          <div className="h-11 bg-bg-3 rounded-lg mb-2" />
          <div className="h-11 bg-bg-3 rounded-lg" />
        </div>
      </div>
    </div>
  );
}
