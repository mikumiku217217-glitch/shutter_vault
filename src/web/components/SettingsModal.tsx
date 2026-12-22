import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Copy,
  Download,
  FolderSearch,
  Globe,
  RefreshCw,
  Settings,
  Smartphone,
  Sparkles,
  Wifi,
  X,
} from 'lucide-react';
import type { AppSettings, NetworkInfo, UpdateCheckResult } from '../../shared/types';
import { api } from '../api';
import { APPLE_SPRING_SHEET } from '../appleMotion';

interface SettingsModalProps {
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose }) => {
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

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
    void Promise.all([api.getNetworkInfo(), api.getSettings()]).then(([net, cfg]) => {
      setNetwork(net);
      setSettings(cfg);
    });
    void runUpdateCheck();
  }, []);

  const copyText = (url: string) => {
    void navigator.clipboard.writeText(url);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(''), 1800);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const updated = await api.saveSettings(settings);
    setSettings(updated);
    setSavedMsg('保存しました');
    setTimeout(() => setSavedMsg(''), 2000);
  };

  const handlePickFolder = async (field: 'photosDir' | 'dataDir') => {
    if (!settings || !window.shutterVaultDesktop?.selectFolder) return;
    const picked = await window.shutterVaultDesktop.selectFolder(settings[field]);
    if (picked) {
      setSettings({ ...settings, [field]: picked });
    }
  };

  const primaryWifi = network?.wifiUrls[0] || null;
  const primaryTailscale = network?.tailscaleUrls[0] || null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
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
            <Smartphone className="w-5 h-5 text-sky-400" />
            <h2 className="text-base font-semibold text-white">iPhone接続 (QRコード) ＆ 設定</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-6">
          {/* QRコード 2カラム */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* 自宅Wi-Fi用 */}
            <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col items-center text-center space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                <Wifi className="w-4 h-4" />
                自宅Wi-Fi接続用
              </div>
              {primaryWifi ? (
                <>
                  <div className="p-3 rounded-2xl bg-white">
                    <QRCodeSVG value={primaryWifi.url} size={156} />
                  </div>
                  <div className="w-full">
                    <div className="text-[11px] text-zinc-400 mb-1">{primaryWifi.label}</div>
                    <button
                      onClick={() => copyText(primaryWifi.url)}
                      className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/40 hover:bg-black/60 text-xs text-zinc-200 font-mono cursor-pointer"
                    >
                      <span className="truncate">{primaryWifi.url}</span>
                      {copiedUrl === primaryWifi.url ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      )}
                    </button>
                  </div>
                </>
              ) : (
                <div className="py-10 text-xs text-zinc-500">
                  Wi-Fi / LANのIPアドレスが見つかりませんでした
                </div>
              )}
            </div>

            {/* Tailscale用 */}
            <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col items-center text-center space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-purple-300">
                <Globe className="w-4 h-4" />
                外出先 Tailscale接続用 (100.64.x.x)
              </div>
              {primaryTailscale ? (
                <>
                  <div className="p-3 rounded-2xl bg-white">
                    <QRCodeSVG value={primaryTailscale.url} size={156} />
                  </div>
                  <div className="w-full">
                    <div className="text-[11px] text-zinc-400 mb-1">{primaryTailscale.label}</div>
                    <button
                      onClick={() => copyText(primaryTailscale.url)}
                      className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/40 hover:bg-black/60 text-xs text-zinc-200 font-mono cursor-pointer"
                    >
                      <span className="truncate">{primaryTailscale.url}</span>
                      {copiedUrl === primaryTailscale.url ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      )}
                    </button>
                  </div>
                </>
              ) : (
                <div className="py-10 text-xs text-zinc-500 leading-relaxed">
                  Tailscale (`100.64.x.x`) が未検出です。
                  <br />
                  PCでTailscaleを起動するとここに自動でQRコードが表示されます。
                </div>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-sky-500/10 border border-sky-500/20 text-xs text-zinc-300 leading-relaxed">
            <span className="font-semibold text-sky-300">iPhoneでの使い方：</span>
            カメラでQRコードを読み取ってSafariで開き、共有ボタン →「ホーム画面に追加」をするとアプリのように全画面で使えます。
            拡大画面の「RAWをダウンロード」から、そのままLightroomモバイルへ共有できます。
          </div>

          {/* フォルダ設定 */}
          {settings && (
            <form onSubmit={handleSaveSettings} className="space-y-3 pt-2 border-t border-white/[0.08]">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
                <Settings className="w-4 h-4 text-zinc-400" />
                保存先フォルダ設定
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">写真保存先フォルダ</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={settings.photosDir}
                      onChange={(e) => setSettings({ ...settings, photosDir: e.target.value })}
                      className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white font-mono focus:outline-none focus:border-sky-400"
                    />
                    {window.shutterVaultDesktop?.isDesktop && (
                      <button
                        type="button"
                        onClick={() => void handlePickFolder('photosDir')}
                        className="apple-press px-3 py-2 rounded-xl bg-white/[0.1] hover:bg-white/[0.18] text-xs text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <FolderSearch className="w-3.5 h-3.5 text-sky-400" />
                        選択
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">DB・キャッシュ保存先</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={settings.dataDir}
                      onChange={(e) => setSettings({ ...settings, dataDir: e.target.value })}
                      className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white font-mono focus:outline-none focus:border-sky-400"
                    />
                    {window.shutterVaultDesktop?.isDesktop && (
                      <button
                        type="button"
                        onClick={() => void handlePickFolder('dataDir')}
                        className="apple-press px-3 py-2 rounded-xl bg-white/[0.1] hover:bg-white/[0.18] text-xs text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <FolderSearch className="w-3.5 h-3.5 text-sky-400" />
                        選択
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-emerald-400">{savedMsg}</span>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer"
                >
                  設定を保存
                </motion.button>
              </div>
            </form>
          )}

          {/* バージョン＆アップデート確認 */}
          <div className="space-y-3 pt-4 border-t border-white/[0.08]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
                <Sparkles className="w-4 h-4 text-[#0A84FF]" />
                バージョン・アップデート
              </div>
              <button
                type="button"
                onClick={() => void runUpdateCheck()}
                disabled={checkingUpdate}
                className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                最新を確認
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-white">
                  ShutterVault v{updateInfo?.currentVersion || '1.0.2'}
                  {updateInfo?.platformLabel && (
                    <span className="ml-2 text-[11px] font-normal text-zinc-400">
                      ({updateInfo.platformLabel})
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  {checkingUpdate
                    ? 'GitHub の最新版を確認しています...'
                    : updateInfo?.hasUpdate
                      ? `新しいバージョン v${updateInfo.latestVersion} が公開されています（上書きしても写真データは消えません）`
                      : updateInfo?.latestVersion
                        ? `最新のバージョンです（公開中: v${updateInfo.latestVersion}）`
                        : 'オフラインまたは確認できませんでした'}
                </div>
              </div>

              {updateInfo?.hasUpdate && (
                <a
                  href={updateInfo.downloadUrl || updateInfo.releaseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="apple-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#0A84FF] hover:bg-[#1E90FF] text-xs font-semibold text-white shadow-lg shadow-[#0A84FF]/25"
                >
                  <Download className="w-3.5 h-3.5" />
                  v{updateInfo.latestVersion} をダウンロード
                </a>
              )}
            </div>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};
