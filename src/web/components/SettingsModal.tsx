import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  Download,
  FolderSearch,
  Keyboard,
  RefreshCw,
  RotateCcw,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DEFAULT_KEY_BINDINGS,
  type AppSettings,
  type KeyBindings,
  type UpdateCheckResult,
} from '../../shared/types';
import { api } from '../api';
import { APPLE_SPRING_SHEET } from '../appleMotion';

export function formatKeyLabel(key: string): string {
  switch (key) {
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case ' ':
      return 'Space';
    case 'Enter':
      return 'Enter';
    case 'Backspace':
      return 'Backspace';
    case 'Delete':
      return 'Delete';
    default:
      return key.length === 1 ? key.toUpperCase() : key;
  }
}

interface SettingsModalProps {
  onClose: () => void;
  onSettingsSaved?: (updated: AppSettings) => void;
  onOpenGuide?: () => void;
}

const KEY_ITEMS: Array<{ field: keyof KeyBindings; label: string; desc: string }> = [
  { field: 'pick', label: '採用（〇）', desc: '気に入った写真に採用マークを付ける' },
  { field: 'reject', label: 'バツ（×）', desc: '不要な写真にバツマークを付ける' },
  { field: 'clear', label: '選別・★を解除', desc: '採用・バツ・★評価をリセットする' },
  { field: 'prev', label: '前の写真へ', desc: '拡大画面で1つ前の写真・動画へ移動' },
  { field: 'next', label: '次の写真へ', desc: '拡大画面で1つ次の写真・動画へ移動' },
  { field: 'toggleInfo', label: 'EXIF情報の開閉', desc: '右側の撮影情報パネルを表示／非表示' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  onClose,
  onSettingsSaved,
  onOpenGuide,
}) => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updatingNow, setUpdatingNow] = useState(false);
  const [updateStatusMsg, setUpdateStatusMsg] = useState('');
  const [capturingField, setCapturingField] = useState<keyof KeyBindings | null>(null);
  const [savedMsg, setSavedMsg] = useState('');

  const handleAutoUpdateFromSettings = async () => {
    if (!updateInfo?.downloadUrl || !window.shutterVaultDesktop?.downloadUpdate) return;
    setUpdatingNow(true);
    setUpdateStatusMsg('最新版をダウンロード中...');
    try {
      const dl = await window.shutterVaultDesktop.downloadUpdate(
        updateInfo.downloadUrl,
        updateInfo.assetName || undefined,
      );
      if (!dl.ok || !dl.filePath) {
        setUpdateStatusMsg(dl.error || 'ダウンロードに失敗しました');
        setUpdatingNow(false);
        return;
      }
      setUpdateStatusMsg('アップデートを適用して再起動します...');
      const res = await window.shutterVaultDesktop.applyUpdateAndRestart?.(dl.filePath);
      if (res && !res.ok) {
        setUpdateStatusMsg(res.error || '自動更新できませんでした');
        setUpdatingNow(false);
      }
    } catch {
      setUpdateStatusMsg('アップデート中にエラーが発生しました');
      setUpdatingNow(false);
    }
  };

  const runUpdateCheck = async () => {
    setCheckingUpdate(true);
    try {
      const info = await api.checkUpdate();
      setUpdateInfo(info);
    } finally {
      setCheckingUpdate(false);
    }
  };

  useEffect(() => {
    void api.getSettings().then(setSettings);
    void runUpdateCheck();
  }, []);

  // キーバインド登録待機中のキー入力キャプチャ
  useEffect(() => {
    if (!capturingField) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setCapturingField(null);
        return;
      }
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) {
        return;
      }
      const nextKey = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      setSettings((prev) => {
        if (!prev) return prev;
        const nextSettings: AppSettings = {
          ...prev,
          keyBindings: {
            ...prev.keyBindings,
            [capturingField]: nextKey,
          },
        };
        void api.saveSettings(nextSettings).then((updated) => {
          onSettingsSaved?.(updated);
          setSavedMsg('ショートカットキーを保存しました');
          setTimeout(() => setSavedMsg(''), 2000);
        });
        return nextSettings;
      });
      setCapturingField(null);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [capturingField]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const updated = await api.saveSettings(settings);
    setSettings(updated);
    onSettingsSaved?.(updated);
    setSavedMsg('設定を保存しました');
    setTimeout(() => setSavedMsg(''), 2200);
  };

  const handleResetKeyBindings = () => {
    setSettings((prev) => {
      if (!prev) return prev;
      const nextSettings: AppSettings = {
        ...prev,
        keyBindings: { ...DEFAULT_KEY_BINDINGS },
      };
      void api.saveSettings(nextSettings).then((updated) => {
        onSettingsSaved?.(updated);
        setSavedMsg('ショートカットキーを初期設定に戻しました');
        setTimeout(() => setSavedMsg(''), 2000);
      });
      return nextSettings;
    });
  };

  const handlePickFolder = async (field: 'photosDir' | 'dataDir') => {
    if (!settings || !window.shutterVaultDesktop?.selectFolder) return;
    const picked = await window.shutterVaultDesktop.selectFolder(settings[field]);
    if (picked) {
      setSettings({ ...settings, [field]: picked });
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !capturingField) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 14, filter: 'blur(6px)' }}
        animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
        exit={{ opacity: 0, scale: 0.97, y: 8, filter: 'blur(4px)' }}
        transition={APPLE_SPRING_SHEET}
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto glass-panel rounded-[26px]"
      >
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between sticky top-0 bg-[#141418]/90 backdrop-blur-xl z-10">
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-[#0A84FF]" />
            <h2 className="text-base font-semibold apple-title text-white">設定</h2>
          </div>
          <button
            onClick={onClose}
            className="apple-press p-1.5 rounded-full text-white/55 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-6">
          {settings && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              {/* 1. キーボードショートカット（キーバインド）設定 */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-white/85">
                    <Keyboard className="w-4 h-4 text-[#0A84FF]" />
                    ショートカットキー（〇 / × などのキーバインド）
                  </div>
                  <button
                    type="button"
                    onClick={handleResetKeyBindings}
                    className="inline-flex items-center gap-1 text-[11px] text-white/55 hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    初期設定に戻す
                  </button>
                </div>

                <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden">
                  {KEY_ITEMS.map((item) => {
                    const isCapturing = capturingField === item.field;
                    const currentVal = settings.keyBindings[item.field];
                    return (
                      <div
                        key={item.field}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white">{item.label}</div>
                          <div className="text-[11px] text-white/45 truncate">{item.desc}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCapturingField(isCapturing ? null : item.field)}
                          className={`apple-press min-w-[96px] px-3 py-1.5 rounded-xl text-xs font-mono font-semibold border cursor-pointer shrink-0 ${
                            isCapturing
                              ? 'bg-[#0A84FF]/25 border-[#0A84FF] text-[#64D2FF] animate-pulse'
                              : 'bg-black/45 border-white/15 text-white hover:border-white/35'
                          }`}
                        >
                          {isCapturing ? 'キーを入力...' : formatKeyLabel(currentVal)}
                        </button>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-white/45">
                  ※キー欄をクリックして割り当てたいキーを押すと自動で保存されます（Escでキャンセル）。★評価は数字キー 1〜5、動画再生/停止は Space です。
                </p>
              </section>

              {/* 2. 保存先フォルダ設定 */}
              <section className="space-y-3 pt-4 border-t border-white/[0.08]">
                <div className="flex items-center gap-2 text-xs font-semibold text-white/85">
                  <FolderSearch className="w-4 h-4 text-[#30D158]" />
                  保存先フォルダ設定
                </div>

                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <label className="block text-[11px] text-white/55 mb-1">
                      写真・動画の保存先フォルダ
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={settings.photosDir}
                        onChange={(e) => setSettings({ ...settings, photosDir: e.target.value })}
                        className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white font-mono focus:outline-none focus:border-[#0A84FF]"
                      />
                      {window.shutterVaultDesktop?.isDesktop && (
                        <button
                          type="button"
                          onClick={() => void handlePickFolder('photosDir')}
                          className="apple-press px-3 py-2 rounded-xl bg-white/[0.1] hover:bg-white/[0.18] text-xs text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <FolderSearch className="w-3.5 h-3.5 text-[#64D2FF]" />
                          選択
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-white/55 mb-1">
                      データベース・キャッシュ保存先
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={settings.dataDir}
                        onChange={(e) => setSettings({ ...settings, dataDir: e.target.value })}
                        className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white font-mono focus:outline-none focus:border-[#0A84FF]"
                      />
                      {window.shutterVaultDesktop?.isDesktop && (
                        <button
                          type="button"
                          onClick={() => void handlePickFolder('dataDir')}
                          className="apple-press px-3 py-2 rounded-xl bg-white/[0.1] hover:bg-white/[0.18] text-xs text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <FolderSearch className="w-3.5 h-3.5 text-[#64D2FF]" />
                          選択
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <span className="text-xs text-[#30D158] font-medium">{savedMsg}</span>
                  <button
                    type="submit"
                    className="apple-press px-5 py-2 rounded-full bg-[#0A84FF] hover:bg-[#1E90FF] text-xs font-semibold text-white shadow-lg shadow-[#0A84FF]/25 cursor-pointer"
                  >
                    設定を保存
                  </button>
                </div>
              </section>
            </form>
          )}

          {/* 3. バージョン＆アップデート・使い方ガイド */}
          <section className="space-y-3 pt-4 border-t border-white/[0.08]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-white/85">
                <Sparkles className="w-4 h-4 text-[#0A84FF]" />
                バージョン・アップデート
              </div>
              <div className="flex items-center gap-3">
                {onOpenGuide && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenGuide();
                    }}
                    className="inline-flex items-center gap-1 text-xs text-white/70 hover:text-white cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-[#FFD60A]" />
                    使い方ガイドを見る
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void runUpdateCheck()}
                  disabled={checkingUpdate}
                  className="inline-flex items-center gap-1 text-xs text-[#0A84FF] hover:text-[#64D2FF] disabled:opacity-40 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  最新を確認
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-white">
                  ShutterVault v{updateInfo?.currentVersion || '1.0.4'}
                  {updateInfo?.platformLabel && (
                    <span className="ml-2 text-[11px] font-normal text-white/50">
                      ({updateInfo.platformLabel})
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-white/50 mt-0.5">
                  {updateStatusMsg
                    ? updateStatusMsg
                    : checkingUpdate
                      ? 'GitHub の最新版を確認しています...'
                      : updateInfo?.hasUpdate
                        ? `新しいバージョン v${updateInfo.latestVersion} が公開されています（データはそのままで自動更新できます）`
                        : updateInfo?.latestVersion
                          ? `最新のバージョンです（公開中: v${updateInfo.latestVersion}）`
                          : 'オフラインまたは確認できませんでした'}
                </div>
              </div>

              {updateInfo?.hasUpdate &&
                (window.shutterVaultDesktop?.downloadUpdate && updateInfo.assetName ? (
                  <button
                    type="button"
                    disabled={updatingNow}
                    onClick={() => void handleAutoUpdateFromSettings()}
                    className="apple-press sv-primary-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {updatingNow ? '更新中...' : `v${updateInfo.latestVersion} へ自動アップデート`}
                  </button>
                ) : (
                  <a
                    href={updateInfo.downloadUrl || updateInfo.releaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="apple-press sv-primary-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-white"
                  >
                    <Download className="w-3.5 h-3.5" />
                    v{updateInfo.latestVersion} をダウンロード
                  </a>
                ))}
            </div>
          </section>
        </div>
      </motion.div>
    </motion.div>
  );
};
