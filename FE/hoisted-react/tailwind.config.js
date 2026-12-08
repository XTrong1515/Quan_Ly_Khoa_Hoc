/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        // "… Fallback": font hệ thống đã chỉnh số đo cho khớp (src/index.css) → không xô layout khi font tải xong
        sans:    ['Inter', '"Inter Fallback"', 'system-ui', 'sans-serif'],
        display: ['Inter', '"Inter Fallback"', 'system-ui', 'sans-serif'],
        mono:    ['"JetBrains Mono"', '"JetBrains Mono Fallback"', 'ui-monospace', 'monospace'],
      },
      colors: {
        // semantic tokens — wired through CSS variables in src/index.css
        bg:      'rgb(var(--bg) / <alpha-value>)',
        'bg-1':  'rgb(var(--bg-1) / <alpha-value>)',
        'bg-2':  'rgb(var(--bg-2) / <alpha-value>)',
        'bg-3':  'rgb(var(--bg-3) / <alpha-value>)',
        ink:     'rgb(var(--ink) / <alpha-value>)',
        'ink-2': 'rgb(var(--ink-2) / <alpha-value>)',
        'ink-3': 'rgb(var(--ink-3) / <alpha-value>)',
        // --line là bộ ba RGB, --line-a là độ đậm hairline. Trước đây alpha nằm trong --line nên rgb() sai cú pháp
        // và mọi đường viền rơi về currentColor (viền trắng / đen đậm).
        line:    'rgb(var(--line) / calc(var(--line-a) * <alpha-value>))',
        // viền khối đậm (card, nút, ô nhập) — khác `line` (đường chia mảnh bên trong)
        edge:    'rgb(var(--edge) / <alpha-value>)',
        accent:  'rgb(var(--accent) / <alpha-value>)',
        // CTA chính — alias của accent (giữ tên cũ để không phải sửa hàng trăm chỗ)
        pop:     'rgb(var(--pop) / <alpha-value>)',
        'pop-ink': 'rgb(var(--pop-ink) / <alpha-value>)',
        navy:    'rgb(var(--navy) / <alpha-value>)',
        'accent-ink': 'rgb(var(--accent-ink) / <alpha-value>)',
        // raw brand
        js:      '#F7DF1E',
        indigo:  '#6366F1',
        // màu trạng thái đổi theo giao diện để chữ đạt tương phản AA trên nền sáng
        success: 'rgb(var(--success) / <alpha-value>)',
        danger:  'rgb(var(--danger) / <alpha-value>)',
        // chữ đặt TRÊN nền success / danger (trắng ở light, navy ở dark)
        'success-ink': 'rgb(var(--success-ink) / <alpha-value>)',
        'danger-ink':  'rgb(var(--danger-ink) / <alpha-value>)',
        warn:    'rgb(var(--warn) / <alpha-value>)',
      },
      letterSpacing: { tight2: '-0.01em' },
    },
    // Technical Editorial: bo góc vừa phải, nhất quán.
    borderRadius: {
      none: '0', sm: '4px', DEFAULT: '6px', md: '6px', lg: '8px', xl: '10px', '2xl': '12px', '3xl': '16px', full: '9999px',
    },
    // Bóng mềm, rất nhẹ — chỉ để tách lớp (dropdown, modal), không trang trí.
    boxShadow: {
      none: 'none',
      sm:  '0 1px 2px 0 rgb(var(--shadow) / 0.05)',
      DEFAULT: '0 1px 3px 0 rgb(var(--shadow) / 0.08), 0 1px 2px -1px rgb(var(--shadow) / 0.06)',
      md:  '0 4px 12px -2px rgb(var(--shadow) / 0.08), 0 2px 4px -2px rgb(var(--shadow) / 0.05)',
      lg:  '0 10px 24px -6px rgb(var(--shadow) / 0.12), 0 4px 8px -4px rgb(var(--shadow) / 0.06)',
      xl:  '0 18px 40px -12px rgb(var(--shadow) / 0.18)',
      '2xl': '0 28px 60px -18px rgb(var(--shadow) / 0.28)',
      inner: 'inset 0 1px 2px 0 rgb(var(--shadow) / 0.06)',
    },
  },
  plugins: [],
};
