import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Check, CheckCircle2, Loader2, Sparkles, Trash2, X } from 'lucide-react';
import type { CleanupPreview, CleanupResult, KeepCleanupMode } from '../../shared/types';
import { api, formatBytes } from '../api';
import { APPLE_SPRING_SHEET } from '../appleMotion';

interface CleanupModalProps {
  onClose: () => void;
  onCleanupDone: () => void;
}

export const CleanupModal: React.FC<CleanupModalProps> = ({ onClose, onCleanupDone }) => {
  const [preview, setPreview] = useState<CleanupPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CleanupResult | null>(null);

  const [deleteRejected, setDeleteRejected] = useState(true);
  const [keepMode, setKeepMode] = useState<KeepCleanupMode>('delete_jpeg');

  useEffect(() => {
    void api
      .getCleanupPreview()
      .then(setPreview)
      .finally(() => setLoading(false));
  }, []);

  const handleExecute = async () => {
    setRunning(true);
    try {
      const res = await api.executeCleanup({ deleteRejected, keepMode });
      setResult(res);
      onCleanupDone();
    } finally {
      setRunning(false);
    }
  };

  const selectedRejectBytes = deleteRejected && preview ? preview.rejectBytes : 0;
  const selectedKeepBytes =
    preview && keepMode === 'delete_jpeg'
      ? preview.keepJpegDeleteBytes
      : preview && keepMode === 'delete_raw'
        ? preview.keepRawDeleteBytes
        : 0;
  const totalSavedBytes = selectedRejectBytes + selectedKeepBytes;

  const hasWork = Boolean(
    preview &&
      ((deleteRejected && preview.rejectCount > 0) ||
        (keepMode === 'delete_jpeg' && preview.keepJpegDeleteCount > 0) ||
        (keepMode === 'delete_raw' && preview.keepRawDeleteCount > 0)),
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !running) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 14, filter: 'blur(6px)' }}
        animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
        exit={{ opacity: 0, scale: 0.97, y: 8, filter: 'blur(4px)' }}
        transition={APPLE_SPRING_SHEET}
        className="w-full max-w-lg glass-panel rounded-[26px] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-amber-400" />
            <h2 className="text-base font-semibold text-white">整理を確定（お掃除）</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading ? (
            <div className="py-8 flex items-center justify-center text-zinc-400 gap-2 text-xs">
              <Loader2 className="w-4 h-4 animate-spin" />
              対象ファイルを計算しています...
            </div>
          ) : result ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-2">
                <div className="flex items-center gap-2 text-emerald-300 text-sm font-semibold">
                  <CheckCircle2 className="w-5 h-5" />
                  お掃除が完了しました！
                </div>
                <div className="text-xs text-zinc-300 space-y-1">
                  {result.trashedRejectPhotos > 0 && (
                    <div>・バツ(X)写真をゴミ箱へ移動：{result.trashedRejectPhotos} 件</div>
                  )}
                  {result.trashedJpegOnlyCount > 0 && (
                    <div>・残す写真のJPEGのみゴミ箱へ移動：{result.trashedJpegOnlyCount} 件</div>
                  )}
                  {result.trashedRawOnlyCount > 0 && (
                    <div>・残す写真のRAWのみゴミ箱へ移動：{result.trashedRawOnlyCount} 件</div>
                  )}
                  <div className="font-semibold text-amber-300 pt-1">
                    空いた容量：{formatBytes(result.freedBytes)}
                  </div>
                </div>
                {result.errors.length > 0 && (
                  <div className="text-xs text-rose-300 pt-1">{result.errors.join('\n')}</div>
                )}
              </div>
              <button
                onClick={onClose}
                className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
              >
                閉じる
              </button>
            </div>
          ) : preview ? (
            <>
              {/* 1. バツ(X)写真の扱い */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-zinc-300">
                  1. バツ（X）をつけた写真
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteRejected((v) => !v)}
                  className={`w-full p-3.5 rounded-2xl border text-left transition flex items-start gap-3 cursor-pointer ${
                    deleteRejected
                      ? 'bg-rose-500/12 border-rose-500/40'
                      : 'bg-white/[0.03] border-white/[0.08] opacity-70 hover:opacity-100'
                  }`}
                >
                  <span
                    className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                      deleteRejected
                        ? 'bg-rose-500 border-rose-400 text-white'
                        : 'border-zinc-500 bg-transparent'
                    }`}
                  >
                    {deleteRejected && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-rose-200">
                      バツ(X)の写真・動画をゴミ箱へ移動する（RAW + JPEG / 動画）
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      対象：{preview.rejectCount} 枚（{preview.rejectFilesCount} ファイル /{' '}
                      {formatBytes(preview.rejectBytes)}）
                    </div>
                  </div>
                </button>
              </div>

              {/* 2. 残す写真の扱い */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-zinc-300">
                  2. 残す写真（バツ以外）の整理方法
                </div>

                <div className="space-y-2">
                  {/* オプションA：消さない（バツだけ消したいとき用） */}
                  <button
                    type="button"
                    onClick={() => setKeepMode('none')}
                    className={`w-full p-3 rounded-2xl border text-left transition flex items-start gap-3 cursor-pointer ${
                      keepMode === 'none'
                        ? 'bg-white/[0.1] border-white/30'
                        : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        keepMode === 'none' ? 'border-sky-400' : 'border-zinc-500'
                      }`}
                    >
                      {keepMode === 'none' && <span className="w-2 h-2 rounded-full bg-sky-400" />}
                    </span>
                    <div>
                      <div className="text-xs font-semibold text-white">
                        残す写真はそのまま（RAW + JPEG 両方残す）
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        バツ(X)をつけた写真だけを消したいときに選びます。
                      </div>
                    </div>
                  </button>

                  {/* オプションB：JPEGだけ消す（RAWを残す） */}
                  <button
                    type="button"
                    onClick={() => setKeepMode('delete_jpeg')}
                    className={`w-full p-3 rounded-2xl border text-left transition flex items-start gap-3 cursor-pointer ${
                      keepMode === 'delete_jpeg'
                        ? 'bg-sky-500/15 border-sky-400/50'
                        : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        keepMode === 'delete_jpeg' ? 'border-sky-400' : 'border-zinc-500'
                      }`}
                    >
                      {keepMode === 'delete_jpeg' && (
                        <span className="w-2 h-2 rounded-full bg-sky-400" />
                      )}
                    </span>
                    <div>
                      <div className="text-xs font-semibold text-sky-200">
                        JPEGだけゴミ箱へ移動して、RAWだけを残す
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        対象：{preview.keepJpegDeleteCount} 枚（
                        {formatBytes(preview.keepJpegDeleteBytes)} 節約）※キャッシュで閲覧は可能
                      </div>
                    </div>
                  </button>

                  {/* オプションC：RAWだけ消す（JPEGを残す） */}
                  <button
                    type="button"
                    onClick={() => setKeepMode('delete_raw')}
                    className={`w-full p-3 rounded-2xl border text-left transition flex items-start gap-3 cursor-pointer ${
                      keepMode === 'delete_raw'
                        ? 'bg-purple-500/15 border-purple-400/50'
                        : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        keepMode === 'delete_raw' ? 'border-purple-400' : 'border-zinc-500'
                      }`}
                    >
                      {keepMode === 'delete_raw' && (
                        <span className="w-2 h-2 rounded-full bg-purple-400" />
                      )}
                    </span>
                    <div>
                      <div className="text-xs font-semibold text-purple-200">
                        RAWだけゴミ箱へ移動して、JPEGだけを残す
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        対象：{preview.keepRawDeleteCount} 枚（
                        {formatBytes(preview.keepRawDeleteBytes)} 節約）※容量を大きく減らせます
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-between text-xs">
                <span className="text-zinc-400">今回節約できるディスク容量</span>
                <span className="text-sm font-bold text-amber-300">
                  {formatBytes(totalSavedBytes)}
                </span>
              </div>

              <p className="text-[11px] text-zinc-500">
                ※完全削除ではなくPCの「ゴミ箱」へ移動するため、万が一の復元も可能です。RAWのみ・JPEGのみの写真が誤って消えることはありません。
              </p>

              <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
                <button
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-xs font-medium text-zinc-200 cursor-pointer"
                >
                  キャンセル
                </button>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={() => void handleExecute()}
                  disabled={!hasWork || running}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-xs font-semibold text-zinc-950 cursor-pointer"
                >
                  {running ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  選んだ内容でお掃除を実行
                </motion.button>
              </div>
            </>
          ) : null}
        </div>
      </motion.div>
    </motion.div>
  );
};
