import { useState, Fragment } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Search, Plus, Lock, Unlock, MonitorSmartphone,
  ChevronDown, ChevronUp, BookOpen, X, Eye, EyeOff, PlayCircle, AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Dialog, confirmDiscard } from '@/components/ui/dialog.jsx';
import { StatusBadge } from '@/components/ui/status-badge.jsx';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';
import { api, apiMessage } from '@/lib/api';
import { ExportButtons } from '@/components/admin/export-buttons.jsx';
import { LIVE } from '@/lib/live';
import { formatVND } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useAuth } from '@/store/auth';

/* ── Avatar helpers ─────────────────────────────────────────────── */
// Pastel nhạt — chữ tối (navy) trên mọi ô đạt ≥ 4.5:1
const COLORS = ['#DCE6FF','#D5EFE4','#FBE6C6','#F1DCF4','#D7EEF8','#FDE0DA','#E4DFFF','#E2EBD3'];
const avatarColor = (name) => COLORS[[...(name||'')].reduce((a,c) => a+c.charCodeAt(0),0) % COLORS.length];
const initials    = (name) => (name||'?').split(' ').map(w=>w[0]).join('').slice(-2).toUpperCase();

/* ── Role badge ─────────────────────────────────────────────────── */
const ROLE_CFG = {
  ADMIN:      { label: 'Admin',      color: 'text-accent-ink bg-accent' },
  INSTRUCTOR: { label: 'Giảng viên', color: 'text-accent bg-accent/10' },
  USER:       { label: 'Học viên',   color: 'text-ink-2 bg-bg-2' },
};
const ROLE_OPTIONS = [['USER', 'Học viên'], ['INSTRUCTOR', 'Giảng viên'], ['ADMIN', 'Admin']];
function RoleBadge({ role }) {
  const cfg = ROLE_CFG[role] ?? ROLE_CFG.USER;
  return <span className={cn('inline-flex font-mono text-[11px] font-medium px-1.5 py-0.5 rounded-sm border border-edge uppercase whitespace-nowrap', cfg.color)}>{cfg.label}</span>;
}

/* ── Queries ────────────────────────────────────────────────────── */
function useUsers(params) {
  return useQuery({
    queryKey: ['admin-users', params],
    queryFn: () => api.get('/api/admin/users', { params }).then(r => r.data),
    ...LIVE,
  });
}
function useUserEnrollments(userId) {
  return useQuery({
    queryKey: ['admin-user-enrollments', userId],
    queryFn: () => api.get(`/api/admin/users/${userId}/enrollments`).then(r => r.data),
    enabled: !!userId,
    ...LIVE,
  });
}

function useUserVideoAccess(userId) {
  return useQuery({
    queryKey: ['admin-user-video-access', userId],
    queryFn: () => api.get('/api/admin/video-access', { params: { userId } }).then(r => r.data),
    enabled: !!userId,
    ...LIVE,
  });
}

function useUserSessions(userId) {
  return useQuery({
    queryKey: ['admin-user-sessions', userId],
    queryFn: () => api.get(`/api/admin/users/${userId}/sessions`).then(r => r.data),
    enabled: !!userId,
    ...LIVE,
  });
}

