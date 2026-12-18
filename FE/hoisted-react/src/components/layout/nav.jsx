import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Search, ShoppingCart, Moon, Sun, LogOut, BookOpen, Settings, ChevronDown, X, Heart, Sparkles, GraduationCap, Menu } from 'lucide-react';
import { useState, useRef, useEffect, useId } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Logo } from '../logo.jsx';
import { NotificationsBell } from './notifications-bell.jsx';
import { IconButton } from '@/components/ui/icon-button.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';
import { useCart } from '@/store/cart';
import { useAuth } from '@/store/auth';
import { useTheme } from '@/store/theme';
import { api } from '@/lib/api';
import { formatPrice } from '@/lib/format';
import { returnState } from '@/lib/return-to';
import { cn } from '@/lib/utils';
import { THUMB_SWATCHES } from '@/components/course-thumb.jsx';

// Chỉ trỏ tới route có thật (/paths, /blog, /business chưa tồn tại → từng bị đẩy về trang chủ)
const LINKS = [
  { to: '/courses', label: 'Khóa học' },
  { to: '/assistant', label: 'Trợ lý AI' },
  { to: '/become-instructor', label: 'Giảng dạy' },
];

// Ctrl+K trên Windows / Linux, ⌘K trên máy Apple — cả hai đều được SearchBox bắt
const SHORTCUT = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';

