import React, { useState } from 'react';
import {
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Download,
  EyeOff,
  FolderOpen,
  Images,
  Pencil,
  Plus,
  Settings,
  Sparkles,
  Tag,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_KEY_BINDINGS,
  type DateTreeYear,
  type KeyBindings,
  type StatusCounts,
  type StatusFilter,
  type TagItem,
} from '../../shared/types';
import { formatKeyLabel } from './SettingsModal';

export interface DateSelection {
  year?: string;
  month?: string;
  dateFolder?: string;
}

interface SidebarProps {
  tree: DateTreeYear[];
  counts: StatusCounts;
  tags: TagItem[];
  dateSelection: DateSelection;
  statusFilter: StatusFilter;
  selectedTagId: number | null;
  keyBindings?: KeyBindings;
  onSelectDate: (sel: DateSelection) => void;
  onSelectStatus: (status: StatusFilter) => void;
  onSelectTag: (tagId: number | null) => void;
  onCreateTag: (name: string, color: string) => Promise<void>;
  onDeleteTag: (tagId: number) => Promise<void>;
  onRenameDateFolder: (
    year: string,
    month: string,
    oldDateFolder: string,
    eventName: string,
  ) => Promise<void>;
  onOpenImport: () => void;
  onOpenCleanup: () => void;
  onOpenSettings: () => void;
  onCloseMobile?: () => void;
}

// Apple HIG Dark Mode System Colors
const TAG_COLORS = ['#0A84FF', '#FF9F0A', '#30D158', '#FF375F', '#BF5AF2', '#64D2FF'];

