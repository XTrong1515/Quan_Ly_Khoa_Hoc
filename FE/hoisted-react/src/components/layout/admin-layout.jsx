import { useState, Suspense } from 'react';
import { Link, useLocation, Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard, BookOpen, Tag, Users,
  ShoppingCart, Star, LogOut, ArrowLeft, Menu, X, GraduationCap, Wallet, UserCircle, Banknote, UserPlus, Sparkles, MessageCircleQuestion,
} from 'lucide-react';
import { api } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { cn } from '@/lib/utils';
import { useAuth } from '@/store/auth';
import { NotificationsBell } from './notifications-bell.jsx';
import { PageFallback } from '@/components/page-fallback.jsx';
import { Dialog } from '@/components/ui/dialog.jsx';
import { Logo } from '@/components/logo.jsx';
import { ChatWidget } from '@/components/ai/chat-widget.jsx';
import { useWorkQueue } from '@/components/admin/work-queue.jsx';
import { ASSISTANTS } from '@/components/ai/assistants.js';

const ADMIN_NAV = [
  {
    label: 'Vận hành',
    items: [
      { to: '/admin',        label: 'Tổng quan', icon: LayoutDashboard, exact: true },
      { to: '/admin/orders', label: 'Đơn hàng',  icon: ShoppingCart },
      { to: '/admin/payouts', label: 'Chi trả GV', icon: Banknote },
    ],
  },
  {
    label: 'Nội dung',
    items: [
      { to: '/admin/courses',    label: 'Khóa học', icon: BookOpen },
      { to: '/admin/categories', label: 'Danh mục', icon: Tag },
      { to: '/admin/reviews',    label: 'Đánh giá', icon: Star },
    ],
  },
  {
    label: 'Người dùng',
    items: [
      { to: '/admin/users', label: 'Người dùng', icon: Users },
      { to: '/admin/instructor-applications', label: 'Đơn giảng viên', icon: UserPlus },
    ],
  },
];

const INSTRUCTOR_NAV = [
  {
    label: 'Giảng dạy',
    items: [
      { to: '/instructor',         label: 'Tổng quan', icon: LayoutDashboard, exact: true },
      { to: '/instructor/courses', label: 'Khóa học của tôi', icon: GraduationCap },
      { to: '/instructor/questions', label: 'Câu hỏi học viên', icon: MessageCircleQuestion },
      { to: '/instructor/reviews', label: 'Đánh giá', icon: Star },
      { to: '/instructor/assistant', label: 'Trợ lý AI', icon: Sparkles },
      { to: '/instructor/revenue', label: 'Doanh thu', icon: Wallet },
      { to: '/instructor/profile', label: 'Hồ sơ & nhận tiền', icon: UserCircle },
    ],
  },
];

function getInitials(name) {
  return (name || '?').split(' ').map(w => w[0]).join('').slice(-2).toUpperCase();
}

