import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  BadgeCheck,
  Boxes,
  Briefcase,
  Building2,
  Calculator,
  CalendarDays,
  ChartColumn,
  CircleDollarSign,
  ClipboardList,
  Cog,
  Crown,
  DraftingCompass,
  Droplets,
  Eye,
  FileCheck,
  Flame,
  FolderKanban,
  GripVertical,
  Gauge,
  GitBranch,
  Globe,
  Handshake,
  Siren,
  LayoutDashboard,
  Leaf,
  ListChecks,
  LifeBuoy,
  LogOut,
  Luggage,
  Megaphone,
  PanelLeftClose,
  PencilLine,
  Plane,
  Receipt,
  Send,
  Settings,
  ShieldCheck,
  Timer,
  Users,
  UsersRound,
  UserCog,
  Video,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import BrandLogo from './BrandLogo.jsx';
import SignOutButton from './SignOutButton.jsx';

// These two items load another page of the server (the SPOC view lives under /spoc), not a route of this app.
const FULL_LOAD_VIEWS = ['spoc-view', 'spoc-exit'];

function initials(name) {
  return (name ?? '')
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

// Claude/OpenAI-style rail: every nav entry gets a Lucide glyph.
// `dashboard` is reused for both "Dashboard" and "Projects", so the
// Projects entry is keyed off its label.
function navIcon(view, label) {
  if (label === 'Projects') return FolderKanban;
  switch (view) {
    case 'announcements':
      return Megaphone;
    case 'dashboard':
      return LayoutDashboard;
    case 'billing':
      return Receipt;
    case 'certificates':
      return BadgeCheck;
    case 'teams':
      return Users;
    case 'branches':
      return GitBranch;
    case 'hr':
      return UserCog;
    case 'work-progress':
      return Activity;
    case 'transmittal-log':
      return Send;
    case 'transmittal':
      return FileCheck;
    case 'design-mgmt':
      return DraftingCompass;
    case 'marketing':
      return Megaphone;
    case 'finance':
      return Wallet;
    case 'finance-po':
      return FileCheck;
    case 'finance-bills':
      return Receipt;
    case 'finance-project-report':
      return ChartColumn;
    case 'finance-project-cost':
      return Gauge;
    case 'qs-revisions':
      return PencilLine;
    case 'finance-hub':
      return Wallet;
    case 'finance-occ':
      return Gauge;
    case 'travel-booking':
      return Plane;
    case 'revenue-reports':
      return ChartColumn;
    case 'billing-status':
      return CircleDollarSign;
    case 'qaqc-specs':
      return ShieldCheck;
    case 'bim-head':
      return Boxes;
    case 'gbs-head':
      return Leaf;
    // 29 Dec 2026: Green Building dashboards
    case 'gbs-dashboard':
    case 'gbs-my':
      return Leaf;
    case 'gbs-allocation':
      return ClipboardList;
    case 'gbs-attention':
      return Siren;
    case 'gbs-workload':
    case 'gbs-my-pending':
      return UsersRound;
    case 'gbs-projects':
    case 'gbs-my-projects':
      return FolderKanban;
    case 'gbs-my-work':
      return PencilLine;
    case 'gbs-my-upcoming':
      return CalendarDays;
    case 'gbs-my-completed':
      return ListChecks;
    case 'peer-review-head':
    case 'dt-peer-review':
      return Eye;
    case 'qs-head':
      return Calculator;
    case 'structural':
      return Building2;
    case 'mechanical':
      return Cog;
    case 'electrical':
      return Zap;
    case 'phe':
      return Droplets;
    case 'fire':
      return Flame;
    case 'project-portal':
      return Globe;
    case 'update-work-progress':
      return PencilLine;
    case 'admin-work-update':
      return ClipboardList;
    case 'leave-travel':
      return Luggage;
    case 'employee-support':
      return LifeBuoy;
    case 'management':
      return Crown;
    case 'my-team':
      return UsersRound;
    case 'escalations':
      return Siren;
    case 'qs-allocation':
    case 'qs-head-dashboard':
    case 'my-qs-works':
      return Calculator;
    case 'area-sft':
      return Building2;
    // 29 Dec 2026: 'spoc-view' (opens /spoc, the SPOC view of a TD / ATD / TL) and 'spoc-exit' (the way back).
    case 'my-coordination':
    case 'spoc-view':
      return Handshake;
    case 'spoc-exit':
      return ArrowLeft;
    case 'my-work':
      return Briefcase;
    case 'my-meetings':
      return Video;
    case 'meetings':
      return Video;
    case 'qs-log':
      return Calculator;
    case 'work-tracking':
      return Timer;
    case 'settings':
      return Settings;
    default:
      // Keeps role-specific labels (e.g. "BIM Head") on a sensible glyph.
      if (/meeting|calendar/i.test(label ?? '')) return CalendarDays;
      return LayoutDashboard;
  }
}

export default function Sidebar({
  nav,
  activeView,
  user,
  roleLabel,
  roleKey,
  realRole,
  onLogout,
  logoutPending,
  collapsed = false,
  mobileOpen = false,
  onClose,
  onCollapse,
}) {
  const navigate = useNavigate();
  const storageKey = `dt-nav-order:${roleKey ?? 'default'}:${user?._id ?? user?.id ?? user?.email ?? 'anon'}`;
  const [order, setOrder] = useState(null);
  const [dragIdx, setDragIdx] = useState(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : null;
      setOrder(Array.isArray(parsed) ? parsed.filter((k) => typeof k === 'string') : null);
    } catch {
      setOrder(null);
    }
  }, [storageKey]);

  const items = useMemo(() => {
    const base = nav ?? [];
    if (!order || order.length === 0) return base;
    const byKey = new Map(base.map((n, i) => [[n.view, n.label].join('|'), { n, i }]));
    const out = [];
    for (const k of order) {
      const hit = byKey.get(k);
      if (hit) { out.push(hit.n); byKey.delete(k); }
    }
    for (const v of [...byKey.values()].sort((a, b) => a.i - b.i)) out.push(v.n);
    return out;
  }, [nav, order]);

  function persist(next) {
    setOrder(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch { /* ignore */ }
  }

  function move(from, to) {
    const keys = items.map((n) => `${n.view}|${n.label}`);
    const [k] = keys.splice(from, 1);
    keys.splice(to, 0, k);
    persist(keys);
  }

  function go(item) {
    if (FULL_LOAD_VIEWS.includes(item.view)) {
      window.location.assign(item.path === '/spoc' ? '/spoc/' : item.path);
      return;
    }
    navigate(item.path);
    onClose?.();
  }

  return (
    <aside
      className={`sidebar${collapsed ? ' collapsed' : ''}${mobileOpen ? ' open' : ''}`}
      aria-label="Primary"
      aria-hidden={false}
    >
      <div className="brand">
        <BrandLogo showName={!collapsed} className="sidebar-logo" />
        <span className="brand-actions">
          {!collapsed && onCollapse && (
            <button
              type="button"
              className="sidebar-collapse-btn"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              onClick={onCollapse}
            >
              <PanelLeftClose size={17} />
            </button>
          )}
          <button
            type="button"
            className="sidebar-close-btn"
            title="Close menu"
            aria-label="Close menu"
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </span>
      </div>
      <nav className="nav">
        {order && order.length > 0 && !collapsed && (
          <button
            type="button"
            className="nav-reset"
            onClick={() => {
              try {
                localStorage.removeItem(storageKey);
              } catch {
                /* ignore */
              }
              setOrder(null);
            }}
          >
            Reset menu order
          </button>
        )}
        {items.map((item, i) => {
          const Icon = navIcon(item.view, item.label);
          const active = item.view === activeView;
          return (
            <div
              key={`${item.view}-${item.label}-${i}`}
              draggable
              onDragStart={(e) => { setDragIdx(i); e.dataTransfer.effectAllowed = 'move'; }}
              onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
              onDrop={(e) => { e.preventDefault(); if (dragIdx !== null && dragIdx !== i) move(dragIdx, i); setDragIdx(null); }}
              onTouchStart={() => setDragIdx(i)}
              onTouchEnd={() => setDragIdx(null)}
              className={`nav-row${dragIdx === i ? ' is-dragging' : ''}`}
            >
              <span aria-hidden="true" title="Drag to rearrange" className="nav-grip">
                <GripVertical size={14} />
              </span>
              <button
                type="button"
                className={`nav-item${active ? ' active' : ''}`}
                aria-current={active ? 'page' : undefined}
                title={collapsed ? item.label : undefined}
                onClick={() => go(item)}
              >
                <Icon size={18} strokeWidth={1.9} aria-hidden="true" className="nav-icon" />
                {/* 24 Dec 2026: the long finance names wrap instead of being cut (29 Dec: and the Green Building ones). */}
                <span className="nav-label" style={/^(finance|gbs)-/.test(item.view) ? { whiteSpace: 'normal', textAlign: 'left', lineHeight: 1.3 } : undefined}>{item.label}</span>
              </button>
            </div>
          );
        })}
      </nav>
      <div className="sidebar-footer">
        <div className="avatar">{initials(user?.name ?? '?')}</div>
        <div className="sidebar-footer-text" style={{ flex: 1, minWidth: 0 }}>
          <div className="sidebar-footer-name">{user?.name ?? ''}</div>
          <div className="sidebar-footer-role">{roleLabel}</div>
        </div>
        {roleKey ? (
          <SignOutButton user={user} roleKey={roleKey} realRole={realRole} className="nav-item sidebar-logout" />
        ) : (
          <button
            type="button"
            className="nav-item sidebar-logout"
            style={{ width: 'auto', padding: 8 }}
            title="Sign out"
            onClick={onLogout}
            disabled={logoutPending}
          >
            <LogOut size={17} />
          </button>
        )}
      </div>
    </aside>
  );
}