export const Sidebar: React.FC<SidebarProps> = ({
  tree,
  counts,
  tags,
  dateSelection,
  statusFilter,
  selectedTagId,
  keyBindings = DEFAULT_KEY_BINDINGS,
  onSelectDate,
  onSelectStatus,
  onSelectTag,
  onCreateTag,
  onDeleteTag,
  onRenameDateFolder,
  onOpenImport,
  onOpenCleanup,
  onOpenSettings,
  onCloseMobile,
}) => {
  const [expandedYears, setExpandedYears] = useState<Record<string, boolean>>({});
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});
  const [addingTag, setAddingTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(TAG_COLORS[0]);
  const [tagError, setTagError] = useState('');
  const [editingFolderKey, setEditingFolderKey] = useState<string | null>(null);
  const [editingEventName, setEditingEventName] = useState('');
  const [renamingBusy, setRenamingBusy] = useState(false);

  const extractEventPart = (dateFolder: string): string => {
    const m = dateFolder.match(/^\d{4}-\d{2}-\d{2}_(.*)$/);
    return m ? m[1] : '';
  };

  const extractDatePart = (dateFolder: string): string => {
    const m = dateFolder.match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : dateFolder;
  };

  const startEditingFolder = (year: string, month: string, dateFolder: string) => {
    setEditingFolderKey(`${year}/${month}/${dateFolder}`);
    setEditingEventName(extractEventPart(dateFolder));
  };

  const submitFolderRename = async (
    e: React.FormEvent,
    year: string,
    month: string,
    oldDateFolder: string,
  ) => {
    e.preventDefault();
    if (renamingBusy) return;
    setRenamingBusy(true);
    try {
      await onRenameDateFolder(year, month, oldDateFolder, editingEventName);
      setEditingFolderKey(null);
    } finally {
      setRenamingBusy(false);
    }
  };

  const toggleYear = (year: string) => {
    setExpandedYears((prev) => ({ ...prev, [year]: !(prev[year] ?? true) }));
  };

  const toggleMonth = (key: string) => {
    setExpandedMonths((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }));
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    setTagError('');
    try {
      await onCreateTag(newTagName.trim(), newTagColor);
      setNewTagName('');
      setAddingTag(false);
    } catch (err) {
      setTagError(err instanceof Error ? err.message : 'タグを作成できませんでした');
    }
  };

  const handleRemoveTag = async (e: React.MouseEvent, tagId: number) => {
    e.stopPropagation();
    setTagError('');
    try {
      await onDeleteTag(tagId);
    } catch (err) {
      setTagError(err instanceof Error ? err.message : 'タグを削除できませんでした');
    }
  };

  const statusItems: Array<{
    key: StatusFilter;
    label: string;
    count: number;
    icon: React.ReactNode;
    accent?: string;
  }> = [
    {
      key: 'all',
      label: 'すべての写真',
      count: counts.all,
      icon: <Images className="w-[15px] h-[15px] text-[#0A84FF]" />,
    },
    {
      key: 'hide_rejected',
      label: `バツ(${formatKeyLabel(keyBindings.reject)})を隠す`,
      count: counts.hide_rejected,
      icon: <EyeOff className="w-[15px] h-[15px] text-white/60" />,
    },
    {
      key: 'pick',
      label: `採用(${formatKeyLabel(keyBindings.pick)})のみ`,
      count: counts.pick,
      icon: <CheckCircle2 className="w-[15px] h-[15px] text-[#30D158]" />,
    },
    {
      key: 'reject',
      label: `バツ(${formatKeyLabel(keyBindings.reject)})のみ`,
      count: counts.reject,
      icon: <XCircle className="w-[15px] h-[15px] text-[#FF453A]" />,
    },
    {
      key: 'unreviewed',
      label: '未整理のみ',
      count: counts.unreviewed,
      icon: <Circle className="w-[15px] h-[15px] text-white/40" />,
    },
  ];

  return (
    <aside className="flex flex-col h-full w-72 apple-sidebar-glass select-none">
      {/* ブランドヘッダー */}
      <div className="px-4 pt-4 pb-3.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="relative w-9 h-9 rounded-[11px] bg-gradient-to-b from-[#252732] to-[#121319] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_6px_18px_-4px_rgba(0,0,0,0.65)] flex items-center justify-center overflow-hidden">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(96,165,250,0.28),transparent_62%)]" />
            <Camera className="relative w-4 h-4 text-[#60A5FA] drop-shadow-[0_0_8px_rgba(59,130,246,0.55)]" />
          </div>
          <div>
            <h1 className="text-[14.5px] font-semibold apple-title text-white/95 tracking-[-0.02em]">
              ShutterVault
            </h1>
            <p className="text-[10px] uppercase tracking-[0.14em] text-white/40 font-medium">
              Photo Studio
            </p>
          </div>
        </div>
        {onCloseMobile && (
          <button
            onClick={onCloseMobile}
            className="apple-press p-1.5 rounded-full bg-white/[0.08] text-white/70 hover:text-white lg:hidden cursor-pointer"
            aria-label="メニューを閉じる"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* メインアクション（光学的エッジを持つボタン階層） */}
      <div className="px-3 pb-3.5 space-y-2 border-b border-white/[0.065]">
        <button
          data-tour="import-btn"
          onClick={() => {
            onOpenImport();
            onCloseMobile?.();
          }}
          className="apple-press sv-primary-btn w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-[11px] text-white text-[13px] font-medium tracking-[-0.01em] cursor-pointer"
        >
          <Download className="w-4 h-4" />
          写真を取り込む
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            data-tour="cleanup-btn"
            onClick={() => {
              onOpenCleanup();
              onCloseMobile?.();
            }}
            className="apple-press sv-secondary-btn flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[10px] text-white/85 text-xs font-medium cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#FFD60A]" />
            整理を確定
          </button>
          <button
            data-tour="settings-btn"
            onClick={() => {
              onOpenSettings();
              onCloseMobile?.();
            }}
            className="apple-press sv-secondary-btn flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[10px] text-white/85 text-xs font-medium cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-[#64D2FF]" />
            設定
          </button>
        </div>
      </div>

      {/* スクロール領域 */}
      <div className="flex-1 overflow-y-auto px-3 py-3.5 space-y-6">
        {/* ステータス絞り込み */}
        <section data-tour="status-nav">
          <div className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase apple-section-label">
            ライブラリ
          </div>
          <div className="space-y-0.5">
            {statusItems.map((item) => {
              const active = statusFilter === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => {
                    onSelectStatus(item.key);
                    if (item.key === 'all' && selectedTagId !== null) {
                      onSelectTag(null);
                    }
                    onCloseMobile?.();
                  }}
                  className={`apple-press relative w-full flex items-center justify-between px-2.5 py-[7px] rounded-[9px] text-[13px] cursor-pointer ${
                    active && (item.key !== 'all' || selectedTagId === null)
                      ? 'bg-gradient-to-r from-white/[0.11] to-white/[0.05] text-white font-medium border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                      : 'text-white/70 border border-transparent hover:bg-white/[0.045] hover:text-white/95'
                  }`}
                >
                  {active && (item.key !== 'all' || selectedTagId === null) && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full bg-[#60A5FA] shadow-[0_0_8px_rgba(96,165,250,0.8)]" />
                  )}
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    {item.label}
                  </span>
                  <span className="sv-mono text-[11px] text-white/40 font-medium">
                    {item.count}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* タグ一覧 */}
        <section>
          <div className="px-2.5 mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase apple-section-label">タグ</span>
            <div className="flex items-center gap-1.5">
              {selectedTagId !== null && (
                <button
                  onClick={() => onSelectTag(null)}
                  className="text-[11px] text-[#0A84FF] hover:text-[#64D2FF] cursor-pointer"
                >
                  解除
                </button>
              )}
              <button
                onClick={() => {
                  setTagError('');
                  setAddingTag((v) => !v);
                }}
                className="apple-press p-1 rounded-md text-white/45 hover:text-white hover:bg-white/10 cursor-pointer"
                title="新しいタグを作成"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {tagError && (
            <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-[#FF453A]/15 border border-[#FF453A]/35 text-[11px] text-[#FF6961]">
              {tagError}
            </div>
          )}

          {addingTag && (
            <form
              onSubmit={handleAddTag}
              className="mb-2 p-2.5 rounded-2xl bg-white/[0.06] border border-white/[0.09] space-y-2"
            >
              <input
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="タグ名（例: 夜景）"
                autoFocus
                className="w-full px-2.5 py-1.5 rounded-lg bg-black/45 border border-white/12 text-xs text-white placeholder-white/35 focus:outline-none focus:border-[#0A84FF]"
              />
              <div className="flex items-center justify-between">
                <div className="flex gap-1.5">
                  {TAG_COLORS.map((c) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => setNewTagColor(c)}
                      className={`apple-press w-4 h-4 rounded-full cursor-pointer ${
                        newTagColor === c ? 'ring-2 ring-white scale-110' : 'opacity-65'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  className="apple-press px-2.5 py-1 rounded-lg bg-[#0A84FF] hover:bg-[#1E90FF] text-[11px] font-medium text-white cursor-pointer"
                >
                  追加
                </button>
              </div>
            </form>
          )}

          <div className="space-y-0.5">
            {tags.map((tag) => {
              const active = selectedTagId === tag.id;
              return (
                <div
                  key={tag.id}
                  className={`group relative flex items-center justify-between px-2.5 py-[7px] rounded-[9px] text-[13px] transition ${
                    active
                      ? 'bg-gradient-to-r from-white/[0.11] to-white/[0.05] text-white font-medium border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                      : 'text-white/70 border border-transparent hover:bg-white/[0.045] hover:text-white/95'
                  }`}
                >
                  {active && (
                    <span
                      className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full"
                      style={{
                        backgroundColor: tag.color,
                        boxShadow: `0 0 8px ${tag.color}`,
                      }}
                    />
                  )}
                  <button
                    onClick={() => {
                      onSelectTag(active ? null : tag.id);
                      onCloseMobile?.();
                    }}
                    className="flex-1 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <Tag className="w-3.5 h-3.5" style={{ color: tag.color }} />
                    <span>{tag.name}</span>
                  </button>
                  <div className="flex items-center gap-1">
                    <span className="sv-mono text-[11px] text-white/40 font-medium">
                      {tag.count ?? 0}
                    </span>
                    <button
                      onClick={(e) => void handleRemoveTag(e, tag.id)}
                      className="opacity-60 sm:opacity-0 group-hover:opacity-100 p-0.5 rounded text-white/45 hover:text-[#FF453A] transition cursor-pointer"
                      title="タグを削除"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 年 ＞ 月 ＞ 日ツリー */}
        <section>
          <div className="px-2.5 mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase apple-section-label">
              撮影日フォルダ
            </span>
            {(dateSelection.year || dateSelection.month || dateSelection.dateFolder) && (
              <button
                onClick={() => onSelectDate({})}
                className="text-[11px] text-[#0A84FF] hover:text-[#64D2FF] cursor-pointer"
              >
                すべて表示
              </button>
            )}
          </div>

          {tree.length === 0 ? (
            <div className="px-2.5 py-3 text-xs text-white/40">まだ写真が登録されていません</div>
          ) : (
            <div className="space-y-0.5">
              <button
                onClick={() => {
                  onSelectDate({});
                  onCloseMobile?.();
                }}
                className={`apple-press relative w-full flex items-center justify-between px-2.5 py-[7px] rounded-[9px] text-[13px] cursor-pointer ${
                  !dateSelection.year
                    ? 'bg-gradient-to-r from-white/[0.11] to-white/[0.05] text-white font-medium border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                    : 'text-white/70 border border-transparent hover:bg-white/[0.045] hover:text-white/95'
                }`}
              >
                {!dateSelection.year && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full bg-[#60A5FA] shadow-[0_0_8px_rgba(96,165,250,0.8)]" />
                )}
                <span className="flex items-center gap-2.5">
                  <Calendar className="w-3.5 h-3.5 text-[#60A5FA]" />
                  すべての期間
                </span>
                <span className="sv-mono text-[11px] text-white/40 font-medium">
                  {counts.all}
                </span>
              </button>

              {tree.map((y) => {
                const yOpen = expandedYears[y.year] ?? true;
                const yActive = dateSelection.year === y.year && !dateSelection.month;
                return (
                  <div key={y.year}>
                    <div
                      className={`flex items-center justify-between px-2 py-1.5 rounded-[10px] text-[13px] transition ${
                        yActive
                          ? 'bg-white/[0.13] text-white font-medium'
                          : 'text-white/75 hover:bg-white/[0.06]'
                      }`}
                    >
                      <button
                        onClick={() => toggleYear(y.year)}
                        className="p-0.5 text-white/40 hover:text-white cursor-pointer"
                      >
                        {yOpen ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        onClick={() => {
                          onSelectDate({ year: y.year });
                          onCloseMobile?.();
                        }}
                        className="flex-1 text-left ml-1 cursor-pointer"
                      >
                        {y.year}年
                      </button>
                      <span className="text-[11px] text-white/40 tabular-nums">{y.count}</span>
                    </div>

                    {yOpen && (
                      <div className="ml-3 pl-2 border-l border-white/[0.07] space-y-0.5 mt-0.5">
                        {y.months.map((m) => {
                          const mKey = `${y.year}-${m.month}`;
                          const mOpen = expandedMonths[mKey] ?? true;
                          const mActive =
                            dateSelection.year === y.year &&
                            dateSelection.month === m.month &&
                            !dateSelection.dateFolder;
                          return (
                            <div key={mKey}>
                              <div
                                className={`flex items-center justify-between px-2 py-1 rounded-[9px] text-[12.5px] transition ${
                                  mActive
                                    ? 'bg-white/[0.13] text-white font-medium'
                                    : 'text-white/70 hover:bg-white/[0.06]'
                                }`}
                              >
                                <button
                                  onClick={() => toggleMonth(mKey)}
                                  className="p-0.5 text-white/40 hover:text-white cursor-pointer"
                                >
                                  {mOpen ? (
                                    <ChevronDown className="w-3 h-3" />
                                  ) : (
                                    <ChevronRight className="w-3 h-3" />
                                  )}
                                </button>
                                <button
                                  onClick={() => {
                                    onSelectDate({ year: y.year, month: m.month });
                                    onCloseMobile?.();
                                  }}
                                  className="flex-1 text-left ml-1 cursor-pointer"
                                >
                                  {Number(m.month)}月
                                </button>
                                <span className="text-[11px] text-white/40 tabular-nums">
                                  {m.count}
                                </span>
                              </div>

                              {mOpen && (
                                <div className="ml-3 pl-2 border-l border-white/[0.07] space-y-0.5 mt-0.5">
                                  {m.folders.map((f) => {
                                    const fKey = `${y.year}/${m.month}/${f.dateFolder}`;
                                    const isEditing = editingFolderKey === fKey;
                                    const fActive =
                                      dateSelection.year === y.year &&
                                      dateSelection.month === m.month &&
                                      dateSelection.dateFolder === f.dateFolder;

                                    if (isEditing) {
                                      const baseDate = extractDatePart(f.dateFolder);
                                      return (
                                        <form
                                          key={f.dateFolder}
                                          onSubmit={(e) =>
                                            void submitFolderRename(
                                              e,
                                              y.year,
                                              m.month,
                                              f.dateFolder,
                                            )
                                          }
                                          className="p-2 rounded-xl bg-white/[0.07] border border-[#0A84FF]/50 space-y-1.5"
                                        >
                                          <div className="text-[10px] text-white/50 font-mono">
                                            {baseDate}_ の後ろに入力
                                          </div>
                                          <input
                                            type="text"
                                            value={editingEventName}
                                            onChange={(e) => setEditingEventName(e.target.value)}
                                            placeholder="イベント名（空で削除）"
                                            autoFocus
                                            onKeyDown={(e) => {
                                              if (e.key === 'Escape') setEditingFolderKey(null);
                                            }}
                                            className="w-full px-2 py-1 rounded-lg bg-black/50 border border-white/15 text-xs text-white placeholder-white/35 focus:outline-none focus:border-[#0A84FF]"
                                          />
                                          <div className="flex justify-end gap-1">
                                            <button
                                              type="button"
                                              onClick={() => setEditingFolderKey(null)}
                                              className="px-2 py-0.5 rounded-md text-[11px] text-white/50 hover:text-white cursor-pointer"
                                            >
                                              取消
                                            </button>
                                            <button
                                              type="submit"
                                              disabled={renamingBusy}
                                              className="apple-press inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0A84FF] hover:bg-[#1E90FF] text-[11px] font-medium text-white cursor-pointer"
                                            >
                                              <Check className="w-3 h-3" />
                                              保存
                                            </button>
                                          </div>
                                        </form>
                                      );
                                    }

                                    return (
                                      <div
                                        key={f.dateFolder}
                                        className={`group flex items-center justify-between px-2 py-1 rounded-[8px] text-xs transition ${
                                          fActive
                                            ? 'bg-[#0A84FF]/20 text-[#64D2FF] font-medium'
                                            : 'text-white/60 hover:text-white/90 hover:bg-white/[0.06]'
                                        }`}
                                      >
                                        <button
                                          onClick={() => {
                                            onSelectDate({
                                              year: y.year,
                                              month: m.month,
                                              dateFolder: f.dateFolder,
                                            });
                                            onCloseMobile?.();
                                          }}
                                          className="flex-1 flex items-center gap-1.5 truncate text-left cursor-pointer"
                                          title={f.dateFolder}
                                        >
                                          <FolderOpen className="w-3 h-3 shrink-0 opacity-80" />
                                          <span className="truncate">{f.dateFolder}</span>
                                        </button>
                                        <div className="flex items-center gap-1 ml-1 shrink-0">
                                          <button
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              startEditingFolder(y.year, m.month, f.dateFolder);
                                            }}
                                            className="opacity-60 sm:opacity-0 group-hover:opacity-100 p-0.5 rounded text-white/50 hover:text-[#64D2FF] hover:bg-white/10 transition cursor-pointer"
                                            title="イベント名を付ける・変更"
                                          >
                                            <Pencil className="w-3 h-3" />
                                          </button>
                                          <span className="text-[11px] text-white/35 tabular-nums">
                                            {f.count}
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};
