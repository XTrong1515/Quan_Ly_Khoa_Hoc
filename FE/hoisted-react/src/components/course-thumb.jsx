import { cn } from '@/lib/utils';
import { formatHours } from '@/lib/format';

// Ảnh bìa tự sinh kiểu "màn hình editor": nền tối ánh màu + ký hiệu mono sáng. Không phụ thuộc giao diện sáng / tối.
export const THUMB_SWATCHES = {
  yellow: { bg: '#1E1B12', ink: '#F2D35B' },
  indigo: { bg: '#131A2E', ink: '#93B6FF' },
  rose:   { bg: '#231519', ink: '#FF9AAE' },
  green:  { bg: '#11201A', ink: '#74E0B4' },
  violet: { bg: '#1B1729', ink: '#C3B4FD' },
  sky:    { bg: '#10202A', ink: '#82D4FA' },
};
const TAG = 'absolute top-2.5 left-2.5 bg-black/55 backdrop-blur-sm font-mono font-medium text-[11px] uppercase tracking-[0.06em] px-1.5 py-0.5 rounded';

/**
 * priority: ảnh là ứng viên LCP (ảnh bìa đầu trang chi tiết khóa học) → tải ngay với
 * fetchpriority="high"; mặc định lazy cho lưới thẻ khóa học dưới màn hình đầu.
 */
export function CourseThumb({ course, className, priority = false }) {
  const thumbUrl = course.thumbnail_url || course.thumbnailUrl;

  if (thumbUrl) {
    return (
      <div className={cn('relative aspect-video rounded-md border border-edge overflow-hidden bg-bg-2', className)}>
        <img
          src={thumbUrl}
          alt={course.title ?? ''}
          width="640"
          height="360"
          className="w-full h-full object-cover"
          {...(priority ? { fetchpriority: 'high' } : { loading: 'lazy' })}
        />
        {course.tag && (
          <span className={cn(TAG, course.tag === 'Free' ? 'text-[#74E0B4]' : 'text-white')}>
            {course.tag}
          </span>
        )}
      </div>
    );
  }

  const sw = THUMB_SWATCHES[course.thumb] || THUMB_SWATCHES.indigo;
  return (
    <div
      className={cn('relative aspect-video rounded-md border border-edge overflow-hidden', className)}
      style={{ backgroundColor: sw.bg }}
    >
      {/* lưới kẻ mảnh + quầng sáng nhẹ theo màu ký hiệu */}
      <div className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:24px_24px]" aria-hidden="true" />
      <div className="absolute inset-0 opacity-25" style={{ background: `radial-gradient(60% 70% at 50% 45%, ${sw.ink}55, transparent 70%)` }} aria-hidden="true" />
      <div className="absolute inset-0 grid place-items-center font-mono font-semibold text-[52px] leading-none tracking-tight" style={{ color: sw.ink }}>
        {/* Khóa chưa đặt ký hiệu → lấy chữ cái đầu của tên, không để ô màu trống */}
        {course.glyph || (course.title ?? '').trim().slice(0, 2).toUpperCase()}
      </div>
      <div className="absolute left-3 right-3 bottom-2.5 flex justify-between items-end font-mono text-[11px] text-white/70">
        {/* Một số payload (giỏ hàng…) không có số bài / thời lượng → không in "undefined lessons" hay "0.0h" */}
        {course.lessons != null ? <span>{course.lessons} bài học</span> : <span />}
        {Number(course.hours) > 0 ? <span>{formatHours(course.hours)}</span> : <span />}
      </div>
      {course.tag && (
        <span className={cn(TAG, course.tag === 'Free' ? 'text-[#74E0B4]' : 'text-white')}>{course.tag}</span>
      )}
    </div>
  );
}
