import { cn } from '@/lib/utils';
import { Children, cloneElement, forwardRef, isValidElement, useId } from 'react';

export const Input = forwardRef(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn('input', className)} {...props} />;
});

/** Nhãn gắn với ô nhập (htmlFor/id) và lỗi gắn qua aria-describedby khi Field bọc đúng một control. */
export function Field({ label, trailing, children, error }) {
  const autoId = useId();
  const single = Children.count(children) === 1 && isValidElement(children) ? children : null;
  const id = single ? (single.props.id ?? autoId) : undefined;
  const errorId = `${autoId}-error`;
  const control = single
    ? cloneElement(single, { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? errorId : undefined })
    : children;
  return (
    <div>
      <div className="flex justify-between mb-1.5">
        <label htmlFor={id} className="text-[13px] font-medium text-ink-2">{label}</label>
        {trailing && <span className="text-xs font-medium text-accent">{trailing}</span>}
      </div>
      {control}
      {error && <p id={errorId} className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}