export function Nav() {
  const items = useCart((s) => s.items);
  const { user, role, logout } = useAuth();
  const { mode, toggle } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const { pathname } = location;
  const loginState = returnState(location); // đăng nhập xong quay lại đúng trang đang xem
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false); // menu thu gọn trên điện thoại
  const menuRef = useRef(null);

  useEffect(() => { setMobileOpen(false); }, [pathname]);

  useEffect(() => {
    function handle(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    }
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      menuRef.current?.querySelector('button')?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const handleLogout = () => {
    logout();
    setMenuOpen(false);
    navigate('/');
  };

  const avatarLabel = user?.name?.[0]?.toUpperCase() ?? '?';
  const themeLabel = mode === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';

  return (
    <nav className="relative flex items-center gap-3 lg:gap-7 h-16 px-4 md:px-8 border-b border-edge bg-bg-1 sticky top-0 z-10">
      <Logo />
      <div className="hidden md:flex gap-1.5">
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to}
            className={({ isActive }) =>
              cn('h-[32px] px-2.5 inline-flex items-center rounded-sm border text-[14px] font-semibold whitespace-nowrap transition-colors',
                isActive ? 'bg-bg-2 text-ink border-transparent' : 'border-transparent text-ink-2 hover:text-ink hover:bg-bg-2')}>
            {l.label}
          </NavLink>
        ))}
      </div>

      <SearchBox className="hidden md:block flex-1 max-w-sm ml-auto" />

      <div className="flex items-center gap-1.5 ml-auto md:ml-0">
        <IconButton onClick={toggle} className="hidden sm:grid" title={themeLabel} aria-label={themeLabel}>
          {mode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </IconButton>

        {/* Notifications Bell */}
        <NotificationsBell />

        <Link to="/cart" className="relative" aria-label={items.length ? `Giỏ hàng (${items.length} khóa học)` : 'Giỏ hàng'}>
          <IconButton title="Giỏ hàng" tabIndex={-1} aria-hidden="true"><ShoppingCart className="w-4 h-4" /></IconButton>
          {items.length > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-accent-ink font-mono font-medium text-[11px] grid place-items-center ring-2 ring-bg-1">
              {items.length}
            </span>
          )}
        </Link>

        {role === 'guest' ? (
          <div className="hidden sm:flex items-center gap-1.5">
            <Link to="/login" state={loginState} className="press h-[32px] px-3 inline-flex items-center text-[13px] font-semibold rounded-sm border border-edge bg-bg-1 text-ink hover:bg-bg-2 whitespace-nowrap">
              Đăng nhập
            </Link>
            <Link to="/register" state={loginState} className="press h-[32px] px-3 inline-flex items-center text-[13px] font-semibold rounded-md bg-accent text-accent-ink hover:bg-accent/90 whitespace-nowrap">
              Đăng ký
            </Link>
          </div>
        ) : (
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="flex items-center gap-1 rounded-sm"
              title={user?.name}
              aria-label={`Menu tài khoản ${user?.name ?? ''}`.trim()}
              aria-expanded={menuOpen}
            >
              {user?.avatar ? (
                <img src={user.avatar} alt={user.name} width="32" height="32"
                  className="w-8 h-8 rounded-sm object-cover shrink-0 border border-edge" />
              ) : (
                <div
                  className="w-8 h-8 rounded-full bg-accent/15 text-accent grid place-items-center text-xs font-semibold shrink-0"
                >
                  {avatarLabel}
                </div>
              )}
              <ChevronDown className={cn(
                'w-3.5 h-3.5 text-ink-3 transition-transform duration-200',
                menuOpen && 'rotate-180',
              )} />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-11 w-52 rounded-xl border border-edge bg-bg-1 shadow-xl py-1.5 z-50">
                <div className="px-4 py-3 border-b border-line">
                  <div className="flex items-center gap-2.5">
                    {user?.avatar ? (
                      <img src={user.avatar} alt={user.name} width="32" height="32" fetchpriority="low"
                        className="w-8 h-8 rounded-sm object-cover shrink-0 border border-edge" />
                    ) : (
                      <div
                        className="w-8 h-8 rounded-full bg-accent/15 text-accent grid place-items-center text-xs font-semibold shrink-0"
                      >
                        {avatarLabel}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-ink truncate leading-tight">{user?.name}</p>
                      <p className="text-[11px] text-ink-3 truncate font-mono">{user?.email}</p>
                    </div>
                  </div>
                </div>

                <div className="py-1">
                  <MenuItem to="/me" icon={BookOpen} onClick={() => setMenuOpen(false)}>
                    Khóa học của tôi
                  </MenuItem>
                  <MenuItem to="/me/wishlist" icon={Heart} onClick={() => setMenuOpen(false)}>
                    Khóa học yêu thích
                  </MenuItem>
                  <MenuItem to="/assistant" icon={Sparkles} onClick={() => setMenuOpen(false)}>
                    Trợ lý AI
                  </MenuItem>
                  <MenuItem to="/me/profile" icon={Settings} onClick={() => setMenuOpen(false)}>
                    Cài đặt tài khoản
                  </MenuItem>
                  {role === 'user' && (
                    <MenuItem to="/become-instructor" icon={GraduationCap} onClick={() => setMenuOpen(false)}>
                      Trở thành giảng viên
                    </MenuItem>
                  )}
                  {role === 'instructor' && (
                    <MenuItem to="/instructor" onClick={() => setMenuOpen(false)} accent>
                      ✎ Khu vực giảng viên
                    </MenuItem>
                  )}
                  {role === 'admin' && (
                    <MenuItem to="/admin" onClick={() => setMenuOpen(false)} accent>
                      ⚙ Khu vực quản trị
                    </MenuItem>
                  )}
                </div>

                <div className="border-t border-line pt-1">
                  <button
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 px-4 py-2 text-[13px] text-danger hover:bg-bg-2 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    Đăng xuất
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <IconButton
          onClick={() => setMobileOpen((v) => !v)}
          className="md:hidden"
          aria-label={mobileOpen ? 'Đóng menu' : 'Mở menu'}
          aria-expanded={mobileOpen}
          aria-controls="mobile-nav"
        >
          {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
        </IconButton>
      </div>

      {mobileOpen && (
        <div id="mobile-nav" className="md:hidden absolute top-full inset-x-0 bg-bg-1 border-b border-edge p-4 space-y-2">
          <SearchBox className="w-full mb-2" />
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to}
              className={({ isActive }) => cn(
                'flex items-center h-11 px-3 rounded-sm border text-[14px] font-semibold',
                isActive ? 'bg-bg-2 text-ink border-transparent' : 'border-transparent text-ink-2 hover:bg-bg-2',
              )}>
              {l.label}
            </NavLink>
          ))}
          <button
            onClick={toggle}
            className="sm:hidden w-full flex items-center gap-2.5 h-11 px-3 rounded-lg text-[14px] font-medium text-ink-2 hover:bg-bg-2"
          >
            {mode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {themeLabel}
          </button>
          {role === 'guest' && (
            <div className="sm:hidden grid grid-cols-2 gap-2 pt-2 border-t border-line">
              <Link to="/login" state={loginState} className="press h-11 inline-flex items-center justify-center text-[14px] font-semibold rounded-sm border border-edge bg-bg-1 text-ink">
                Đăng nhập
              </Link>
              <Link to="/register" state={loginState} className="press h-11 inline-flex items-center justify-center text-[14px] font-semibold rounded-md bg-accent text-accent-ink hover:bg-accent/90">
                Đăng ký
              </Link>
            </div>
          )}
        </div>
      )}
    </nav>
  );
}

