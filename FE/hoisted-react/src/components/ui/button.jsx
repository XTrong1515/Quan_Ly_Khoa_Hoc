import { cn } from '@/lib/utils';

// Technical Editorial: nút đặc màu accent, nút viền mảnh, nút chữ — chỉ đổi màu khi hover, không nhảy vị trí.
const VARIANTS = {
  primary: 'press bg-accent text-accent-ink border border-transparent shadow-sm hover:bg-accent/90',
  ghost:   'press bg-bg-1 text-ink border border-edge shadow-sm hover:bg-bg-2',
  quiet:   'press bg-transparent text-ink-2 border border-transparent hover:text-ink hover:bg-bg-2',
};
const SIZES = {
  sm: 'h-[30px] px-3 text-[12.5px] rounded-md',
  md: 'h-[38px] px-4 text-[13.5px] rounded-md',
  lg: 'h-[46px] px-5 text-sm rounded-md',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  children,
  ...props
}) {
  return (
    <button
      className={cn(
        'inline-flex items-center gap-2 font-sans font-medium whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
