import { Link } from 'react-router-dom';

/**
 * Logo: ô vuông bo góc màu accent + mũi tên "hoist" (đưa lên đầu), chữ Inter đậm vừa.
 * onDark: logo nằm trên nền luôn tối (panel đăng nhập, sidebar console) — không đổi màu theo giao diện sáng / tối.
 */
export function Logo({ size = 17, onDark = false, to = '/', sub }) {
  return (
    <Link to={to}
      className={`inline-flex items-center gap-2.5 ${onDark ? 'text-white hover:text-white' : 'text-ink hover:text-ink'}`}>
      <span className={`grid place-items-center w-8 h-8 shrink-0 rounded-lg
        ${onDark ? 'bg-white text-[#111318]' : 'bg-ink text-bg'}`}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 19V7M6.5 12.5 12 7l5.5 5.5M6 4h12" />
        </svg>
      </span>
      <span className="leading-none">
        <span className="block font-semibold tracking-[-0.02em]" style={{ fontSize: Math.round(size * 1.08) }}>
          Learning<span className={onDark ? 'text-[#6EA8FE]' : 'text-accent'}>JS</span>
        </span>
        {sub && (
          <span className={`block mt-1 font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] ${onDark ? 'text-white/55' : 'text-ink-3'}`}>
            {sub}
          </span>
        )}
      </span>
    </Link>
  );
}