// Sidebar theo giao diện sáng / tối: nền bg-1, mục đang mở nền bg-2 + icon accent (kiểu sidebar tài liệu / IDE).
function Sidebar({ pathname, user, logout, onNavigate, navGroups, home, consoleLabel, roleLabel, badges, bell }) {
  return (
    <div className="flex flex-col h-full bg-bg-1 text-ink">
      {/* Brand */}
      <div className="flex items-center justify-between gap-2 pl-5 pr-3 h-16 border-b border-edge">
        <div onClickCapture={onNavigate}><Logo to={home} size={16} sub={consoleLabel} /></div>
        {bell}
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-5 overflow-y-auto space-y-6" aria-label={`Điều hướng ${roleLabel}`}>
        {navGroups.map((group) => (
          <div key={group.label}>
            <p className="font-mono text-[11px] font-medium text-ink-3 uppercase tracking-[0.08em] px-3 mb-1.5">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map(({ to, label, icon: Icon, exact }) => {
                const active = exact ? pathname === to : pathname.startsWith(to);
                return (
                  <Link
                    key={to}
                    to={to}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'group flex items-center gap-2.5 px-3 py-[7px] rounded-md text-[14px] font-medium transition-colors',
                      active
                        ? 'bg-bg-2 text-ink'
                        : 'text-ink-2 hover:bg-bg-2 hover:text-ink',
                    )}
                  >
                    <Icon className={cn('w-4 h-4 shrink-0', active ? 'text-accent' : 'text-ink-3 group-hover:text-ink-2')} aria-hidden="true" />
                    {label}
                    {badges?.[to] > 0 && (
                      <span className="ml-auto min-w-[20px] rounded-full bg-accent px-1.5 text-center text-[11px] font-semibold leading-[18px] tabular-nums text-accent-ink">
                        {badges[to] > 99 ? '99+' : badges[to]}<span className="sr-only"> mục đang chờ</span>
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* User footer */}
      <div className="px-3 pb-4 border-t border-edge pt-3 space-y-1">
        <div className="flex items-center gap-2.5 px-2 py-1.5">
          <div className="w-8 h-8 shrink-0 rounded-full bg-accent/15 text-accent grid place-items-center text-[12px] font-semibold select-none">
            {getInitials(user?.name ?? user?.email ?? 'A')}
          </div>
          <div className="min-w-0">
            <p className="font-medium text-[13px] text-ink truncate">
              {user?.name ?? user?.email}
            </p>
            <p className="text-[12px] text-ink-3">{roleLabel}</p>
          </div>
        </div>
        <Link
          to="/"
          className="w-full flex items-center gap-2.5 px-3 h-8 rounded-md text-ink-2 text-[13px] font-medium hover:bg-bg-2 hover:text-ink transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Về trang chủ
        </Link>
        <button
          onClick={logout}
          className="w-full flex items-center gap-2.5 px-3 h-8 rounded-md text-ink-2 text-[13px] font-medium hover:bg-danger/10 hover:text-danger transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" /> Đăng xuất
        </button>
      </div>
    </div>
  );
}

function ConsoleLayout({ navGroups, home, consoleLabel, roleLabel, assistant, badges }) {
  const { pathname } = useLocation();
  const { logout, user } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const shell = { navGroups, home, consoleLabel, roleLabel, badges };

  return (
    <div className="flex min-h-dvh">
      {/* ── Sidebar (desktop) ── */}
      {/* z-30: bảng thông báo mở từ chuông tràn sang phần nội dung */}
      <aside className="w-[240px] shrink-0 border-r border-edge sticky top-0 z-30 h-dvh hidden lg:block">
        <Sidebar pathname={pathname} user={user} logout={logout} bell={<NotificationsBell align="left" allHref={`${home}/notifications`} />} {...shell} />
      </aside>

      {/* ── Sidebar (mobile drawer) ── */}
      {mobileOpen && (
        // overflow-visible: nút đóng nằm ngoài mép phải ngăn kéo
        <Dialog onClose={() => setMobileOpen(false)} aria-label="Menu điều hướng"
          className="m-0 h-dvh max-h-none w-[260px] max-w-none rounded-none border-0 border-r shadow-none overflow-visible">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Đóng menu"
              className="absolute top-4 -right-12 w-9 h-9 rounded-sm bg-bg-1 border border-edge shadow-sm text-ink grid place-items-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <Sidebar
              pathname={pathname}
              user={user}
              logout={logout}
              onNavigate={() => setMobileOpen(false)}
              {...shell}
            />
        </Dialog>
      )}

      {/* ── Main content ── */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile top bar */}
        <div className="lg:hidden sticky top-0 z-40 flex items-center gap-3 h-14 px-4 border-b border-edge bg-bg-1">
          <button
            onClick={() => setMobileOpen(true)}
            aria-label="Mở menu"
            className="w-9 h-9 rounded-lg border border-edge text-ink-2 grid place-items-center cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>
          <p className="font-semibold text-[17px] tracking-[-0.02em] leading-none text-ink">
            Learning<span className="text-accent">JS</span>
            <span className="font-mono font-medium uppercase tracking-[0.08em] text-ink-3 text-[11px] ml-2">{roleLabel}</span>
          </p>
          <div className="ml-auto"><NotificationsBell allHref={`${home}/notifications`} /></div>
        </div>

        <main className="flex-1 min-w-0 overflow-auto">
          <Suspense fallback={<PageFallback />}><Outlet /></Suspense>
        </main>
      </div>
      {assistant && <ChatWidget assistant={assistant} />}
    </div>
  );
}

export function AdminLayout() {
  const { data } = useWorkQueue();
  const badges = {
    '/admin/orders': data && data.paymentIssues + data.cancelRequests,
    '/admin/courses': data?.courseReviews,
    '/admin/instructor-applications': data?.applications,
    '/admin/payouts': data?.payoutsToTransfer,
  };
  return <ConsoleLayout badges={badges} navGroups={ADMIN_NAV} home="/admin" consoleLabel="Quản trị" roleLabel="admin" />;
}

export function InstructorLayout() {
  const { data } = useQuery({
    queryKey: ['instructor-question-summary'],
    queryFn: () => api.get('/api/instructor/questions/summary').then((r) => r.data),
    ...LIVE,
  });
  return <ConsoleLayout badges={{ '/instructor/questions': data?.open }} navGroups={INSTRUCTOR_NAV} home="/instructor" consoleLabel="Giảng viên" roleLabel="giảng viên" assistant={ASSISTANTS.instructor} />;
}
