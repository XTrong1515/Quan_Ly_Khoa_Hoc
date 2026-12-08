import { cn } from '@/lib/utils';
import { forwardRef } from 'react';

export const Input = forwardRef(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn('input', className)} {...props} />;
});

export function Field({ label, trailing, children, error }) {
  return (
    <div>
      <div className="flex justify-between mb-1.5">
        <label className="text-[13px] font-medium text-ink-2">{label}</label>
        {trailing && <span className="text-xs font-medium text-accent">{trailing}</span>}
      </div>
      {children}
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}