/* ── Search box with live dropdown ─────────────────────────────── */
function SearchBox({ className }) {
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const containerRef = useRef(null);
  const listId = useId(); // ô tìm kiếm có 2 bản (desktop + menu điện thoại)

  const [value, setValue] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(value.trim()), 300);
    return () => clearTimeout(t);
  }, [value]);

  useEffect(() => {
    function handle(e) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    document.addEventListener('keydown', handle);
    return () => document.removeEventListener('keydown', handle);
  }, []);

  useEffect(() => {
    function handle(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
        setActiveIdx(-1);
      }
    }
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, []);

  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['nav-search', debounced],
    queryFn: () =>
      api.get('/api/courses', { params: { search: debounced, limit: 6, page: 1 } }).then(r => r.data),
    enabled: debounced.length >= 2,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

  const courses = data?.courses ?? [];
  const total = data?.total ?? 0;
  const showDropdown = open && debounced.length >= 2;

  const commit = (slug) => {
    navigate(`/courses/${slug}`);
    setValue('');
    setOpen(false);
    setActiveIdx(-1);
    inputRef.current?.blur();
  };

  const commitSearch = () => {
    if (!value.trim()) return;
    navigate(`/courses?search=${encodeURIComponent(value.trim())}`);
    setValue('');
    setOpen(false);
    setActiveIdx(-1);
    inputRef.current?.blur();
  };

  const handleKeyDown = (e) => {
    if (!showDropdown) {
      if (e.key === 'Enter') commitSearch();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx(i => Math.min(i + 1, courses.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx(i => Math.max(i - 1, -1));
    } else if (e.key === 'Enter') {
      if (activeIdx >= 0 && courses[activeIdx]) {
        commit(courses[activeIdx].slug);
      } else {
        commitSearch();
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
      setActiveIdx(-1);
      inputRef.current?.blur();
    }
  };

  // Esc khi focus đang ở nút trong danh sách (ô nhập tự xử lý ở handleKeyDown)
  const handleEscape = (e) => {
    if (e.key !== 'Escape' || !showDropdown || e.target === inputRef.current) return;
    inputRef.current?.focus();
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={cn('relative', className)} onKeyDown={handleEscape}>
      <Search className="absolute left-3 top-3 w-4 h-4 text-ink-3 pointer-events-none z-10" />
      <input
        ref={inputRef}
        value={value}
        onChange={e => { setValue(e.target.value); setOpen(true); setActiveIdx(-1); }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        className="input pl-10 pr-16 w-full"
        aria-label="Tìm khóa học"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        aria-controls={showDropdown && courses.length ? listId : undefined}
        aria-activedescendant={showDropdown && activeIdx >= 0 ? `${listId}-${activeIdx}` : undefined}
        placeholder="Tìm khóa học, giảng viên…"
        autoComplete="off"
      />
      {value ? (
        <button
          onClick={() => { setValue(''); setOpen(false); inputRef.current?.focus(); }}
          aria-label="Xóa từ khóa tìm kiếm"
          className="absolute right-3 top-[11px] p-0.5 text-ink-3 hover:text-ink transition-colors">
          <X className="w-3.5 h-3.5" />
        </button>
      ) : (
        <span className="absolute right-2 top-[9px] font-mono text-[11px] font-semibold text-ink-2 bg-bg-2 border border-edge/40 rounded-sm px-1 leading-[16px] pointer-events-none">
          {SHORTCUT}
        </span>
      )}

      {showDropdown && (
        <div className="absolute top-[calc(100%+6px)] left-0 right-0 bg-bg border border-edge rounded-xl shadow-2xl overflow-hidden z-50">
          {isFetching && courses.length === 0 && (
            <p className="px-4 py-3 font-mono text-[12px] text-ink-3">Đang tìm…</p>
          )}
          {isError && courses.length === 0 && (
            <QueryError className="border-0 rounded-none shadow-none p-4" message="Chưa tìm được lúc này." onRetry={refetch} />
          )}
          {!isFetching && !isError && courses.length === 0 && (
            <p className="px-4 py-3 font-mono text-[12px] text-ink-3">
              Không có khóa học nào khớp "{debounced}"
            </p>
          )}
          {courses.length > 0 && <div id={listId} role="listbox" aria-label="Khóa học gợi ý">{courses.map((c, i) => (
            <button
              key={c.id}
              id={`${listId}-${i}`}
              type="button"
              role="option"
              aria-selected={i === activeIdx}
              tabIndex={-1}
              onClick={() => commit(c.slug)}
              className={cn(
                'w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors border-b border-line last:border-0',
                i === activeIdx ? 'bg-bg-2' : 'hover:bg-bg-2',
              )}>
              <MiniThumb course={c} />
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-medium text-ink truncate leading-snug">{c.title}</p>
                <p className="text-[12px] text-ink-3 truncate">{c.instructor_name}</p>
              </div>
              <span className={cn(
                'font-mono text-[11px] shrink-0',
                Number(c.price) === 0 ? 'text-success' : 'text-ink-3',
              )}>
                {formatPrice(c.price)}
              </span>
            </button>
          ))}</div>}
          <button
            type="button"
            onClick={commitSearch}
            className="w-full flex items-center justify-center gap-1.5 px-4 py-2.5 text-[13px] text-accent font-medium hover:bg-bg-2 transition-colors border-t border-line">
            <Search className="w-3.5 h-3.5" />
            {total > courses.length
              ? `Xem tất cả ${total} kết quả cho "${debounced}"`
              : `Tìm kiếm "${debounced}"`}
          </button>
        </div>
      )}
    </div>
  );
}

/* ── Mini thumbnail 36×36 for dropdown rows ────────────────────── */
function MiniThumb({ course }) {
  const url = course.thumbnail_url || course.thumbnailUrl;
  if (url) {
    return <img src={url} alt="" width="36" height="36" fetchpriority="low" className="w-9 h-9 rounded object-cover shrink-0 border border-edge" />;
  }
  const sw = THUMB_SWATCHES[course.thumb] ?? THUMB_SWATCHES.indigo;
  return (
    <div className="w-9 h-9 rounded-md shrink-0 grid place-items-center font-mono font-semibold text-[13px]"
      style={{ background: sw.bg, color: sw.ink }}>
      {course.glyph ?? course.title?.[0] ?? '?'}
    </div>
  );
}

function MenuItem({ to, icon: Icon, onClick, accent, children }) {
  return (
    <Link
      to={to}
      onClick={onClick}
      className={cn(
        'flex items-center gap-2.5 px-4 py-2 text-[13px] transition-colors hover:bg-bg-2',
        accent ? 'text-accent' : 'text-ink-2 hover:text-ink',
      )}
    >
      {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
      {children}
    </Link>
  );
}
