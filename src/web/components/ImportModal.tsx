import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Download,
  FolderInput,
  FolderOutput,
  FolderSearch,
  HardDrive,
  Images,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import type { ImportJobStatus, ImportPreviewResult, SdCardInfo } from '../../shared/types';
import { api } from '../api';
import { APPLE_SPRING_SHEET } from '../appleMotion';

interface ImportModalProps {
  onClose: () => void;
  onImportDone: () => void;
}

export const ImportModal: React.FC<ImportModalProps> = ({ onClose, onImportDone }) => {
  const [sdCards, setSdCards] = useState<SdCardInfo[]>([]);
  const [scanningCards, setScanningCards] = useState(false);
  const [sourceDir, setSourceDir] = useState('');
  const [destDir, setDestDir] = useState('');
  const [defaultDestDir, setDefaultDestDir] = useState('');
  const [saveDestAsDefault, setSaveDestAsDefault] = useState(true);
  const [eventName, setEventName] = useState('');

  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [selectedDates, setSelectedDates] = useState<Set<string>>(new Set());

  const [job, setJob] = useState<ImportJobStatus | null>(null);
  const [error, setError] = useState('');

  const loadPreviewForDir = async (dir: string) => {
    const trimmed = dir.trim();
    if (!trimmed) {
      setPreview(null);
      setSelectedDates(new Set());
      return;
    }
    setLoadingPreview(true);
    setError('');
    try {
      const res = await api.previewImport(trimmed);
      setPreview(res);
      const defaultSelected = new Set<string>(
        res.dates.filter((d) => d.newPairs > 0).map((d) => d.date),
      );
      setSelectedDates(defaultSelected);
    } catch (err) {
      setPreview(null);
      setSelectedDates(new Set());
      setError(err instanceof Error ? err.message : '日付一覧を読み込めませんでした');
    } finally {
      setLoadingPreview(false);
    }
  };

  const loadSdCards = async () => {
    setScanningCards(true);
    try {
      const list = await api.detectSdCards();
      setSdCards(list);
      if (list.length > 0 && !sourceDir) {
        const firstPath = list[0].dcimPath;
        setSourceDir(firstPath);
        void loadPreviewForDir(firstPath);
      }
    } catch {
      // ignore
    } finally {
      setScanningCards(false);
    }
  };

  useEffect(() => {
    void loadSdCards();
    void api.getSettings().then((cfg) => {
      setDestDir(cfg.photosDir);
      setDefaultDestDir(cfg.photosDir);
    });
    void api.getImportStatus().then((st) => {
      if (st.state === 'running') setJob(st);
    });
  }, []);

  useEffect(() => {
    if (!job || job.state !== 'running') return;
    const timer = setInterval(async () => {
      try {
        const next = await api.getImportStatus();
        setJob(next);
        if (next.state === 'done' || next.state === 'error') {
          onImportDone();
        }
      } catch {
        // ignore
      }
    }, 500);
    return () => clearInterval(timer);
  }, [job?.state, onImportDone]);

  const handleSelectSdCard = (dcimPath: string) => {
    setSourceDir(dcimPath);
    void loadPreviewForDir(dcimPath);
  };

  const handleBrowseSourceFolder = async () => {
    if (window.shutterVaultDesktop?.selectFolder) {
      const picked = await window.shutterVaultDesktop.selectFolder(sourceDir || undefined);
      if (picked) {
        setSourceDir(picked);
        void loadPreviewForDir(picked);
      }
    }
  };

  const handleBrowseDestFolder = async () => {
    if (window.shutterVaultDesktop?.selectFolder) {
      const picked = await window.shutterVaultDesktop.selectFolder(destDir || undefined);
      if (picked) {
        setDestDir(picked);
      }
    }
  };

  const toggleDate = (date: string) => {
    setSelectedDates((prev) => {
      const next = new Set(prev);
      if (next.has(date)) {
        next.delete(date);
      } else {
        next.add(date);
      }
      return next;
    });
  };

  const selectAllDates = () => {
    if (!preview) return;
    setSelectedDates(new Set(preview.dates.map((d) => d.date)));
  };

  const selectNewOnlyDates = () => {
    if (!preview) return;
    setSelectedDates(new Set(preview.dates.filter((d) => d.newPairs > 0).map((d) => d.date)));
  };

  const clearSelectedDates = () => {
    setSelectedDates(new Set());
  };

  const handleStartImport = async () => {
    setError('');
    if (!sourceDir.trim()) {
      setError('取り込み元のSDカードまたはローカルフォルダを指定してください。');
      return;
    }
    if (!destDir.trim()) {
      setError('取り込み先（保存先）のローカルフォルダを指定してください。');
      return;
    }
    if (preview && preview.dates.length > 0 && selectedDates.size === 0) {
      setError('取り込む日付を1つ以上選んでください。');
      return;
    }
    try {
      const datesArray =
        preview && preview.dates.length > 0 ? Array.from(selectedDates) : undefined;
      const started = await api.startImport({
        sourceDir: sourceDir.trim(),
        destDir: destDir.trim(),
        saveDestAsDefault,
        eventName: eventName.trim() || undefined,
        selectedDates: datesArray,
      });
      if (saveDestAsDefault) {
        setDefaultDestDir(destDir.trim());
      }
      setJob(started);
    } catch (err) {
      setError(err instanceof Error ? err.message : '取り込みを開始できませんでした');
    }
  };

  const handleScanExisting = async () => {
    setError('');
    try {
      const started = await api.scanLibrary();
      setJob(started);
    } catch (err) {
      setError(err instanceof Error ? err.message : '再スキャンを開始できませんでした');
    }
  };

  const handleResetForAnother = () => {
    setJob(null);
    setError('');
    if (sourceDir) {
      void loadPreviewForDir(sourceDir);
    } else {
      void loadSdCards();
    }
  };

  const selectedPhotoStats = preview
    ? preview.dates.reduce(
        (acc, d) => {
          if (selectedDates.has(d.date)) {
            acc.total += d.totalPairs;
            acc.newPairs += d.newPairs;
          }
          return acc;
        },
        { total: 0, newPairs: 0 },
      )
    : { total: 0, newPairs: 0 };

  const progressPct =
    job && job.total > 0 ? Math.min(100, Math.round((job.processed / job.total) * 100)) : 0;
  const isDone = job?.state === 'done';
  const isRunning = job?.state === 'running';
  const isError = job?.state === 'error';
  const isDestChanged = Boolean(destDir.trim() && defaultDestDir && destDir.trim() !== defaultDestDir);
  const canStart =
    !isRunning &&
    Boolean(sourceDir.trim()) &&
    Boolean(destDir.trim()) &&
    (!preview || preview.dates.length === 0 || selectedDates.size > 0);

  const sampleDate =
    preview && selectedDates.size > 0
      ? Array.from(selectedDates).sort().reverse()[0]
      : '2026-12-22';
  const [sampleY, sampleM] = sampleDate.split('-');
  const sampleSuffix = eventName.trim()
    ? `_${eventName.trim().replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '_')}`
    : '';
  const isMac = window.shutterVaultDesktop?.platform === 'darwin';
  const sep = isMac ? '/' : '\\';
  const samplePathPreview = `${destDir.trim().replace(/[\\/]+$/, '')}${sep}${sampleY || '2026'}${sep}${
    sampleM || '12'
  }${sep}${sampleDate}${sampleSuffix}${sep}`;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isRunning) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 14, filter: 'blur(6px)' }}
        animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
        exit={{ opacity: 0, scale: 0.97, y: 8, filter: 'blur(4px)' }}
        transition={APPLE_SPRING_SHEET}
        className="w-full max-w-xl max-h-[92vh] flex flex-col glass-panel rounded-[26px] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            {isDone ? (
              <CheckCircle2 className="w-5 h-5 text-[#30D158]" />
            ) : (
              <Download className="w-5 h-5 text-[#0A84FF]" />
            )}
            <h2 className="text-base font-semibold apple-title text-white">
              {isDone ? '取り込みが完了しました' : 'SDカード・ローカルフォルダから取り込む'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="apple-press p-1.5 rounded-full text-white/55 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {isDone && job ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              className="space-y-5"
            >
              <div className="p-6 rounded-3xl bg-[#30D158]/10 border border-[#30D158]/30 flex flex-col items-center text-center">
                <div className="w-14 h-14 rounded-full bg-[#30D158]/20 border border-[#30D158]/40 flex items-center justify-center mb-3">
                  <CheckCircle2 className="w-8 h-8 text-[#30D158]" />
                </div>
                <div className="text-lg font-bold text-white apple-title">
                  取り込みが完了しました！
                </div>
                <p className="text-xs text-white/70 mt-1">
                  保存先：<span className="font-mono text-white/90">{destDir}</span>
                </p>

                <div className="grid grid-cols-3 gap-2.5 w-full mt-5">
                  <div className="p-3 rounded-2xl bg-black/30 border border-white/[0.07]">
                    <div className="text-[11px] text-white/55">新規取り込み</div>
                    <div className="text-xl font-bold text-[#30D158] tabular-nums mt-0.5">
                      {job.imported}
                      <span className="text-xs font-normal text-white/50 ml-0.5">枚</span>
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-black/30 border border-white/[0.07]">
                    <div className="text-[11px] text-white/55">重複スキップ</div>
                    <div className="text-xl font-bold text-white/90 tabular-nums mt-0.5">
                      {job.skipped}
                      <span className="text-xs font-normal text-white/50 ml-0.5">枚</span>
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-black/30 border border-white/[0.07]">
                    <div className="text-[11px] text-white/55">失敗</div>
                    <div
                      className={`text-xl font-bold tabular-nums mt-0.5 ${
                        job.failed > 0 ? 'text-[#FF453A]' : 'text-white/35'
                      }`}
                    >
                      {job.failed}
                      <span className="text-xs font-normal text-white/50 ml-0.5">枚</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
                <button
                  onClick={handleResetForAnother}
                  className="text-xs text-white/55 hover:text-white underline underline-offset-4 cursor-pointer"
                >
                  他の日付・フォルダを取り込む
                </button>

                <button
                  onClick={onClose}
                  className="apple-press inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#30D158] hover:bg-[#3CE065] text-xs font-bold text-black shadow-lg shadow-[#30D158]/25 cursor-pointer"
                >
                  <Images className="w-4 h-4" />
                  完了して写真を見る
                </button>
              </div>
            </motion.div>
          ) : (
            <>
              {/* 1. 取り込み元（SDカード または PCの任意フォルダ） */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-white/85">
                    <FolderInput className="w-3.5 h-3.5 text-[#0A84FF]" />
                    1. 取り込み元（SDカード / PCフォルダ）
                  </span>
                  <button
                    onClick={() => void loadSdCards()}
                    disabled={isRunning}
                    className="inline-flex items-center gap-1 text-xs text-[#0A84FF] hover:text-[#64D2FF] disabled:opacity-40 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${scanningCards ? 'animate-spin' : ''}`} />
                    SD再検出
                  </button>
                </div>

                {sdCards.length > 0 && (
                  <div className="space-y-1.5">
                    {sdCards.map((card) => (
                      <button
                        key={card.dcimPath}
                        disabled={isRunning}
                        onClick={() => handleSelectSdCard(card.dcimPath)}
                        className={`apple-press w-full flex items-center justify-between p-2.5 rounded-2xl border text-left cursor-pointer disabled:opacity-50 ${
                          sourceDir === card.dcimPath
                            ? 'bg-[#0A84FF]/15 border-[#0A84FF]/55 text-white'
                            : 'bg-white/[0.04] border-white/[0.08] text-white/80 hover:bg-white/[0.08]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <HardDrive className="w-4 h-4 text-[#0A84FF]" />
                          <div>
                            <div className="text-xs font-semibold">{card.label}</div>
                            <div className="text-[11px] text-white/50">{card.dcimPath}</div>
                          </div>
                        </div>
                        <span className="text-xs font-medium text-[#64D2FF]">
                          {card.fileCount} ファイル
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={sourceDir}
                    disabled={isRunning}
                    onChange={(e) => {
                      setSourceDir(e.target.value);
                      setPreview(null);
                      setSelectedDates(new Set());
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void loadPreviewForDir(sourceDir);
                      }
                    }}
                    placeholder="SDカードやPCのフォルダパス（例: E:\DCIM / D:\旅行写真）"
                    className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white placeholder-white/35 focus:outline-none focus:border-[#0A84FF] disabled:opacity-50"
                  />
                  {window.shutterVaultDesktop?.isDesktop && (
                    <button
                      disabled={isRunning}
                      onClick={() => void handleBrowseSourceFolder()}
                      className="apple-press px-3 py-2 rounded-xl bg-white/[0.1] hover:bg-white/[0.18] disabled:opacity-40 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <FolderSearch className="w-3.5 h-3.5 text-[#64D2FF]" />
                      フォルダ選択
                    </button>
                  )}
                  <button
                    disabled={isRunning || loadingPreview || !sourceDir.trim()}
                    onClick={() => void loadPreviewForDir(sourceDir)}
                    className="apple-press px-3 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] disabled:opacity-40 text-xs text-[#64D2FF] cursor-pointer shrink-0"
                  >
                    読込
                  </button>
                </div>
              </div>

              {/* 2. 取り込む日付の選択リスト */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-white/85">
                    <Calendar className="w-3.5 h-3.5 text-[#0A84FF]" />
                    2. 取り込む日付を選択
                    {preview && (
                      <span className="text-[11px] font-normal text-white/50">
                        （{selectedDates.size} / {preview.dates.length} 日選択中）
                      </span>
                    )}
                  </span>

                  {preview && preview.dates.length > 0 && !isRunning && (
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={selectNewOnlyDates}
                        className="text-[#0A84FF] hover:text-[#64D2FF] cursor-pointer"
                      >
                        未取込のみ
                      </button>
                      <span className="text-white/25">|</span>
                      <button
                        type="button"
                        onClick={selectAllDates}
                        className="text-white/75 hover:text-white cursor-pointer"
                      >
                        すべて
                      </button>
                      <span className="text-white/25">|</span>
                      <button
                        type="button"
                        onClick={clearSelectedDates}
                        className="text-white/50 hover:text-white/80 cursor-pointer"
                      >
                        解除
                      </button>
                    </div>
                  )}
                </div>

                {loadingPreview ? (
                  <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-center gap-2 text-xs text-white/55">
                    <Loader2 className="w-4 h-4 animate-spin text-[#0A84FF]" />
                    撮影日ごとに写真を集計しています...
                  </div>
                ) : preview ? (
                  preview.dates.length === 0 ? (
                    <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/[0.06] text-xs text-white/55">
                      このフォルダに対象の写真・動画（RAW / JPEG / MP4 / MOV 等）が見つかりませんでした。
                    </div>
                  ) : (
                    <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                      {preview.dates.map((group) => {
                        const checked = selectedDates.has(group.date);
                        const allDone = group.newPairs === 0;
                        return (
                          <button
                            key={group.date}
                            type="button"
                            disabled={isRunning}
                            onClick={() => toggleDate(group.date)}
                            className={`apple-press w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left cursor-pointer disabled:opacity-50 ${
                              checked
                                ? 'bg-[#0A84FF]/15 border-[#0A84FF]/55 text-white'
                                : 'bg-white/[0.03] border-white/[0.07] text-white/80 hover:bg-white/[0.07]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                  checked
                                    ? 'bg-[#0A84FF] border-[#0A84FF] text-white'
                                    : 'border-white/35 bg-transparent'
                                }`}
                              >
                                {checked && <Check className="w-3 h-3 stroke-[3]" />}
                              </span>
                              <div>
                                <div className="text-xs font-semibold font-mono">{group.date}</div>
                                <div className="text-[11px] text-white/50">
                                  計 {group.totalPairs} 件
                                  {group.rawCount > 0 && ` (RAW ${group.rawCount})`}
                                  {group.videoCount > 0 && ` (動画 ${group.videoCount})`}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {allDone ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.08] text-white/50">
                                  取込済
                                </span>
                              ) : (
                                <>
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#0A84FF]/20 text-[#64D2FF] border border-[#0A84FF]/35">
                                    未取込 {group.newPairs}枚
                                  </span>
                                  {group.existingPairs > 0 && (
                                    <span className="text-[10px] text-white/40">
                                      (済 {group.existingPairs})
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )
                ) : (
                  <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/[0.06] text-xs text-white/45">
                    取り込み元フォルダを選ぶと、撮影日ごとの写真一覧がここに表示されます。
                  </div>
                )}
              </div>

              {/* 3. 取り込み先（任意のローカル保存先フォルダ） */}
              <div className="space-y-2 pt-1 border-t border-white/[0.07]">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-white/85">
                  <FolderOutput className="w-3.5 h-3.5 text-[#30D158]" />
                  3. 取り込み先フォルダ（保存先を自由に変更できます）
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={destDir}
                    disabled={isRunning}
                    onChange={(e) => setDestDir(e.target.value)}
                    placeholder="例: D:\Antigravity\Photos"
                    className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white placeholder-white/35 focus:outline-none focus:border-[#30D158] disabled:opacity-50 font-mono"
                  />
                  {window.shutterVaultDesktop?.isDesktop && (
                    <button
                      disabled={isRunning}
                      onClick={() => void handleBrowseDestFolder()}
                      className="apple-press px-3 py-2 rounded-xl bg-white/[0.1] hover:bg-white/[0.18] disabled:opacity-40 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <FolderSearch className="w-3.5 h-3.5 text-[#30D158]" />
                      保存先を選ぶ
                    </button>
                  )}
                </div>

                {/* イベント名 & 保存先パスプレビュー */}
                <input
                  type="text"
                  value={eventName}
                  disabled={isRunning}
                  onChange={(e) => setEventName(e.target.value)}
                  placeholder="イベント名（任意・例: 箱根ドライブ）"
                  className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white placeholder-white/35 focus:outline-none focus:border-[#0A84FF] disabled:opacity-50"
                />

                {destDir.trim() && (
                  <div className="text-[11px] text-white/45 font-mono truncate">
                    保存イメージ: <span className="text-white/75">{samplePathPreview}</span>
                  </div>
                )}

                {isDestChanged && (
                  <label className="flex items-center gap-2 text-[11px] text-white/70 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={saveDestAsDefault}
                      onChange={(e) => setSaveDestAsDefault(e.target.checked)}
                      className="accent-[#0A84FF] rounded"
                    />
                    次回からもこのフォルダを標準の保存先として使う
                  </label>
                )}
              </div>

              {(error || isError) && (
                <div className="p-3 rounded-xl bg-[#FF453A]/15 border border-[#FF453A]/35 text-xs text-[#FF6961] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error || job?.message}</span>
                </div>
              )}

              {/* 取り込み中プログレス */}
              {isRunning && job && (
                <div className="p-4 rounded-2xl bg-[#0A84FF]/12 border border-[#0A84FF]/30 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-semibold text-white">
                      <Loader2 className="w-4 h-4 text-[#0A84FF] animate-spin" />
                      取り込み中... ({progressPct}%)
                    </span>
                    <span className="text-[#64D2FF] font-mono tabular-nums">
                      {job.processed} / {job.total}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-black/50 overflow-hidden">
                    <div
                      className="h-full bg-[#0A84FF] transition-all duration-200"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  {job.currentFile && (
                    <div className="text-[11px] text-white/70 truncate">
                      処理中: {job.currentFile}
                    </div>
                  )}
                </div>
              )}

              {/* フッターボタン */}
              <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
                <button
                  onClick={() => void handleScanExisting()}
                  disabled={isRunning}
                  className="text-xs text-white/50 hover:text-white/85 underline underline-offset-4 disabled:opacity-40 cursor-pointer"
                >
                  保存先フォルダを再スキャン
                </button>

                <div className="flex gap-2">
                  <button
                    onClick={onClose}
                    className="apple-press px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white/85 cursor-pointer"
                  >
                    閉じる
                  </button>
                  <button
                    onClick={() => void handleStartImport()}
                    disabled={!canStart}
                    className="apple-press inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0A84FF] hover:bg-[#1E90FF] disabled:opacity-40 text-xs font-semibold text-white shadow-lg shadow-[#0A84FF]/25 cursor-pointer"
                  >
                    {isRunning && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {isRunning
                      ? '取り込み中...'
                      : preview && selectedDates.size > 0
                        ? `選択した ${selectedPhotoStats.total}枚 を取り込む`
                        : '取り込み開始'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
