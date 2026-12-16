import { cn } from '@/lib/utils';

/** Nút vuông chỉ có icon — luôn truyền aria-label. */
export function IconButton({ children, className, ...props }) {
  return (
    <button type="button"
      className={cn('press w-[34px] h-[34px] shrink-0 rounded-sm border border-edge bg-bg-1 text-ink hover:bg-bg-2 grid place-items-center', className)}
      {...props}>
      {children}
    </button>
  );
}
