'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { mutate } from 'swr';
import { MENU_GROUPS, PAGE_LABELS, type MenuGroupDef, humanize } from '@/lib/sidebar-menu';
import { PageLoader } from '@/components/ui/Spinner';
import { RiArrowDropDownFill } from 'react-icons/ri';
import Swal from 'sweetalert2';

interface MaintenanceSetting {
    id: number;
    key: string;
    label: string;
    description: string | null;
    value: string;
    message: string;
    updated_at: string;
}

interface DiscoveredPage {
    id: string;
    label: string;
    icon: string;
    color: string;
    path: string;
}

interface PageItem {
    key: string;
    setting: MaintenanceSetting;
    label: string;
    pageId?: string;
    groupLabel?: string;
    groupIcon?: string;
    path?: string;
    isFromMenu: boolean;
}

interface ViewGroup {
    id: string;
    label: string;
    icon: string;
    items: PageItem[];
    total: number;
    locked: number;
}

// Halaman yang key maintenance-nya berbeda dari pola default `maintenance_<id>`.
// Harus cocok dengan pageKey pada <MaintenanceBanner> di tiap halaman.
const MAINTENANCE_KEY_OVERRIDE: Record<string, string> = {
    'informasi-akademik': 'maintenance_informasi_akademik',
    'agenda-madrasah': 'maintenance_agenda_akademik',
    'dokumen': 'maintenance_dokumen_siswa',
    'observasi-kelas': 'maintenance_observasi_kelas',
    'pembayaran': 'maintenance_pembayaran',
};

let globalAutoCreateAttempted = false;