/* ── Page ───────────────────────────────────────────────────────── */
export default function AdminUsersPage() {
  const qc = useQueryClient();
  const [search,     setSearch]     = useState('');
  const [role,       setRole]       = useState('');
  const [status,     setStatus]     = useState('');
  const [sort,       setSort]       = useState('newest');
  const [page,       setPage]       = useState(1);
  const [selected,   setSelected]   = useState(new Set());
  const [expandedId, setExpandedId] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  // Thao tác cần xác nhận: { kind: 'lock', ids } | { kind: 'role', user, role }
  const [pending, setPending] = useState(null);
  const meId = useAuth((s) => s.user?.id);

  const params = { search, role, status, sort, page, limit: 20 };
  const { data, isLoading, isLoadingError: isError, refetch } = useUsers(params);
  const users      = data?.users      ?? [];
  const totalPages = data?.totalPages ?? 1;
  const total      = data?.total      ?? 0;
  const stats      = data?.stats      ?? {};

  const invalidate = () => { qc.invalidateQueries({ queryKey: ['admin-users'] }); setSelected(new Set()); };

  /* ── Mutations ── */
  const statusMutation = useMutation({
    mutationFn: ({ id, status: s }) => api.put(`/api/admin/users/${id}/status`, { status: s }),
    onSuccess: () => { setPending(null); toast.success('Đã đổi trạng thái tài khoản'); invalidate(); },
    onError:   (err) => toast.error(apiMessage(err, 'Chưa đổi được trạng thái tài khoản. Thử lại sau giây lát.')),
  });

  const roleMutation = useMutation({
    mutationFn: ({ id, role: r }) => api.put(`/api/admin/users/${id}/role`, { role: r }),
    onSuccess: () => { setPending(null); toast.success('Đã cập nhật vai trò'); invalidate(); },
    onError:   (err) => toast.error(apiMessage(err, 'Chưa đổi được vai trò. Thử lại sau giây lát.')),
  });

  const bulkMutation = useMutation({
    mutationFn: ({ ids, action }) => api.post('/api/admin/users/bulk', { ids: [...ids], action }),
    onSuccess: (d) => { setPending(null); toast.success(`Đã cập nhật ${d.data.affected} người dùng`); invalidate(); },
    onError:   (err) => toast.error(apiMessage(err, 'Chưa cập nhật được các tài khoản đã chọn. Thử lại sau giây lát.')),
  });

  // Khóa (một hoặc nhiều) và nâng / hạ quyền quản trị phải xác nhận; mở khóa, đổi Học viên ↔ Giảng viên thì làm ngay
  const requestRole = (u, r) => {
    if (r === u.role) return;
    if (r === 'ADMIN' || u.role === 'ADMIN') setPending({ kind: 'role', user: u, role: r });
    else roleMutation.mutate({ id: u.id, role: r });
  };
  const requestStatus = (u) => {
    if (u.status === 'ACTIVE') setPending({ kind: 'lock', ids: [u.id] });
    else statusMutation.mutate({ id: u.id, status: 'ACTIVE' });
  };
  const confirmPending = () => {
    if (pending.kind === 'role') roleMutation.mutate({ id: pending.user.id, role: pending.role });
    else if (pending.ids.length === 1) statusMutation.mutate({ id: pending.ids[0], status: 'LOCKED' });
    else bulkMutation.mutate({ ids: pending.ids, action: 'LOCK' });
  };

  /* ── Selection ── */
  const toggleSelect = (id) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll    = () => setSelected(prev => prev.size === users.length ? new Set() : new Set(users.map(u => u.id)));

  return (
    <div className="p-5 sm:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="display text-[32px]">Quản lý người dùng</h1>
        </div>
        <div className="flex items-center gap-2">
          <ExportButtons path="/api/admin/users/export" name="Nguoi-dung" params={{ search, role, status }} />
          <button
            onClick={() => setShowCreate(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-accent text-accent-ink text-[13px] font-semibold press border border-edge">
            <Plus className="w-3.5 h-3.5" /> Thêm người dùng
          </button>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        {[
          { label: 'Tổng người dùng',    value: stats.totalUsers,    delta: null,    positive: true  },
          { label: 'Học viên mới tháng', value: stats.newThisMonth,  delta: null,    positive: true  },
          { label: 'Giảng viên',         value: stats.instructors,   delta: null,    positive: true  },
          { label: 'Admin',              value: stats.admins,        delta: null,    positive: true  },
          { label: 'Đã khóa',            value: stats.locked,        delta: null,    positive: false },
        ].map(({ label, value, positive }) => (
          <div key={label} className="card p-5 transition-colors">
            <div className="flex items-center gap-1.5 mb-2">
              <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', positive ? 'bg-success' : 'bg-danger')} aria-hidden="true" />
              <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">{label}</p>
            </div>
            <p className="font-mono font-semibold tracking-tight text-[26px] text-ink leading-none tabular-nums">
              {value != null ? Number(value).toLocaleString() : '—'}
            </p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-3" />
          <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
            aria-label="Tìm người dùng theo tên hoặc email" placeholder="Tìm tên, email…"
            className="field pl-9 pr-3 text-[12px]" />
        </div>
        {[
          { label: 'Lọc theo vai trò', value: role,   set: v => { setRole(v); setPage(1); },   opts: [['','Mọi vai trò'], ...ROLE_OPTIONS] },
          { label: 'Lọc theo trạng thái', value: status, set: v => { setStatus(v); setPage(1); }, opts: [['','Mọi trạng thái'],['ACTIVE','Hoạt động'],['LOCKED','Khóa']] },
          { label: 'Sắp xếp', value: sort,   set: v => { setSort(v); setPage(1); },   opts: [['newest','Mới nhất'],['oldest','Cũ nhất'],['name','Tên A-Z'],['spent','Chi nhiều nhất']] },
        ].map(({ label, value, set, opts }, i) => (
          <select key={i} aria-label={label} value={value} onChange={e => set(e.target.value)}
            className="field w-auto text-[12px]">
            {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        ))}
        {total > 0 && <span className="font-mono text-[11px] text-ink-3 ml-auto">{total.toLocaleString()} kết quả</span>}
      </div>

      {/* Bulk action bar */}
      {selected.size > 0 && (
        <div className="flex items-center gap-3 mb-4 px-4 py-2.5 bg-bg-2 border border-edge rounded-lg">
          <span className="font-mono text-[12px] text-ink-2">{selected.size} đã chọn</span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              disabled={bulkMutation.isPending}
              onClick={() => bulkMutation.mutate({ ids: selected, action: 'UNLOCK' })}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-edge text-[12px] text-ink-2 hover:bg-bg-3 transition-colors disabled:opacity-50">
              <Unlock className="w-3.5 h-3.5" /> Mở khóa
            </button>
            <button
              disabled={bulkMutation.isPending}
              onClick={() => {
                const ids = [...selected].filter((id) => id !== meId);
                if (!ids.length) toast.error('Bạn không thể tự khóa tài khoản của mình.');
                else setPending({ kind: 'lock', ids });
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-danger/10 text-danger text-[12px] hover:bg-danger/20 transition-colors disabled:opacity-50">
              <Lock className="w-3.5 h-3.5" /> Khóa
            </button>
            <button onClick={() => setSelected(new Set())}
              className="w-7 h-7 rounded grid place-items-center text-ink-3 hover:text-ink hover:bg-bg-3 transition-colors">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="card overflow-x-auto mb-5">
        <table className="w-full min-w-[820px] text-[13px]">
          <thead>
            <tr className="border-b border-line bg-bg-2">
              <th className="px-3 py-2.5 w-8">
                <input type="checkbox"
                  checked={users.length > 0 && selected.size === users.length}
                  onChange={toggleAll} aria-label="Chọn tất cả người dùng trên trang" className="w-4 h-4 accent-accent" />
              </th>
              {['Người dùng','Vai trò','Khóa học','Tổng chi','Tham gia','Trạng thái',''].map(h => (
                <th key={h} className="px-3 py-2.5 text-left font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {isLoading && (
              <tr><td colSpan={8} className="px-3 py-8 text-center font-mono text-[12px] text-ink-3">Đang tải…</td></tr>
            )}
            {isError && <QueryError colSpan={8} message="Không tải được danh sách người dùng." onRetry={refetch} />}
            {!isLoading && !isError && users.length === 0 && (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-[13px] text-ink-3">{search || role || status ? 'Không có người dùng nào khớp bộ lọc. Thử đổi từ khóa hoặc bỏ bớt bộ lọc.' : 'Chưa có người dùng nào.'}</td></tr>
            )}
            {users.map(u => (
              <Fragment key={u.id}>
                <UserRow
                  user={u}
                  isSelf={u.id === meId}
                  selected={selected.has(u.id)}
                  expanded={expandedId === u.id}
                  onSelect={() => toggleSelect(u.id)}
                  onToggleExpand={() => setExpandedId(expandedId === u.id ? null : u.id)}
                  onToggleStatus={() => requestStatus(u)}
                  onChangeRole={(r) => requestRole(u, r)}
                  isUpdating={statusMutation.isPending || roleMutation.isPending}
                />
                {expandedId === u.id && (
                  <tr className="bg-bg-2">
                    <td colSpan={8} className="px-3 py-3">
                      <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-3 mb-2">Khóa học đã đăng ký</p>
                      <UserEnrollmentsPanel userId={u.id} />
                      <UserSessionsPanel userId={u.id} />
                      <UserVideoAccessPanel userId={u.id} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(p => p-1)}>←</Button>
          <span className="font-mono text-[13px] text-ink-2">{page} / {totalPages}</span>
          <Button size="sm" variant="ghost" disabled={page >= totalPages} onClick={() => setPage(p => p+1)}>→</Button>
        </div>
      )}

      {pending && (
        <PendingConfirm
          action={pending}
          users={users}
          busy={statusMutation.isPending || roleMutation.isPending || bulkMutation.isPending}
          onClose={() => setPending(null)}
          onConfirm={confirmPending}
        />
      )}

      {/* Create user modal */}
      {showCreate && (
        <CreateUserModal
          onClose={() => setShowCreate(false)}
          onCreated={() => { setShowCreate(false); invalidate(); }}
        />
      )}
    </div>
  );
}

/* ── User row ───────────────────────────────────────────────────── */
function UserRow({ user: u, isSelf, selected, expanded, onSelect, onToggleExpand, onToggleStatus, onChangeRole, isUpdating }) {
  const [showRoleMenu, setShowRoleMenu] = useState(false);

  return (
    <tr className={cn('hover:bg-bg-2 transition-colors', selected && 'bg-accent/5')}>
      <td className="px-3 py-3 w-8">
        <input type="checkbox" checked={selected} onChange={onSelect} aria-label={`Chọn ${u.full_name}`} className="w-4 h-4 accent-accent" />
      </td>

      {/* User */}
      <td className="px-3 py-3">
        <div className="flex items-center gap-2.5">
          {u.avatar_url ? (
            <img src={u.avatar_url} alt="" width="32" height="32" loading="lazy" className="w-8 h-8 rounded-full object-cover shrink-0 border border-edge" />
          ) : (
            <div className="w-8 h-8 rounded-full shrink-0 grid place-items-center font-mono font-semibold text-[11px] text-navy"
              style={{ background: avatarColor(u.full_name) }}>
              {initials(u.full_name)}
            </div>
          )}
          <div>
            <p className="font-medium text-ink leading-none mb-0.5">{u.full_name}</p>
            <p className="font-mono text-[12px] text-ink-3">{u.email}</p>
          </div>
        </div>
      </td>

      {/* Role — click to change */}
      <td className="px-3 py-3">
        {isSelf ? (
          <span title="Không tự đổi vai trò của mình được"><RoleBadge role={u.role} /></span>
        ) : (
          <div className="relative inline-block">
            <button
              onClick={() => setShowRoleMenu(v => !v)}
              disabled={isUpdating}
              aria-haspopup="menu" aria-expanded={showRoleMenu}
              aria-label={`Vai trò: ${ROLE_CFG[u.role]?.label ?? u.role}. Đổi vai trò của ${u.full_name}`}
              className="flex items-center gap-1 min-h-6 group"
              title="Nhấn để đổi vai trò">
              <RoleBadge role={u.role} />
              <ChevronDown className="w-3 h-3 text-ink-3 group-hover:text-ink transition-colors" />
            </button>
            {showRoleMenu && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setShowRoleMenu(false)} />
                <div className="absolute left-0 top-full mt-1 z-20 bg-bg border border-edge rounded-lg shadow-lg overflow-hidden min-w-[130px]">
                  {ROLE_OPTIONS.map(([r, label]) => (
                    <button key={r}
                      onClick={() => { onChangeRole(r); setShowRoleMenu(false); }}
                      className={cn(
                        'w-full px-3 py-2 text-left text-[12px] hover:bg-bg-2 transition-colors',
                        u.role === r ? 'text-accent font-semibold' : 'text-ink-2',
                      )}>
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </td>

      {/* Enrollments expand */}
      <td className="px-3 py-3">
        <button
          onClick={onToggleExpand}
          aria-expanded={expanded} aria-label={`${u.enrollments ?? 0} khóa học — ${expanded ? 'ẩn' : 'xem'} chi tiết của ${u.full_name}`}
          className="flex items-center gap-1 min-h-6 min-w-6 font-mono text-[12px] text-ink-3 hover:text-accent transition-colors">
          {u.enrollments ?? 0}
          {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
      </td>

      {/* Total spent */}
      <td className="px-3 py-3 font-mono text-[12px] text-ink-3">
        {u.totalSpent > 0 ? formatVND(u.totalSpent) : '—'}
      </td>

      {/* Join date */}
      <td className="px-3 py-3 font-mono text-[12px] text-ink-3 whitespace-nowrap">
        {u.created_at ? (() => { const d = new Date(u.created_at); return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`; })() : '—'}
      </td>

      {/* Status badge */}
      <td className="px-3 py-3"><StatusBadge status={u.status?.toLowerCase()} /></td>

      {/* Actions */}
      <td className="px-3 py-3">
        {!isSelf && (
          <button
            onClick={onToggleStatus}
            disabled={isUpdating}
            aria-label={u.status === 'ACTIVE' ? `Khóa tài khoản ${u.full_name}` : `Mở khóa tài khoản ${u.full_name}`}
            className={cn(
              'flex items-center gap-1.5 px-2.5 py-1 rounded-sm border border-edge bg-bg-1 text-[12px] font-medium whitespace-nowrap transition-colors',
              u.status === 'ACTIVE'
                ? 'text-danger hover:bg-danger hover:text-danger-ink'
                : 'text-success hover:bg-success hover:text-success-ink',
            )}>
            {u.status === 'ACTIVE'
              ? <><Lock className="w-3 h-3" aria-hidden="true" /> Khóa tài khoản</>
              : <><Unlock className="w-3 h-3" aria-hidden="true" /> Mở khóa</>}
          </button>
        )}
      </td>
    </tr>
  );
}

/* ── Xác nhận khóa tài khoản / đổi quyền quản trị ───────────────── */
function PendingConfirm({ action, users, busy, onClose, onConfirm }) {
  const ids = action.kind === 'role' ? [action.user.id] : action.ids;
  // Hệ quả (số khóa đang bán, tiền chưa chi trả) lấy từ máy chủ: danh sách người dùng không có các số này
  const { data, isLoading, isError } = useQuery({
    queryKey: ['admin-users-impact', ids],
    queryFn: () => api.get('/api/admin/users/impact', { params: { ids: ids.join(',') } }).then((r) => r.data.users),
  });
  const people = data ?? ids.map((id) => {
    const u = users.find((x) => x.id === id);
    return { id, name: u?.full_name ?? `#${id}`, email: u?.email, role: u?.role };
  });
  const affected = (data ?? []).filter((u) => u.activeCourses > 0 || u.unpaid > 0);
  const impact = isLoading
    ? <p className="mt-2 text-[13px] text-ink-3">Đang kiểm tra khóa học và doanh thu liên quan…</p>
    : isError
      ? <p className="mt-2 text-[13px] text-ink-3">Chưa kiểm tra được khóa học và doanh thu liên quan.</p>
      : affected.length > 0 && (
        <ul className="mt-2 space-y-1 text-[13px]">
          {affected.map((u) => (
            <li key={u.id}>
              <b className="text-ink">{u.name}</b>: {u.activeCourses} khóa đang bán / chờ duyệt
              {u.unpaid > 0 && <>, còn {formatVND(u.unpaid)} chưa chi trả</>}
            </li>
          ))}
        </ul>
      );

  if (action.kind === 'role') {
    const promote = action.role === 'ADMIN';
    const label = ROLE_CFG[action.role]?.label ?? action.role;
    return (
      <ConfirmDialog title={promote ? 'Cấp quyền quản trị?' : 'Hạ quyền quản trị?'} confirmLabel={promote ? 'Cấp quyền Admin' : `Đổi thành ${label}`}
        destructive={promote} pending={busy} onClose={onClose} onConfirm={onConfirm}>
        <p>
          <b className="text-ink">{action.user.full_name}</b> ({action.user.email})
          {promote
            ? ' sẽ toàn quyền với khóa học, người dùng, đơn hàng và chi trả doanh thu, kể cả khóa tài khoản hay hạ quyền quản trị viên khác.'
            : ` mất quyền quản trị ngay ở lần thao tác kế tiếp và trở thành ${label}.`}
        </p>
        {promote && impact}
      </ConfirmDialog>
    );
  }

  const single = people.length === 1 ? people[0] : null;
  return (
    <ConfirmDialog title={single ? 'Khóa tài khoản?' : `Khóa ${people.length} tài khoản?`} confirmLabel="Khóa tài khoản"
      destructive pending={busy} onClose={onClose} onConfirm={onConfirm}>
      <p>
        {single
          ? <><b className="text-ink">{single.name}</b>{single.email && ` (${single.email})`}</>
          : <>{people.slice(0, 3).map((u) => u.name).join(', ')}{people.length > 3 && ` và ${people.length - 3} người khác`}</>}
        {' '}bị đăng xuất khỏi mọi thiết bị và không đăng nhập được cho tới khi mở khóa.
      </p>
      {impact}
      {affected.length > 0 && (
        <p className="mt-2 text-[13px]">
          Khóa học của họ vẫn bán và học viên vẫn học, nhưng không ai trả lời câu hỏi của học viên. Doanh thu chưa chi trả vẫn được giữ để đối soát.
        </p>
      )}
    </ConfirmDialog>
  );
}

/* ── Create user modal ──────────────────────────────────────────── */
function CreateUserModal({ onClose, onCreated }) {
  const [form, setForm]         = useState({ full_name: '', email: '', password: '', role: 'USER' });
  const [showPass, setShowPass] = useState(false);
  const [errors, setErrors]     = useState({});

  const mutation = useMutation({
    mutationFn: () => api.post('/api/admin/users', form),
    onSuccess: () => { toast.success('Đã tạo người dùng mới'); onCreated(); },
    onError:   (err) => toast.error(apiMessage(err, 'Chưa tạo được tài khoản. Thử lại sau giây lát.')),
  });

  const validate = () => {
    const e = {};
    if (!form.full_name.trim()) e.full_name = 'Bắt buộc';
    if (!form.email.trim() || !/\S+@\S+\.\S+/.test(form.email)) e.email = 'Email không hợp lệ';
    if (form.password.length < 8) e.password = 'Tối thiểu 8 ký tự';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = (e) => { e.preventDefault(); if (validate()) mutation.mutate(); };
  const set = (k) => (e) => { setForm(f => ({ ...f, [k]: e.target.value })); setErrors(er => ({ ...er, [k]: '' })); };

  return (
    <Dialog onClose={onClose} dismiss="none" aria-labelledby="create-user-title" className="max-w-md"
      onCancel={confirmDiscard(Boolean(form.full_name || form.email || form.password))}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <h2 id="create-user-title" className="font-display font-semibold text-[16px]">Tạo người dùng mới</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="w-7 h-7 rounded grid place-items-center text-ink-3 hover:text-ink hover:bg-bg-2 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Full name */}
          <div>
            <label htmlFor="user-name" className="field-label">Họ tên</label>
            <input id="user-name" value={form.full_name} onChange={set('full_name')}
              placeholder="Nguyễn Văn A"
              className={cn('input w-full', errors.full_name && 'border-danger')} />
            {errors.full_name && <p className="text-[12px] text-danger mt-1">{errors.full_name}</p>}
          </div>

          {/* Email */}
          <div>
            <label htmlFor="user-email" className="field-label">Email</label>
            <input id="user-email" value={form.email} onChange={set('email')} type="email"
              placeholder="user@example.com"
              className={cn('input w-full', errors.email && 'border-danger')} />
            {errors.email && <p className="text-[12px] text-danger mt-1">{errors.email}</p>}
          </div>

          {/* Password */}
          <div>
            <label htmlFor="user-password" className="field-label">Mật khẩu</label>
            <div className="relative">
              <input id="user-password" value={form.password} onChange={set('password')}
                type={showPass ? 'text' : 'password'}
                placeholder="Tối thiểu 8 ký tự"
                className={cn('input w-full pr-10', errors.password && 'border-danger')} />
              <button type="button" onClick={() => setShowPass(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-3 hover:text-ink transition-colors">
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {errors.password && <p className="text-[12px] text-danger mt-1">{errors.password}</p>}
          </div>

          {/* Role */}
          <div>
            <label htmlFor="user-role" className="field-label">Vai trò</label>
            <select id="user-role" value={form.role} onChange={set('role')} className="input w-full">
              {ROLE_OPTIONS.map(([r, label]) => <option key={r} value={r}>{label}</option>)}
            </select>
          </div>

          {/* Footer */}
          <div className="flex gap-3 pt-2">
            <Button type="button" variant="ghost" className="flex-1 justify-center" onClick={onClose}>Hủy</Button>
            <Button type="submit" className="flex-1 justify-center" disabled={mutation.isPending}>
              {mutation.isPending ? 'Đang tạo…' : 'Tạo người dùng'}
            </Button>
          </div>
        </form>
    </Dialog>
  );
}

/* ── Enrollment detail panel ────────────────────────────────────── */
function UserEnrollmentsPanel({ userId }) {
  const { data, isLoading } = useUserEnrollments(userId);
  const enrollments = data?.enrollments ?? [];

  if (isLoading) return <p className="font-mono text-[12px] text-ink-3 py-2">Đang tải…</p>;
  if (!enrollments.length) return <p className="text-[12px] text-ink-3 py-2">Chưa đăng ký khóa học nào</p>;

  return (
    <div className="space-y-2">
      {enrollments.map(e => (
        <div key={e.id} className="flex items-center gap-3 px-3 py-2 bg-bg rounded-lg border border-edge">
          <BookOpen className="w-3.5 h-3.5 text-ink-3 shrink-0" />
          <span className="flex-1 text-[13px] text-ink truncate">{e.courseTitle}</span>
          <div className="flex items-center gap-1.5 w-32 shrink-0">
            <div className="flex-1 h-1.5 rounded-full bg-bg-3 overflow-hidden">
              <div className="h-full bg-accent" style={{ width: `${Math.min(100, e.progress_percent ?? 0)}%` }} />
            </div>
            <span className="font-mono text-[12px] text-ink-3 w-9 text-right">
              {Number(e.progress_percent ?? 0).toFixed(0)}%
            </span>
          </div>
          <span className="font-mono text-[12px] text-ink-3 shrink-0 w-24 text-right">
            {new Date(e.enrolled_at).toLocaleDateString('vi-VN')}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ── Nhật ký xem video (truy vết watermark) ─────────────────────── */
// Watermark trên video hiện "email · #ID": video / ảnh bị phát tán → tra ID ở đây để xem ai, bài nào, lúc nào, IP nào.
function shortUa(ua) {
  if (!ua) return '—';
  // Trên iOS, Chrome / Firefox / Edge dùng tên riêng (CriOS…); app chat mở link bằng trình duyệt nhúng không có "Safari/"
  const browser = /Zalo/i.test(ua) ? 'Zalo' : /FBAN|FBAV/.test(ua) ? 'Facebook'
    : /Edg(iOS|A)?\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
    : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari'
    : /iPhone|iPad/.test(ua) ? 'Trong ứng dụng' : 'Khác';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS'
    : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} · ${os}` : browser;
}

/* ── Thiết bị đăng nhập ─────────────────────────────────────────── */
function UserSessionsPanel({ userId }) {
  const { data, isLoading, isLoadingError: isError } = useUserSessions(userId);
  const rows = data?.sessions ?? [];
  const kinds = new Set(rows.filter((s) => s.userAgent).map((s) => shortUa(s.userAgent))).size;

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-3">Thiết bị đăng nhập</p>
        {data && (
          <span className="font-mono text-[12px] text-ink-3">
            Đang đăng nhập {data.active}{data.maxDevices ? `/${data.maxDevices}` : ''} · {data.total} lượt trong {data.days} ngày
            {kinds > 0 && ` · ${kinds} loại thiết bị`}
            {data.total > rows.length && ` · hiện ${rows.length} gần nhất`}
          </span>
        )}
      </div>

      {isLoading && <p className="font-mono text-[12px] text-ink-3 py-2">Đang tải…</p>}
      {isError && <p className="text-[13px] text-danger py-2">Không tải được danh sách thiết bị.</p>}
      {!isLoading && !isError && !rows.length && (
        <p className="text-[12px] text-ink-3 py-2">Chưa đăng nhập lần nào trong {data?.days ?? 30} ngày qua</p>
      )}

      {rows.length > 0 && (
        <div className="border border-edge rounded-sm bg-bg overflow-x-auto max-h-60 overflow-y-auto">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-bg-2">
              <tr className="text-left font-mono text-[11px] uppercase tracking-[0.08em] text-ink-3">
                <th className="px-3 py-1.5 font-semibold">Thiết bị</th>
                <th className="px-3 py-1.5 font-semibold">Trạng thái</th>
                <th className="px-3 py-1.5 font-semibold">Đăng nhập lúc</th>
                <th className="px-3 py-1.5 font-semibold">Dùng gần nhất</th>
                <th className="px-3 py-1.5 font-semibold">IP</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-t border-line">
                  <td className="px-3 py-1.5 whitespace-nowrap" title={s.userAgent ?? ''}>
                    <span className="flex items-center gap-1.5 text-ink">
                      <MonitorSmartphone className="w-3.5 h-3.5 text-ink-3 shrink-0" aria-hidden="true" />
                      {s.userAgent ? shortUa(s.userAgent) : 'Chưa rõ'}
                    </span>
                  </td>
                  <td className={cn('px-3 py-1.5 whitespace-nowrap', s.active ? 'text-success font-medium' : 'text-ink-3')}>
                    {s.active ? 'Đang đăng nhập' : 'Đã kết thúc'}
                  </td>
                  <td className="px-3 py-1.5 font-mono text-[12px] text-ink-2 whitespace-nowrap">{new Date(s.createdAt).toLocaleString('vi-VN')}</td>
                  <td className="px-3 py-1.5 font-mono text-[12px] text-ink-2 whitespace-nowrap">
                    {s.lastUsedAt ? new Date(s.lastUsedAt).toLocaleString('vi-VN') : '—'}
                  </td>
                  <td className="px-3 py-1.5 font-mono text-[12px] text-ink-2 whitespace-nowrap">{s.ip ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function UserVideoAccessPanel({ userId }) {
  const { data, isLoading, isLoadingError: isError } = useUserVideoAccess(userId);
  const logs = data?.logs ?? [];
  const manyNetworks = (data?.distinctNetworks ?? 0) >= 3;

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-3">Lịch sử xem video</p>
        {data && (
          <span className="font-mono text-[12px] text-ink-3">
            {data.total} lượt · {data.distinctNetworks} mạng · {data.distinctIps} IP{data.total > logs.length ? ` · hiện ${logs.length} gần nhất` : ''}
          </span>
        )}
        {manyNetworks && (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold px-1.5 rounded-lg bg-accent/10 text-accent"
            title="Xem từ 3 mạng trở lên. Có thể đang dùng chung tài khoản, cũng có thể do đổi giữa Wi-Fi và 4G — xem thêm phần Thiết bị đăng nhập">
            <AlertTriangle className="w-3 h-3" aria-hidden="true" /> Nhiều mạng
          </span>
        )}
      </div>

      {isLoading && <p className="font-mono text-[12px] text-ink-3 py-2">Đang tải…</p>}
      {isError && <p className="text-[13px] text-danger py-2">Không tải được nhật ký xem video.</p>}
      {!isLoading && !isError && !logs.length && (
        <p className="text-[12px] text-ink-3 py-2">Chưa xem video nào</p>
      )}

      {logs.length > 0 && (
        <div className="border border-edge rounded-sm bg-bg overflow-x-auto max-h-72 overflow-y-auto">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-bg-2">
              <tr className="text-left font-mono text-[11px] uppercase tracking-[0.08em] text-ink-3">
                <th className="px-3 py-1.5 font-semibold">Thời điểm</th>
                <th className="px-3 py-1.5 font-semibold">Bài học</th>
                <th className="px-3 py-1.5 font-semibold">Nguồn</th>
                <th className="px-3 py-1.5 font-semibold">IP</th>
                <th className="px-3 py-1.5 font-semibold">Thiết bị</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="border-t border-line">
                  <td className="px-3 py-1.5 font-mono text-[12px] text-ink-2 whitespace-nowrap">
                    {new Date(l.createdAt).toLocaleString('vi-VN')}
                  </td>
                  <td className="px-3 py-1.5 min-w-[220px]">
                    <span className="flex items-center gap-1.5 text-ink">
                      <PlayCircle className="w-3.5 h-3.5 text-ink-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{l.lessonTitle}</span>
                    </span>
                    <span className="block text-[12px] text-ink-3 truncate">{l.courseTitle}</span>
                  </td>
                  <td className="px-3 py-1.5">
                    <span className="font-mono text-[11px] font-semibold px-1.5 rounded-sm border border-edge bg-bg-1 text-ink-2"
                      title={l.source === 'HLS' ? 'Lấy khóa giải mã video HLS' : 'Được cấp link MP4 (video chưa mã hóa xong)'}>
                      {l.source}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 font-mono text-[12px] text-ink-2 whitespace-nowrap">{l.ip ?? '—'}</td>
                  <td className="px-3 py-1.5 text-ink-2 whitespace-nowrap" title={l.userAgent ?? ''}>{shortUa(l.userAgent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
