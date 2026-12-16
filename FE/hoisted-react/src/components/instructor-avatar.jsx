import { cn } from '@/lib/utils';

/** Ảnh đại diện giảng viên, hoặc chữ cái đầu của tên khi chưa có ảnh. Cỡ khung và cỡ chữ đặt qua className. */
export function InstructorAvatar({ instructor, className }) {
  const base = cn('shrink-0 rounded-full', className);
  if (instructor.avatar) {
    return <img src={instructor.avatar} alt="" className={cn(base, 'bg-bg-2 object-cover')} />;
  }
  return (
    <span aria-hidden="true" className={cn(base, 'grid place-items-center bg-accent/10 font-semibold text-accent')}>
      {instructor.name?.trim()?.[0]?.toUpperCase() ?? '?'}
    </span>
  );
}