export default function MaintenanceTab({ user }: { user?: any }) {
    const [settings, setSettings] = useState<MaintenanceSetting[]>([]);
    const [settingsTerbaca, setSettingsTerbaca] = useState(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState<string | null>(null);
    const [snackbar, setSnackbar] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
    // Grup "Di luar Susun Menu" berisi banyak rute internal — tertutup di awal
    const [collapsed, setCollapsed] = useState<Set<string>>(new Set(['other']));
    const [filter, setFilter] = useState<'all' | 'locked'>('all');
    const [bulkBusy, setBulkBusy] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [discoveredPages, setDiscoveredPages] = useState<DiscoveredPage[]>([]);

    // Sumber susunan halaman — SAMA dengan tab "Susun Menu" (lib/sidebar-menu + /api/menu-layout)
    const [menuGroups, setMenuGroups] = useState<MenuGroupDef[]>([]);
    const [menuLabels, setMenuLabels] = useState<Record<string, string>>({});

    // Inline edit pesan maintenance
    const [editingKey, setEditingKey] = useState<string | null>(null);
    const [editingMsg, setEditingMsg] = useState('');
    const [savingMsg, setSavingMsg] = useState(false);

    // Nama tampilan halaman — sama persis dengan tab "Susun Menu" (label kustom > PAGE_LABELS > humanize)
    const effLabel = useCallback((id: string) => {
        return menuLabels[id] ?? PAGE_LABELS[id] ?? humanize(id);
    }, [menuLabels]);

    // Page id → key setting maintenance
    const keyOf = useCallback((id: string) => {
        return MAINTENANCE_KEY_OVERRIDE[id] ?? `maintenance_${id.replace(/-/g, '_')}`;
    }, []);

    // Pembersih label untuk halaman di luar menu
    const cleanLabelFromKey = useCallback((key: string, existingLabel?: string | null): string => {
        if (existingLabel && !existingLabel.startsWith('maintenance_') && !existingLabel.startsWith('maintenance-')) {
            return existingLabel;
        }
        const stripped = key.replace(/^maintenance_/, '').replace(/^maintenance-/, '');
        if (PAGE_LABELS[stripped]) return PAGE_LABELS[stripped];
        const hyphens = stripped.replace(/_/g, '-');
        if (PAGE_LABELS[hyphens]) return PAGE_LABELS[hyphens];
        return stripped
            .replace(/[-_]/g, ' ')
            .replace(/\b\w/g, c => c.toUpperCase());
    }, []);

    const showSnackbar = (msg: string, type: 'success' | 'error') => {
        setSnackbar({ msg, type });
        setTimeout(() => setSnackbar(null), 3000);
    };

    const fetchSettings = useCallback(async () => {
        try {
            const res = await fetch('/api/site-settings');
            const json = await res.json();
            if (json.ok) {
                setSettings(json.data || []);
                setSettingsTerbaca(true);
            } else {
                setSettingsTerbaca(false);
                showSnackbar(json.message || json.error || 'Gagal mengambil data pengaturan', 'error');
            }
        } catch {
            setSettingsTerbaca(false);
            showSnackbar('Gagal mengambil data pengaturan', 'error');
        } finally {
            setLoading(false);
        }
    }, []);

    const fetchDiscoveredPages = useCallback(async () => {
        try {
            const res = await fetch('/api/pages');
            const json = await res.json();
            if (json.ok) {
                setDiscoveredPages(json.data || []);
            }
        } catch (e) {
            console.error('Failed to fetch discovered pages:', e);
        }
    }, []);

    // Ambil susunan menu yang sama dengan tab "Susun Menu" (urutan grup, label, ikon)
    const fetchMenuLayout = useCallback(async () => {
        try {
            const res = await fetch('/api/menu-layout');
            const d = await res.json();
            if (d?.ok) {
                if (Array.isArray(d.layout)) setMenuGroups(d.layout.length ? d.layout : MENU_GROUPS);
                if (d.labels && typeof d.labels === 'object') setMenuLabels(d.labels);
            }
        } catch (e) {
            console.error('Failed to fetch menu layout:', e);
        }
    }, []);

    const reloadAll = useCallback(() => {
        setLoading(true);
        Promise.all([fetchSettings(), fetchDiscoveredPages(), fetchMenuLayout()]).finally(() => {
            setLoading(false);
            showSnackbar('Data berhasil dimuat ulang', 'success');
        });
    }, [fetchSettings, fetchDiscoveredPages, fetchMenuLayout]);

    useEffect(() => {
        fetchSettings();
        fetchDiscoveredPages();
        fetchMenuLayout();
    }, [fetchSettings, fetchDiscoveredPages, fetchMenuLayout]);

    // Membangun 2 KELOMPOK HALAMAN:
    // Kelompok 1: Halaman yang tercatat di Susun Menu (sesuai judul & urutan Susun Menu)
    // Kelompok 2: Halaman lainnya yang tidak tercatat di Susun Menu
    const { menuPages, otherPages } = useMemo(() => {
        const byKey: Record<string, MaintenanceSetting> = {};
        settings.forEach(s => {
            byKey[s.key] = s;
            const bare = s.key.replace(/^maintenance_/, '');
            if (!byKey[bare]) byKey[bare] = s;
        });

        const discoveredMap = new Map<string, DiscoveredPage>();
        discoveredPages.forEach(p => {
            discoveredMap.set(p.id, p);
        });

        const usedKeys = new Set<string>();
        const usedPageIds = new Set<string>();

        // ──────────────────────────────────────────────────────────
        // 1. KELOMPOK 1: Tercatat di Susun Menu
        // ──────────────────────────────────────────────────────────
        const effectiveLayout = menuGroups.length > 0 ? menuGroups : MENU_GROUPS;
        const list1: PageItem[] = [];

        effectiveLayout.forEach(g => {
            g.pages.forEach(pageId => {
                const k = keyOf(pageId);
                usedPageIds.add(pageId);
                usedKeys.add(k);

                const s = byKey[k] || byKey[`maintenance_${pageId.replace(/-/g, '_')}`] || byKey[pageId];
                if (s) {
                    usedKeys.add(s.key);
                }

                // Judul halaman PERSIS mengikuti tab Susun Menu
                const label = effLabel(pageId);
                const setting: MaintenanceSetting = s || {
                    id: 0,
                    key: k,
                    label,
                    description: `Halaman ${label}`,
                    value: 'false',
                    message: `Halaman ${label} sedang dalam pemeliharaan`,
                    updated_at: new Date().toISOString()
                };

                list1.push({
                    key: setting.key,
                    setting,
                    label,
                    pageId,
                    groupLabel: g.label,
                    groupIcon: g.icon,
                    path: discoveredMap.get(pageId)?.path || `/${pageId}`,
                    isFromMenu: true
                });
            });
        });

        // ──────────────────────────────────────────────────────────
        // 2. KELOMPOK 2: Tidak Tercatat di Susun Menu
        // ──────────────────────────────────────────────────────────
        const list2: PageItem[] = [];

        // 2a. Halaman belum dikelompokkan dari PAGE_LABELS
        Object.keys(PAGE_LABELS).forEach(id => {
            if (usedPageIds.has(id)) return;
            const k = keyOf(id);
            if (usedKeys.has(k)) return;

            usedPageIds.add(id);
            usedKeys.add(k);
            const s = byKey[k] || byKey[`maintenance_${id.replace(/-/g, '_')}`] || byKey[id];
            if (s) usedKeys.add(s.key);

            const label = PAGE_LABELS[id] || humanize(id);
            const setting: MaintenanceSetting = s || {
                id: 0,
                key: k,
                label,
                description: `Halaman ${label}`,
                value: 'false',
                message: `Halaman ${label} sedang dalam pemeliharaan`,
                updated_at: new Date().toISOString()
            };

            list2.push({
                key: setting.key,
                setting,
                label,
                pageId: id,
                groupLabel: 'Luar Menu',
                groupIcon: 'fa-folder',
                path: discoveredMap.get(id)?.path || `/${id}`,
                isFromMenu: false
            });
        });

        // 2b. Discovered pages dari file system /api/pages yang belum masuk
        discoveredPages.forEach(p => {
            if (usedPageIds.has(p.id)) return;
            const k = keyOf(p.id);
            if (usedKeys.has(k)) return;

            usedPageIds.add(p.id);
            usedKeys.add(k);
            const s = byKey[k] || byKey[`maintenance_${p.id.replace(/-/g, '_')}`] || byKey[p.id];
            if (s) usedKeys.add(s.key);

            const label = p.label || PAGE_LABELS[p.id] || humanize(p.id);
            const setting: MaintenanceSetting = s || {
                id: 0,
                key: k,
                label,
                description: `Deteksi halaman: ${p.path}`,
                value: 'false',
                message: `Halaman ${label} sedang dalam pemeliharaan`,
                updated_at: new Date().toISOString()
            };

            list2.push({
                key: setting.key,
                setting,
                label,
                pageId: p.id,
                groupLabel: 'Rute Sistem',
                groupIcon: 'fa-folder-tree',
                path: p.path,
                isFromMenu: false
            });
        });

        // 2c. Sisa setting maintenance_* yang ada di basis data
        settings.forEach(s => {
            if (!s.key.startsWith('maintenance_')) return;
            if (usedKeys.has(s.key)) return;

            usedKeys.add(s.key);
            const label = cleanLabelFromKey(s.key, s.label);

            list2.push({
                key: s.key,
                setting: s,
                label,
                pageId: s.key.replace(/^maintenance_/, ''),
                groupLabel: 'Sistem & Lainnya',
                groupIcon: 'fa-box-archive',
                path: s.description || undefined,
                isFromMenu: false
            });
        });

        // Urutkan kelompok 2 secara alfabetis agar rapi
        list2.sort((a, b) => a.label.localeCompare(b.label, 'id'));

        return { menuPages: list1, otherPages: list2 };
    }, [settings, discoveredPages, menuGroups, effLabel, keyOf, cleanLabelFromKey]);

    // Auto-create settings yang belum tersimpan di DB
    useEffect(() => {
        if (!loading && settingsTerbaca && !globalAutoCreateAttempted) {
            const existingKeys = new Set(settings.map(s => s.key));
            const allItems = [...menuPages, ...otherPages];
            const missingItems = allItems.filter(item => !existingKeys.has(item.key));

            if (missingItems.length > 0) {
                globalAutoCreateAttempted = true;
                Promise.all(missingItems.map(item => {
                    return fetch('/api/site-settings', {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            key: item.key,
                            value: 'false',
                            message: `Halaman ${item.label} sedang dalam pemeliharaan`,
                            label: item.label,
                            description: item.setting.description || `Halaman ${item.label}`
                        })
                    });
                })).then(() => {
                    fetchSettings();
                }).catch(console.error);
            }
        }
    }, [loading, settingsTerbaca, settings, menuPages, otherPages, fetchSettings]);

    // Kelompok tampilan: mengikuti grup di Susun Menu, lalu satu grup "Di luar Susun Menu"
    const groups = useMemo<ViewGroup[]>(() => {
        const q = searchQuery.toLowerCase().trim();
        const match = (item: PageItem) => {
            if (filter === 'locked' && item.setting.value !== 'true') return false;
            if (!q) return true;
            return (
                item.label.toLowerCase().includes(q) ||
                item.setting.key.toLowerCase().includes(q) ||
                (item.pageId?.toLowerCase().includes(q) ?? false) ||
                (item.path?.toLowerCase().includes(q) ?? false) ||
                (item.groupLabel?.toLowerCase().includes(q) ?? false)
            );
        };

        const out: ViewGroup[] = [];
        const byId = new Map<string, ViewGroup>();
        menuPages.forEach(item => {
            if (!match(item)) return;
            const id = `menu:${item.groupLabel || '-'}`;
            let g = byId.get(id);
            if (!g) {
                g = { id, label: item.groupLabel || 'Menu', icon: item.groupIcon || 'fa-folder', items: [], total: 0, locked: 0 };
                byId.set(id, g);
                out.push(g);
            }
            g.items.push(item);
        });
        const others = otherPages.filter(match);
        if (others.length) {
            out.push({ id: 'other', label: 'Di luar Susun Menu', icon: 'fa-layer-group', items: others, total: 0, locked: 0 });
        }

        // Hitungan per grup selalu dari data penuh, bukan hasil filter
        out.forEach(g => {
            const full = g.id === 'other'
                ? otherPages
                : menuPages.filter(i => `menu:${i.groupLabel || '-'}` === g.id);
            g.total = full.length;
            g.locked = full.filter(i => i.setting.value === 'true').length;
        });
        return out;
    }, [menuPages, otherPages, searchQuery, filter]);

    const putSetting = async (setting: MaintenanceSetting, patch: Partial<MaintenanceSetting>) => {
        const next = { ...setting, ...patch };
        const res = await fetch('/api/site-settings', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                key: next.key,
                value: next.value,
                label: next.label,
                message: next.message || `Halaman ${next.label} sedang dalam pemeliharaan`,
                description: next.description || `Halaman ${next.label}`
            }),
        });
        const json = await res.json();
        if (!json.ok) throw new Error(json.message || json.error || 'Gagal menyimpan');
        setSettings(prev => prev.some(s => s.key === next.key)
            ? prev.map(s => s.key === next.key ? { ...s, ...patch } : s)
            : [...prev, { ...next, id: json.data?.id || Date.now() }]);
    };

    const handleToggle = async (item: PageItem) => {
        const setting = item.setting;
        const newValue = setting.value === 'true' ? 'false' : 'true';
        setSaving(setting.key);
        try {
            await putSetting(setting, { value: newValue });
            mutate('maintenance-banner-data');
            showSnackbar(`${item.label} ${newValue === 'true' ? 'dikunci' : 'dibuka kembali'}`, 'success');
        } catch (e) {
            showSnackbar(e instanceof Error && e.message ? e.message : 'Terjadi kesalahan koneksi', 'error');
        } finally {
            setSaving(null);
        }
    };

    const unlockAll = async () => {
        const locked = [...menuPages, ...otherPages].filter(i => i.setting.value === 'true');
        if (!locked.length) return;
        const answer = await Swal.fire({
            title: 'Buka semua halaman?',
            text: `${locked.length} halaman yang sedang dikunci akan dibuka kembali untuk semua pengguna.`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Buka semua',
            cancelButtonText: 'Batal',
        });
        if (!answer.isConfirmed) return;
        setBulkBusy(true);
        const results = await Promise.allSettled(locked.map(i => putSetting(i.setting, { value: 'false' })));
        setBulkBusy(false);
        mutate('maintenance-banner-data');
        const failed = results.filter(r => r.status === 'rejected').length;
        if (failed) showSnackbar(`${locked.length - failed} dibuka, ${failed} gagal`, 'error');
        else showSnackbar(`${locked.length} halaman dibuka kembali`, 'success');
        if (filter === 'locked') setFilter('all');
    };

    const toggleCollapsed = (id: string) => {
        setCollapsed(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    };

    const startEditMessage = (item: PageItem) => {
        setEditingKey(item.key);
        setEditingMsg(item.setting.message || `Halaman ${item.label} sedang dalam pemeliharaan`);
    };

    const saveMessage = async (item: PageItem) => {
        const msg = editingMsg.trim();
        if (!msg) return;
        setSavingMsg(true);
        try {
            await putSetting(item.setting, { message: msg });
            mutate('maintenance-banner-data');
            showSnackbar('Pesan pemeliharaan disimpan', 'success');
            setEditingKey(null);
        } catch (e) {
            showSnackbar(e instanceof Error && e.message ? e.message : 'Gagal menyimpan pesan', 'error');
        } finally {
            setSavingMsg(false);
        }
    };

    const totalLocked = useMemo(
        () => [...menuPages, ...otherPages].filter(i => i.setting.value === 'true').length,
        [menuPages, otherPages]
    );
    const totalPages = menuPages.length + otherPages.length;
    const isFiltering = !!searchQuery.trim() || filter === 'locked';

    if (loading) {
        return <PageLoader minHeight="300px" variant="buble" />;
    }

    return (
        <div className="mtn">
            <div className="mtn__card">
                {/* Kepala */}
                <div className="mtn__head">
                    <div className="mtn__titleBlock">
                        <div className="mtn__title">Mode Pemeliharaan</div>
                        <div className="mtn__muted">
                            Halaman yang dikunci menampilkan pesan pemeliharaan. Admin tetap dapat mengakses semua halaman.
                        </div>
                    </div>
                    <div className={`mtn__status ${totalLocked ? 'isLocked' : ''}`}>
                        <i className={`fa-solid ${totalLocked ? 'fa-lock' : 'fa-circle-check'}`}></i>
                        {totalLocked ? `${totalLocked} dari ${totalPages} halaman dikunci` : 'Semua halaman dapat diakses'}
                    </div>
                </div>

                {/* Alat */}
                <div className="mtn__tools">
                    <label className="mtn__search">
                        <i className="bi bi-search"></i>
                        <input
                            type="text"
                            placeholder="Cari halaman..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                        {searchQuery && (
                            <button type="button" className="mtn__clear" onClick={() => setSearchQuery('')} aria-label="Hapus pencarian">
                                <i className="bi bi-x-lg"></i>
                            </button>
                        )}
                    </label>
                    <div className="mtn__seg" role="tablist">
                        <button type="button" className={filter === 'all' ? 'isOn' : ''} onClick={() => setFilter('all')}>
                            Semua
                        </button>
                        <button type="button" className={filter === 'locked' ? 'isOn' : ''} onClick={() => setFilter('locked')}>
                            Dikunci{totalLocked > 0 && <span className="mtn__pill">{totalLocked}</span>}
                        </button>
                    </div>
                    {totalLocked > 0 && (
                        <button type="button" className="mtn__ghostBtn" onClick={unlockAll} disabled={bulkBusy}>
                            <i className={`fa-solid ${bulkBusy ? 'fa-spinner fa-spin' : 'fa-lock-open'}`}></i>
                            <span>Buka semua</span>
                        </button>
                    )}
                    <button type="button" className="mtn__iconBtn" onClick={reloadAll} title="Muat ulang" aria-label="Muat ulang">
                        <i className="bi bi-arrow-clockwise"></i>
                    </button>
                </div>

                {/* Daftar */}
                <div className="mtn__list">
                    {groups.length === 0 ? (
                        <div className="mtn__empty">
                            <i className={`fa-solid ${filter === 'locked' && !searchQuery ? 'fa-circle-check' : 'fa-magnifying-glass'}`}></i>
                            <span>
                                {filter === 'locked' && !searchQuery
                                    ? 'Tidak ada halaman yang sedang dikunci.'
                                    : 'Tidak ada halaman yang cocok.'}
                            </span>
                        </div>
                    ) : groups.map(group => {
                        const isCollapsed = collapsed.has(group.id) && !isFiltering;
                        return (
                            <section key={group.id} className="mtn__group">
                                <button
                                    type="button"
                                    className="mtn__groupHead"
                                    onClick={() => toggleCollapsed(group.id)}
                                    aria-expanded={!isCollapsed}
                                >
                                    <RiArrowDropDownFill size={22} aria-hidden="true" className={`mtn__caret ${isCollapsed ? 'isCollapsed' : ''}`} />
                                    <i className={`fa-solid ${group.icon} mtn__groupIcon`}></i>
                                    <span className="mtn__groupName">{group.label}</span>
                                    {group.locked > 0 && <span className="mtn__tag mtn__tag--lock">{group.locked} dikunci</span>}
                                    <span className="mtn__count">{group.total}</span>
                                </button>

                                {!isCollapsed && group.items.map(item => {
                                    const setting = item.setting;
                                    const isLocked = setting.value === 'true';
                                    const isSaving = saving === setting.key || bulkBusy;
                                    const isEditing = editingKey === item.key;
                                    const message = setting.message || `Halaman ${item.label} sedang dalam pemeliharaan`;
                                    return (
                                        <div key={item.key} className={`mtn__row ${isLocked ? 'isLocked' : ''}`}>
                                            <div className="mtn__rowMain">
                                                <div className="mtn__rowText">
                                                    <span className="mtn__rowLabel">
                                                        {isLocked && <i className="fa-solid fa-lock mtn__lockIcon" aria-hidden="true"></i>}
                                                        {item.label}
                                                    </span>
                                                    <span className="mtn__path">{item.path || `/${item.pageId}`}</span>
                                                </div>
                                                <button
                                                    type="button"
                                                    role="switch"
                                                    aria-checked={isLocked}
                                                    aria-label={`${isLocked ? 'Buka' : 'Kunci'} ${item.label}`}
                                                    title={isLocked ? 'Klik untuk membuka halaman' : 'Klik untuk mengunci halaman'}
                                                    className={`mtn__switch ${isLocked ? 'isOn' : ''}`}
                                                    onClick={() => handleToggle(item)}
                                                    disabled={isSaving}
                                                />
                                            </div>

                                            {isLocked && !isEditing && (
                                                <button type="button" className="mtn__msg" onClick={() => startEditMessage(item)} title="Ubah pesan">
                                                    <span className="mtn__msgText">“{message}”</span>
                                                    <i className="bi bi-pencil"></i>
                                                </button>
                                            )}

                                            {isLocked && isEditing && (
                                                <div className="mtn__edit">
                                                    <textarea
                                                        className="mtn__textarea"
                                                        value={editingMsg}
                                                        onChange={(e) => setEditingMsg(e.target.value)}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Escape') setEditingKey(null);
                                                            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) saveMessage(item);
                                                        }}
                                                        rows={2}
                                                        autoFocus
                                                        placeholder="Pesan yang dilihat pengguna..."
                                                    />
                                                    <div className="mtn__editActions">
                                                        <span className="mtn__muted">Ctrl+Enter untuk simpan</span>
                                                        <button type="button" className="mtn__linkBtn" onClick={() => setEditingKey(null)} disabled={savingMsg}>
                                                            Batal
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="mtn__primaryBtn"
                                                            onClick={() => saveMessage(item)}
                                                            disabled={savingMsg || !editingMsg.trim()}
                                                        >
                                                            {savingMsg ? 'Menyimpan...' : 'Simpan'}
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </section>
                        );
                    })}
                </div>
            </div>

            {snackbar && (
                <div className={`mtn__snackbar ${snackbar.type}`} role="status">
                    <i className={`bi ${snackbar.type === 'success' ? 'bi-check-circle-fill' : 'bi-x-circle-fill'}`}></i>
                    {snackbar.msg}
                </div>
            )}

            <style jsx global>{`
                .mtn { padding: 4px 0; }
                .mtn__card {
                    background: var(--n-card, #fff);
                    border: 1px solid var(--n-border, #e2e8f0);
                    border-radius: 14px;
                    overflow: hidden;
                }
                .mtn__muted { color: var(--n-muted, #64748b); font-size: 0.78rem; }

                .mtn__head { display: flex; align-items: center; gap: 12px; padding: 14px 16px 10px; flex-wrap: wrap; }
                .mtn__titleBlock { flex: 1; min-width: 220px; }
                .mtn__title { font-size: 1rem; font-weight: 700; color: var(--n-ink, #0f172a); }
                .mtn__status {
                    display: inline-flex; align-items: center; gap: 7px; font-size: 0.78rem; font-weight: 600;
                    padding: 5px 11px; border-radius: 999px;
                    background: rgba(16, 185, 129, .1); color: #047857;
                }
                .mtn__status.isLocked { background: rgba(245, 158, 11, .14); color: #b45309; }
                .dark .mtn__status { color: #34d399; }
                .dark .mtn__status.isLocked { color: #fbbf24; }

                .mtn__tools { display: flex; align-items: center; gap: 8px; padding: 0 16px 12px; flex-wrap: wrap; }
                .mtn__search {
                    display: flex; align-items: center; gap: 8px; flex: 1; min-width: 180px;
                    border: 1px solid var(--n-border, #e2e8f0); border-radius: 9px; padding: 0 10px; height: 34px;
                    background: var(--n-card, #fff); color: var(--n-muted, #64748b); margin: 0;
                }
                .mtn__search:focus-within { border-color: var(--n-primary, #1d6bf3); box-shadow: 0 0 0 3px rgba(48,131,255,.12); }
                .mtn__search input { border: 0; outline: 0; background: transparent; flex: 1; min-width: 0; font: inherit; font-size: 0.82rem; color: var(--n-ink, #0f172a); }
                .mtn__clear { border: 0; background: transparent; color: var(--n-muted, #94a3b8); cursor: pointer; padding: 0; }

                .mtn__seg {
                    display: inline-flex; border: 1px solid var(--n-border, #e2e8f0); border-radius: 10px;
                    background: var(--n-card, #fff); padding: 2px; gap: 2px;
                }
                .mtn__seg button {
                    border: 0; background: transparent; color: var(--n-muted, #64748b);
                    font: inherit; font-size: 0.8rem; padding: 5px 12px; border-radius: 8px;
                    cursor: pointer; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
                }
                .mtn__seg button.isOn { background: var(--n-soft, #e8f1ff); color: var(--n-primary, #1d6bf3); font-weight: 600; }
                .mtn__pill {
                    font-size: 0.68rem; font-weight: 700; min-width: 18px; padding: 0 5px; border-radius: 999px;
                    background: #f59e0b; color: #fff; line-height: 16px; text-align: center;
                }

                .mtn__ghostBtn, .mtn__iconBtn {
                    display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 0.78rem; height: 34px;
                    border: 1px solid var(--n-border, #e2e8f0); border-radius: 9px; background: var(--n-card, #fff);
                    color: var(--n-ink, #334155); padding: 0 11px; cursor: pointer;
                }
                .mtn__ghostBtn:hover:not(:disabled), .mtn__iconBtn:hover { border-color: var(--n-primary, #1d6bf3); color: var(--n-primary, #1d6bf3); }
                .mtn__ghostBtn:disabled { opacity: .5; cursor: not-allowed; }
                .mtn__iconBtn { padding: 0 10px; }

                .mtn__list { border-top: 1px solid var(--n-border, #e2e8f0); }
                .mtn__group + .mtn__group { border-top: 1px solid var(--n-border, #e2e8f0); }
                .mtn__groupHead {
                    width: 100%; display: flex; align-items: center; gap: 8px; border: 0; text-align: left; font: inherit;
                    padding: 9px 16px 9px 8px; cursor: pointer; color: var(--n-ink, #0f172a);
                    background: var(--n-bg, #f8fafc); position: sticky; top: 0; z-index: 1;
                }
                .mtn__caret { color: var(--n-muted, #64748b); flex-shrink: 0; margin: -2px -4px; transition: transform .15s; }
                .mtn__caret.isCollapsed { transform: rotate(-90deg); }
                .mtn__groupIcon { color: var(--n-primary, #1d6bf3); font-size: 0.8rem; width: 16px; text-align: center; }
                .mtn__groupName { font-size: 0.82rem; font-weight: 700; }
                .mtn__count { font-size: 0.72rem; color: var(--n-muted, #64748b); margin-left: auto; }
                .mtn__tag { font-size: 0.68rem; border-radius: 999px; padding: 1px 8px; white-space: nowrap; }
                .mtn__tag--lock { background: rgba(245, 158, 11, .14); color: #b45309; font-weight: 600; }
                .dark .mtn__tag--lock { color: #fbbf24; }

                .mtn__row { padding: 9px 16px 9px 46px; border-top: 1px solid var(--n-border, #f1f5f9); position: relative; }
                .mtn__row:hover { background: var(--n-soft, #f6f9ff); }
                .mtn__row.isLocked { background: rgba(245, 158, 11, .05); }
                .mtn__row.isLocked::before {
                    content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: #f59e0b;
                }
                .mtn__rowMain { display: flex; align-items: center; gap: 12px; }
                .mtn__rowText { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
                .mtn__rowLabel { font-size: 0.84rem; font-weight: 500; color: var(--n-ink, #0f172a); display: inline-flex; align-items: center; gap: 6px; }
                .mtn__lockIcon { color: #f59e0b; font-size: 0.72rem; }
                .mtn__path {
                    font-size: 0.72rem; color: var(--n-muted, #94a3b8);
                    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
                    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%;
                }

                .mtn__switch {
                    width: 34px; height: 19px; border-radius: 999px; background: var(--n-border, #cbd5e1);
                    position: relative; flex-shrink: 0; border: 0; padding: 0; cursor: pointer; transition: background .15s;
                }
                .mtn__switch::after {
                    content: ''; position: absolute; top: 2px; left: 2px; width: 15px; height: 15px; border-radius: 50%;
                    background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: left .15s;
                }
                .mtn__switch.isOn { background: #f59e0b; }
                .mtn__switch.isOn::after { left: 17px; }
                .mtn__switch:disabled { opacity: .5; cursor: wait; }
                .mtn__switch:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(48,131,255,.3); }

                .mtn__msg {
                    display: flex; align-items: center; gap: 8px; width: 100%; margin-top: 4px; padding: 0;
                    border: 0; background: transparent; font: inherit; text-align: left; cursor: pointer;
                    color: var(--n-muted, #64748b); font-size: 0.76rem;
                }
                .mtn__msgText { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-style: italic; }
                .mtn__msg i { opacity: 0; transition: opacity .15s; color: var(--n-primary, #1d6bf3); }
                .mtn__msg:hover .mtn__msgText { color: var(--n-ink, #334155); }
                .mtn__msg:hover i, .mtn__msg:focus-visible i { opacity: 1; }

                .mtn__edit { margin-top: 8px; display: flex; flex-direction: column; gap: 6px; }
                .mtn__textarea {
                    width: 100%; resize: vertical; font: inherit; font-size: 0.8rem; line-height: 1.45;
                    border: 1px solid var(--n-border, #cbd5e1); border-radius: 9px; padding: 8px 10px;
                    background: var(--n-card, #fff); color: var(--n-ink, #0f172a); outline: 0;
                }
                .mtn__textarea:focus { border-color: var(--n-primary, #1d6bf3); box-shadow: 0 0 0 3px rgba(48,131,255,.12); }
                .mtn__editActions { display: flex; align-items: center; gap: 12px; justify-content: flex-end; }
                .mtn__editActions .mtn__muted { margin-right: auto; font-size: 0.72rem; }
                .mtn__linkBtn { border: 0; background: transparent; color: var(--n-muted, #64748b); font: inherit; font-size: 0.8rem; cursor: pointer; padding: 0; }
                .mtn__linkBtn:hover { color: var(--n-ink, #0f172a); }
                .mtn__primaryBtn {
                    border: 0; border-radius: 8px; background: var(--n-primary, #1d6bf3); color: #fff;
                    font: inherit; font-size: 0.78rem; font-weight: 600; padding: 6px 14px; cursor: pointer;
                }
                .mtn__primaryBtn:disabled { opacity: .55; cursor: not-allowed; }

                .mtn__empty {
                    display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 40px 16px;
                    color: var(--n-muted, #64748b); font-size: 0.82rem;
                }
                .mtn__empty i { font-size: 1.4rem; opacity: .6; }

                .mtn__snackbar {
                    position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); z-index: 9999;
                    display: inline-flex; align-items: center; gap: 8px; padding: 10px 16px; border-radius: 10px;
                    font-size: 0.82rem; font-weight: 500; color: #fff; box-shadow: 0 8px 24px rgba(0,0,0,.18);
                    animation: mtnIn .2s ease-out;
                }
                .mtn__snackbar.success { background: #0f172a; }
                .mtn__snackbar.success i { color: #34d399; }
                .mtn__snackbar.error { background: #b91c1c; }
                @keyframes mtnIn { from { opacity: 0; transform: translate(-50%, 8px); } to { opacity: 1; transform: translate(-50%, 0); } }

                @media (max-width: 640px) {
                    .mtn__head { padding: 12px 12px 8px; }
                    .mtn__tools { padding: 0 12px 10px; }
                    .mtn__search { flex-basis: 100%; }
                    .mtn__groupHead { padding-right: 12px; }
                    .mtn__row { padding: 10px 12px 10px 20px; }
                    .mtn__rowText { flex-direction: column; gap: 1px; }
                    .mtn__msg i { opacity: 1; }
                    .mtn__ghostBtn span { display: none; }
                }
            `}</style>
        </div>
    );
}
