import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Download,
  LayoutGrid,
  Map as MapIcon,
  Menu,
  Pencil,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  X,
} from 'lucide-react';
import {
  DEFAULT_KEY_BINDINGS,
  type DateTreeYear,
  type KeyBindings,
  type MediaFilter,
  type PhotoItem,
  type PhotoStatus,
  type SortOption,
  type StatusCounts,
  type StatusFilter,
  type TagItem,
  type UpdateCheckResult,
} from '../shared/types';
import { api } from './api';
import { APPLE_SPRING_SHEET } from './appleMotion';
import { Sidebar, type DateSelection } from './components/Sidebar';
import { PhotoGrid } from './components/PhotoGrid';
import { MapView } from './components/MapView';
import { Lightbox } from './components/Lightbox';
import { ImportModal } from './components/ImportModal';
import { CleanupModal } from './components/CleanupModal';
import { SettingsModal } from './components/SettingsModal';
import {
  CURRENT_APP_VERSION,
  OnboardingOverlay,
  type GuideMode,
} from './components/OnboardingOverlay';

const EMPTY_COUNTS: StatusCounts = {
  all: 0,
  hide_rejected: 0,
  pick: 0,
  reject: 0,
  unreviewed: 0,
};

export const App: React.FC = () => {
  const [tree, setTree] = useState<DateTreeYear[]>([]);
  const [counts, setCounts] = useState<StatusCounts>(EMPTY_COUNTS);
  const [tags, setTags] = useState<TagItem[]>([]);
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [dateSelection, setDateSelection] = useState<DateSelection>({});
  const [viewMode, setViewMode] = useState<'grid' | 'map'>('grid');
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedTagId, setSelectedTagId] = useState<number | null>(null);
  const [minRating, setMinRating] = useState<number>(0);
  const [sort, setSort] = useState<SortOption>('taken_desc');
  const [search, setSearch] = useState('');

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showCleanup, setShowCleanup] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [editingHeaderFolder, setEditingHeaderFolder] = useState(false);
  const [headerEventInput, setHeaderEventInput] = useState('');
  const [renameError, setRenameError] = useState('');
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [autoUpdateState, setAutoUpdateState] = useState<{
    phase: 'idle' | 'downloading' | 'ready' | 'installing' | 'error';
    percent: number;
    message: string;
    filePath?: string;
    countdown?: number;
  }>({ phase: 'idle', percent: 0, message: '' });
  const autoUpdateStartedRef = useRef(false);
  const [keyBindings, setKeyBindings] = useState<KeyBindings>(DEFAULT_KEY_BINDINGS);
  const [guideMode, setGuideMode] = useState<GuideMode | null>(null);

  const anyModalOpen = showImport || showCleanup || showSettings || guideMode === 'whats-new';
  const lightboxOpenRef = useRef(false);
  lightboxOpenRef.current = lightboxIndex !== null;

  const fetchMeta = useCallback(async () => {
    const [treeRes, tagsRes] = await Promise.all([api.getTree(), api.listTags()]);
    setTree(treeRes.tree);
    setCounts(treeRes.counts);
    setTags(tagsRes);
  }, []);

  const fetchPhotos = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const list = await api.listPhotos({
          year: dateSelection.year,
          month: dateSelection.month,
          dateFolder: dateSelection.dateFolder,
          mediaType: mediaFilter,
          statusFilter,
          tagId: selectedTagId ?? undefined,
          minRating: minRating > 0 ? minRating : undefined,
          sort,
          search: search.trim() || undefined,
        });
        setPhotos(list);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [dateSelection, mediaFilter, statusFilter, selectedTagId, minRating, sort, search],
  );

  const refreshAll = useCallback(
    async (silent = false) => {
      await Promise.all([fetchMeta(), fetchPhotos(silent)]);
    },
    [fetchMeta, fetchPhotos],
  );

  const refreshAllRef = useRef(refreshAll);
  refreshAllRef.current = refreshAll;

  useEffect(() => {
    void fetchMeta();
    void api
      .getSettings()
      .then((cfg) => {
        if (cfg.keyBindings) setKeyBindings(cfg.keyBindings);
      })
      .catch(() => {
        // ignore
      });
    void api
      .checkUpdate()
      .then((info) => {
        if (info.hasUpdate) {
          setUpdateInfo(info);
          // デスクトップ版は最新アセットがあれば自動でバックグラウンドダウンロードを開始
          if (
            info.downloadUrl &&
            info.assetName &&
            window.shutterVaultDesktop?.downloadUpdate &&
            !autoUpdateStartedRef.current
          ) {
            autoUpdateStartedRef.current = true;
            setAutoUpdateState({
              phase: 'downloading',
              percent: 0,
              message: `v${info.latestVersion} を自動ダウンロード中...`,
            });
            void window.shutterVaultDesktop
              .downloadUpdate(info.downloadUrl, info.assetName)
              .then((res) => {
                if (res.ok && res.filePath) {
                  setAutoUpdateState({
                    phase: 'ready',
                    percent: 100,
                    message: `v${info.latestVersion} の準備が完了しました`,
                    filePath: res.filePath,
                    countdown: 5,
                  });
                } else {
                  setAutoUpdateState({
                    phase: 'error',
                    percent: 0,
                    message: res.error || '自動ダウンロードに失敗しました',
                  });
                }
              });
          }
        }
      })
      .catch(() => {
        // オフライン時は静かに無視
      });

    const unsubProgress = window.shutterVaultDesktop?.onUpdateProgress?.((ev) => {
      setAutoUpdateState((prev) => ({
        ...prev,
        phase: ev.phase,
        percent: ev.percent,
        message: ev.message,
      }));
    });

    // 初回起動・アップデート後のガイド自動表示：
    // - 新規ユーザー（seenVersion なし）: 吹き出しガイド（welcome）
    // - v1.0.4 へのアップデート初回: 吹き出しガイド（welcome）
    // - v1.0.5 以降の既存ユーザー: アップデート変更点のみ（whats-new）
    try {
      const seenVersion = localStorage.getItem('shutterVault_seenVersion');
      if (!seenVersion) {
        setGuideMode('welcome');
      } else if (seenVersion !== CURRENT_APP_VERSION) {
        setGuideMode(CURRENT_APP_VERSION === '1.0.4' ? 'welcome' : 'whats-new');
      }
    } catch {
      // ignore storage errors
    }

    return () => {
      unsubProgress?.();
    };
  }, [fetchMeta]);

  // ダウンロード完了後、カウントダウンが0になったら自動でアップデート適用＆再起動
  useEffect(() => {
    if (
      autoUpdateState.phase !== 'ready' ||
      !autoUpdateState.filePath ||
      updateDismissed ||
      autoUpdateState.countdown === undefined
    ) {
      return;
    }
    if (autoUpdateState.countdown <= 0) {
      const targetPath = autoUpdateState.filePath;
      setAutoUpdateState((prev) => ({
        ...prev,
        phase: 'installing',
        message: 'アップデートを適用して再起動中...',
        countdown: undefined,
      }));
      void window.shutterVaultDesktop?.applyUpdateAndRestart?.(targetPath).then((res) => {
        if (res && !res.ok) {
          setAutoUpdateState({
            phase: 'error',
            percent: 0,
            message: res.error || '自動適用できませんでした',
          });
        }
      });
      return;
    }
    const timer = setTimeout(() => {
      setAutoUpdateState((prev) =>
        prev.phase === 'ready' && prev.countdown !== undefined
          ? { ...prev, countdown: prev.countdown - 1 }
          : prev,
      );
    }, 1000);
    return () => clearTimeout(timer);
  }, [autoUpdateState.phase, autoUpdateState.countdown, autoUpdateState.filePath, updateDismissed]);

  const handleApplyUpdateNow = () => {
    if (!autoUpdateState.filePath) return;
    const targetPath = autoUpdateState.filePath;
    setAutoUpdateState((prev) => ({
      ...prev,
      phase: 'installing',
      message: 'アップデートを適用して再起動中...',
      countdown: undefined,
    }));
    void window.shutterVaultDesktop?.applyUpdateAndRestart?.(targetPath).then((res) => {
      if (res && !res.ok) {
        setAutoUpdateState({
          phase: 'error',
          percent: 0,
          message: res.error || '自動適用できませんでした',
        });
      }
    });
  };

  const handleCloseGuide = () => {
    setGuideMode(null);
    try {
      localStorage.setItem('shutterVault_seenVersion', CURRENT_APP_VERSION);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void fetchPhotos();
  }, [fetchPhotos]);

  // リアルタイム自動更新：サーバーからのSSE通知＆ウィンドウ復帰時の自動ローカル同期
  useEffect(() => {
    const es = new EventSource('/api/events');
    es.addEventListener('library-changed', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { reason?: string };
        // ライトボックス内で自分がステータス/タグを変えた直後は、見ている写真が急に消えないようメタだけ更新
        if (
          lightboxOpenRef.current &&
          (data.reason === 'photo-updated' || data.reason === 'photo-tag-toggled')
        ) {
          void fetchMeta();
          return;
        }
      } catch {
        // ignore
      }
      void refreshAllRef.current(true);
    });

    let lastSyncAt = 0;
    const triggerFocusSync = () => {
      const now = Date.now();
      if (now - lastSyncAt < 1500) return;
      lastSyncAt = now;
      void api
        .syncLibrary()
        .then((res) => {
          if (res.changed) {
            void refreshAllRef.current(true);
          }
        })
        .catch(() => {
          // ignore
        });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerFocusSync();
      }
    };

    window.addEventListener('focus', triggerFocusSync);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      es.close();
      window.removeEventListener('focus', triggerFocusSync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchMeta]);

  // 写真リストが自動更新で減ったときにライトボックスのインデックスが範囲外にならないよう安全ガード
  useEffect(() => {
    if (lightboxIndex === null) return;
    if (photos.length === 0) {
      setLightboxIndex(null);
    } else if (lightboxIndex >= photos.length) {
      setLightboxIndex(photos.length - 1);
    }
  }, [photos.length, lightboxIndex]);

  const handleCloseLightbox = () => {
    setLightboxIndex(null);
    // ライトボックス内での選別・タグ変更を現在の絞り込み一覧へ即反映
    void refreshAll(true);
  };

  const handleUpdatePhoto = async (
    id: number,
    body: { status?: PhotoStatus; rating?: number },
  ) => {
    const updated = await api.updatePhoto(id, body);
    setPhotos((prev) => prev.map((p) => (p.id === id ? updated : p)));
    void fetchMeta();
  };

  const handleToggleTag = async (photoId: number, tagId: number) => {
    const updated = await api.togglePhotoTag(photoId, tagId);
    setPhotos((prev) => prev.map((p) => (p.id === idOf(photoId) ? updated : p)));
    void fetchMeta();
  };

  const idOf = (n: number) => n;

  const handleCreateTag = async (name: string, color: string) => {
    await api.createTag(name, color);
    await fetchMeta();
  };

  const handleDeleteTag = async (tagId: number) => {
    await api.deleteTag(tagId);
    if (selectedTagId === tagId) setSelectedTagId(null);
    await refreshAll();
  };

  const handleRenameDateFolder = async (
    year: string,
    month: string,
    oldDateFolder: string,
    eventName: string,
  ) => {
    setRenameError('');
    try {
      const res = await api.renameDateFolder({ year, month, oldDateFolder, eventName });
      if (
        dateSelection.year === year &&
        dateSelection.month === month &&
        dateSelection.dateFolder === oldDateFolder
      ) {
        setDateSelection({ year, month, dateFolder: res.newDateFolder });
      }
      await refreshAll();
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : 'フォルダ名を変更できませんでした');
    }
  };

  const openHeaderRename = () => {
    if (!dateSelection.dateFolder) return;
    const m = dateSelection.dateFolder.match(/^\d{4}-\d{2}-\d{2}_(.*)$/);
    setHeaderEventInput(m ? m[1] : '');
    setRenameError('');
    setEditingHeaderFolder(true);
  };

  const submitHeaderRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dateSelection.year || !dateSelection.month || !dateSelection.dateFolder) return;
    await handleRenameDateFolder(
      dateSelection.year,
      dateSelection.month,
      dateSelection.dateFolder,
      headerEventInput,
    );
    setEditingHeaderFolder(false);
  };

  const selectedTag = selectedTagId !== null ? tags.find((t) => t.id === selectedTagId) || null : null;

  const titleLabel = dateSelection.dateFolder
    ? dateSelection.dateFolder
    : dateSelection.month
      ? `${dateSelection.year}年 ${Number(dateSelection.month)}月`
      : dateSelection.year
        ? `${dateSelection.year}年`
        : 'すべての写真';

  return (
    <div className="h-screen w-screen flex flex-col bg-[#07070a] text-white/92 overflow-hidden">
      {/* Electron デスクトップ用のカスタムタイトルバー（Macは左上信号ボタンを避けて中央配置） */}
      {window.shutterVaultDesktop?.isDesktop && (
        <div
          className={`h-9 shrink-0 titlebar-drag flex items-center gap-2 px-4 border-b border-white/[0.06] bg-[#09090d] z-50 ${
            window.shutterVaultDesktop.platform === 'darwin' ? 'justify-center' : ''
          }`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#60A5FA]/80 shadow-[0_0_6px_rgba(96,165,250,0.8)]" />
          <span className="text-[11px] font-medium text-white/45 tracking-[0.08em] uppercase">
            ShutterVault
          </span>
        </div>
      )}

      {/* Apple流 "Dim to focus"：シート表示時に背景のライブラリをわずかに奥へ押し込む */}
      <motion.div
        animate={
          anyModalOpen
            ? { scale: 0.982, opacity: 0.72, borderRadius: 16 }
            : { scale: 1, opacity: 1, borderRadius: 0 }
        }
        transition={APPLE_SPRING_SHEET}
        className="flex-1 flex min-h-0 overflow-hidden relative origin-top"
      >
        {/* デスクトップ固定サイドバー */}
        <div className="hidden lg:block h-full shrink-0 z-20">
          <Sidebar
            tree={tree}
            counts={counts}
            tags={tags}
            dateSelection={dateSelection}
            statusFilter={statusFilter}
            selectedTagId={selectedTagId}
            keyBindings={keyBindings}
            onSelectDate={setDateSelection}
            onSelectStatus={setStatusFilter}
            onSelectTag={setSelectedTagId}
            onCreateTag={handleCreateTag}
            onDeleteTag={handleDeleteTag}
            onRenameDateFolder={handleRenameDateFolder}
            onOpenImport={() => setShowImport(true)}
            onOpenCleanup={() => setShowCleanup(true)}
            onOpenSettings={() => setShowSettings(true)}
          />
        </div>

        {/* モバイル（iPhone等）ドロワーサイドバー */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <div className="fixed inset-0 z-40 lg:hidden flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                onClick={() => setMobileMenuOpen(false)}
                className="fixed inset-0 bg-black/65 backdrop-blur-sm"
              />
              <motion.div
                initial={{ x: -292 }}
                animate={{ x: 0 }}
                exit={{ x: -292 }}
                transition={APPLE_SPRING_SHEET}
                className="relative z-10 h-full"
              >
                <Sidebar
                  tree={tree}
                  counts={counts}
                  tags={tags}
                  dateSelection={dateSelection}
                  statusFilter={statusFilter}
                  selectedTagId={selectedTagId}
                  keyBindings={keyBindings}
                  onSelectDate={setDateSelection}
                  onSelectStatus={setStatusFilter}
                  onSelectTag={setSelectedTagId}
                  onCreateTag={handleCreateTag}
                  onDeleteTag={handleDeleteTag}
                  onRenameDateFolder={handleRenameDateFolder}
                  onOpenImport={() => setShowImport(true)}
                  onOpenCleanup={() => setShowCleanup(true)}
                  onOpenSettings={() => setShowSettings(true)}
                  onCloseMobile={() => setMobileMenuOpen(false)}
                />
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* メインコンテンツ（写真がすりガラスヘッダーの裏を透けて流れる構造） */}
        <main className="flex-1 relative flex flex-col min-w-0 min-h-0 sv-studio-canvas">
          {/* フローティング上部クローム */}
          <header className="absolute top-0 inset-x-0 z-20 apple-chrome-glass px-3 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="apple-press lg:hidden p-2 rounded-xl bg-white/[0.09] hover:bg-white/[0.15] text-white/90 cursor-pointer"
                aria-label="メニューを開く"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                {editingHeaderFolder && dateSelection.dateFolder ? (
                  <form
                    onSubmit={(e) => void submitHeaderRename(e)}
                    className="flex items-center gap-1.5"
                  >
                    <span className="text-xs font-mono text-white/50">
                      {(dateSelection.dateFolder.match(/^(\d{4}-\d{2}-\d{2})/) || [
                        '',
                        dateSelection.dateFolder,
                      ])[1]}
                      _
                    </span>
                    <input
                      type="text"
                      value={headerEventInput}
                      onChange={(e) => setHeaderEventInput(e.target.value)}
                      placeholder="イベント名（例: 名古屋ドライブ）"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditingHeaderFolder(false);
                      }}
                      className="w-40 sm:w-52 px-2.5 py-1 rounded-lg bg-black/55 border border-[#0A84FF]/70 text-xs text-white placeholder-white/40 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="apple-press p-1.5 rounded-lg bg-[#0A84FF] hover:bg-[#1E90FF] text-white cursor-pointer"
                      title="保存"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingHeaderFolder(false)}
                      className="apple-press p-1.5 rounded-lg bg-white/10 hover:bg-white/16 text-white/75 cursor-pointer"
                      title="キャンセル"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center gap-2">
                    <h2 className="text-[16px] sm:text-[18px] font-semibold apple-title text-white/95 truncate">
                      {titleLabel}
                    </h2>
                    {dateSelection.dateFolder && (
                      <button
                        onClick={openHeaderRename}
                        className="apple-press inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/[0.09] hover:bg-white/[0.16] text-[11px] font-medium text-[#64D2FF] cursor-pointer shrink-0"
                        title="この日付フォルダにイベント名を付ける・変更する"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>イベント名</span>
                      </button>
                    )}
                  </div>
                )}
                <div className="flex items-center flex-wrap gap-1.5 mt-0.5">
                  <p className="sv-mono text-[11px] text-white/45 font-medium">
                    {photos.length} items
                    {renameError && <span className="text-[#FF453A] ml-2">{renameError}</span>}
                  </p>
                  {selectedTag && (
                    <button
                      onClick={() => setSelectedTagId(null)}
                      className="apple-press inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.11] hover:bg-white/[0.18] text-[10.5px] font-medium text-white cursor-pointer"
                      title="タグの絞り込みを解除"
                    >
                      <Tag className="w-2.5 h-2.5" style={{ color: selectedTag.color }} />
                      <span>{selectedTag.name}</span>
                      <X className="w-2.5 h-2.5 text-white/60" />
                    </button>
                  )}
                  {minRating > 0 && (
                    <button
                      onClick={() => setMinRating(0)}
                      className="apple-press inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFD60A]/15 hover:bg-[#FFD60A]/25 text-[10.5px] font-medium text-[#FFD60A] cursor-pointer"
                      title="★の絞り込みを解除"
                    >
                      <span>★{minRating}以上</span>
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 検索・表示切替・メディア切替・★フィルタ・ソート（統一された精密インセットトレイ） */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* グリッド / マップ 切替 */}
              <div className="flex items-center p-[3px] rounded-full sv-tray">
                <button
                  onClick={() => setViewMode('grid')}
                  className={`apple-press inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-gradient-to-b from-[#2e8cff] to-[#0a74f0] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_2px_8px_rgba(10,132,255,0.45)]'
                      : 'text-white/55 hover:text-white/90'
                  }`}
                >
                  <LayoutGrid className="w-3 h-3" />
                  一覧
                </button>
                <button
                  data-tour="map-btn"
                  onClick={() => setViewMode('map')}
                  className={`apple-press inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
                    viewMode === 'map'
                      ? 'bg-gradient-to-b from-[#2e8cff] to-[#0a74f0] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_2px_8px_rgba(10,132,255,0.45)]'
                      : 'text-white/55 hover:text-white/90'
                  }`}
                >
                  <MapIcon className="w-3 h-3" />
                  マップ
                </button>
              </div>

              {/* すべて / 写真 / 動画 セグメント切替 */}
              <div className="flex items-center p-[3px] rounded-full sv-tray">
                {(
                  [
                    { key: 'all', label: 'すべて' },
                    { key: 'photo', label: '写真' },
                    { key: 'video', label: '動画' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    onClick={() => setMediaFilter(item.key)}
                    className={`apple-press px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
                      mediaFilter === item.key
                        ? 'bg-white/[0.15] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
                        : 'text-white/50 hover:text-white/85'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="検索"
                  className="sv-tray w-32 sm:w-44 pl-8 pr-3 py-1.5 rounded-full text-xs text-white placeholder-white/35 focus:outline-none focus:bg-white/[0.08] focus:border-[#60A5FA]/55 transition"
                />
              </div>

              {/* ★絞り込み */}
              <div className="hidden sm:flex items-center gap-0.5 px-2.5 py-1.5 rounded-full sv-tray">
                {[1, 2, 3, 4, 5].map((s) => (
                  <button
                    key={s}
                    onClick={() => setMinRating((cur) => (cur === s ? 0 : s))}
                    className="apple-press p-0.5 cursor-pointer"
                    title={`★${s}以上`}
                  >
                    <Star
                      className={`w-3.5 h-3.5 transition ${
                        s <= minRating
                          ? 'fill-[#FFD60A] text-[#FFD60A] drop-shadow-[0_0_6px_rgba(255,214,10,0.45)]'
                          : 'text-white/25 hover:text-white/65'
                      }`}
                    />
                  </button>
                ))}
              </div>

              {/* ソート */}
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full sv-tray">
                <SlidersHorizontal className="w-3.5 h-3.5 text-white/50" />
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortOption)}
                  className="bg-transparent text-xs text-white/90 focus:outline-none cursor-pointer"
                >
                  <option value="taken_desc" className="bg-[#121318]">
                    撮影日 新しい順
                  </option>
                  <option value="taken_asc" className="bg-[#121318]">
                    撮影日 古い順
                  </option>
                  <option value="rating_desc" className="bg-[#121318]">
                    ★評価 高い順
                  </option>
                  <option value="name_asc" className="bg-[#121318]">
                    ファイル名順
                  </option>
                </select>
              </div>
            </div>
          </header>

          {/* フローティングヘッダー直下の柔らかいスクロールエッジフェード（一覧表示時） */}
          {viewMode === 'grid' && (
            <div className="absolute top-[60px] inset-x-0 h-5 apple-scroll-edge-top z-10" />
          )}

          {/* メイン表示エリア（一覧グリッド または Googleマップ風撮影地マップ） */}
          {viewMode === 'map' ? (
            <MapView
              photos={photos}
              onOpenLightboxById={(photoId) => {
                const idx = photos.findIndex((p) => p.id === photoId);
                if (idx >= 0) setLightboxIndex(idx);
              }}
              onRefresh={() => refreshAll(true)}
            />
          ) : (
            <div className="flex-1 overflow-y-auto flex flex-col">
              <PhotoGrid
                photos={photos}
                loading={loading}
                onSelectPhoto={(idx) => setLightboxIndex(idx)}
                onOpenImport={() => setShowImport(true)}
              />
            </div>
          )}
        </main>
      </motion.div>

      {/* 拡大ライトボックス */}
      <AnimatePresence>
        {lightboxIndex !== null && photos[lightboxIndex] && (
          <Lightbox
            photos={photos}
            currentIndex={lightboxIndex}
            allTags={tags}
            keyBindings={keyBindings}
            onClose={handleCloseLightbox}
            onChangeIndex={setLightboxIndex}
            onUpdatePhoto={handleUpdatePhoto}
            onToggleTag={handleToggleTag}
          />
        )}
      </AnimatePresence>

      {/* モーダル群（AnimatePresenceでガラスの出現・退場を滑らかに） */}
      <AnimatePresence>
        {showImport && (
          <ImportModal
            onClose={() => setShowImport(false)}
            onImportDone={() => void refreshAll(true)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showCleanup && (
          <CleanupModal
            onClose={() => setShowCleanup(false)}
            onCleanupDone={() => void refreshAll(true)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showSettings && (
          <SettingsModal
            onClose={() => setShowSettings(false)}
            onSettingsSaved={(updated) => {
              if (updated.keyBindings) setKeyBindings(updated.keyBindings);
              void refreshAll();
            }}
            onOpenGuide={() => setGuideMode('welcome')}
          />
        )}
      </AnimatePresence>

      {/* 初回起動・アプデ新機能オーバーレイガイド */}
      <AnimatePresence>
        {guideMode && (
          <OnboardingOverlay
            mode={guideMode}
            keyBindings={keyBindings}
            onClose={handleCloseGuide}
            onSwitchMode={setGuideMode}
          />
        )}
      </AnimatePresence>

      {/* 新バージョン自動アップデート通知ピル */}
      <AnimatePresence>
        {updateInfo?.hasUpdate && !updateDismissed && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={APPLE_SPRING_SHEET}
            className="fixed bottom-4 right-4 z-40 max-w-sm apple-pill-glass rounded-2xl p-3.5 flex items-center gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-[#0A84FF]/20 border border-[#0A84FF]/40 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-[#64D2FF]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white">
                {autoUpdateState.phase === 'downloading'
                  ? `v${updateInfo.latestVersion} を自動ダウンロード中...`
                  : autoUpdateState.phase === 'ready'
                    ? `v${updateInfo.latestVersion} の準備ができました`
                    : autoUpdateState.phase === 'installing'
                      ? 'アップデートを適用中...'
                      : `最新版 v${updateInfo.latestVersion} があります`}
              </div>
              <div className="text-[11px] text-white/55 truncate mt-0.5">
                {autoUpdateState.phase === 'downloading'
                  ? `${autoUpdateState.percent}%（完了後に自動で更新します）`
                  : autoUpdateState.phase === 'ready' && autoUpdateState.countdown !== undefined
                    ? `あと ${autoUpdateState.countdown} 秒で自動再起動して更新します`
                    : autoUpdateState.phase === 'error'
                      ? autoUpdateState.message
                      : `${updateInfo.platformLabel} 用（データはそのままで更新）`}
              </div>

              {autoUpdateState.phase === 'downloading' && (
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden mt-2">
                  <div
                    className="h-full bg-[#0A84FF] transition-all duration-200"
                    style={{ width: `${Math.max(4, autoUpdateState.percent)}%` }}
                  />
                </div>
              )}

              <div className="flex items-center gap-2 mt-2">
                {autoUpdateState.phase === 'ready' ? (
                  <>
                    <button
                      onClick={handleApplyUpdateNow}
                      className="apple-press inline-flex items-center gap-1 px-3 py-1 rounded-full sv-primary-btn text-[11px] font-semibold text-white cursor-pointer"
                    >
                      今すぐ再起動して更新
                    </button>
                    <button
                      onClick={() => setUpdateDismissed(true)}
                      className="text-[11px] text-white/50 hover:text-white/85 cursor-pointer"
                    >
                      あとで
                    </button>
                  </>
                ) : autoUpdateState.phase === 'downloading' ||
                  autoUpdateState.phase === 'installing' ? (
                  <button
                    onClick={() => setUpdateDismissed(true)}
                    className="text-[11px] text-white/50 hover:text-white/85 cursor-pointer"
                  >
                    キャンセル
                  </button>
                ) : (
                  <>
                    <a
                      href={updateInfo.downloadUrl || updateInfo.releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="apple-press inline-flex items-center gap-1 px-3 py-1 rounded-full sv-primary-btn text-[11px] font-semibold text-white"
                    >
                      <Download className="w-3 h-3" />
                      手動ダウンロード
                    </a>
                    <button
                      onClick={() => setUpdateDismissed(true)}
                      className="text-[11px] text-white/50 hover:text-white/85 cursor-pointer"
                    >
                      あとで
                    </button>
                  </>
                )}
              </div>
            </div>
            <button
              onClick={() => setUpdateDismissed(true)}
              className="self-start p-1 rounded-full text-white/40 hover:text-white cursor-pointer"
              aria-label="閉じる"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
