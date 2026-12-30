import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Film,
  FolderSync,
  Keyboard,
  Map as MapIcon,
  Sparkles,
  X,
} from 'lucide-react';
import type { KeyBindings } from '../../shared/types';
import { APPLE_SPRING_SHEET } from '../appleMotion';
import { formatKeyLabel } from './SettingsModal';

export const CURRENT_APP_VERSION = '1.0.4';

export type GuideMode = 'welcome' | 'whats-new';

interface OnboardingOverlayProps {
  mode: GuideMode;
  keyBindings: KeyBindings;
  onClose: () => void;
  onSwitchMode: (next: GuideMode) => void;
}

interface TourStep {
  target: string;
  placement: 'right' | 'bottom';
  title: string;
  desc: string;
  tip?: string;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const POPOVER_WIDTH = 330;

export const OnboardingOverlay: React.FC<OnboardingOverlayProps> = ({
  mode,
  keyBindings,
  onClose,
  onSwitchMode,
}) => {
  const [step, setStep] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);

  const tourSteps: TourStep[] = [
    {
      target: 'import-btn',
      placement: 'right',
      title: '1. 写真・動画を取り込もう',
      desc: 'ここから SDカードや PC フォルダを選び、取り込みたい日付だけチェックして整理できます。',
      tip: '保存先フォルダへ直接コピー・削除しても自動でアプリに反映されます！',
    },
    {
      target: 'status-nav',
      placement: 'right',
      title: '2. サクサク選別＆絞り込み',
      desc: '写真をクリックして拡大すると、キーボードだけで高速に仕分けできます。マウスホイールで拡大ズーム＆ドラッグ移動も可能です。',
      tip: `採用(${formatKeyLabel(keyBindings.pick)}) / バツ(${formatKeyLabel(keyBindings.reject)}) / ★(1〜5) / 移動(${formatKeyLabel(keyBindings.prev)} ${formatKeyLabel(keyBindings.next)}) / ホイールで拡大`,
    },
    {
      target: 'cleanup-btn',
      placement: 'right',
      title: '3. 整理を確定（お掃除）',
      desc: '選別が終わったらここから「バツだけ消す」「JPEGだけ消す」「RAWだけ消す」を選んでゴミ箱へまとめて移動できます。',
      tip: '完全削除ではなくゴミ箱移動なので、万が一の復元も安心です。',
    },
    {
      target: 'map-btn',
      placement: 'bottom',
      title: '4. 撮影地マップで振り返る',
      desc: 'ここを押すと地図ビューに切り替わり、GPS付き写真のサムネイルピン・地名検索・タイムラインで撮影場所を一目で見られます。',
      tip: '動画（MP4/MOV）も高画質のまま軽量ストリーミング再生に対応しています。',
    },
    {
      target: 'settings-btn',
      placement: 'right',
      title: '5. キー変更や保存先の設定',
      desc: '採用（〇）・バツ（×）などのショートカットキー変更、保存先フォルダ変更、アップデート確認はここから行えます。',
      tip: 'このガイドも設定画面からいつでも見返せます。',
    },
  ];

  const activeStep = tourSteps[step];
  const isLastStep = step === tourSteps.length - 1;

  // 現在の対象ボタンの画面座標をリアルタイム計測
  useEffect(() => {
    if (mode !== 'welcome') return;

    const measure = () => {
      const el = document.querySelector(`[data-tour="${activeStep.target}"]`) as HTMLElement | null;
      if (!el) {
        setTargetRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        setTargetRect(null);
        return;
      }
      setTargetRect({
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
      });
    };

    measure();
    window.addEventListener('resize', measure);
    const timer = setTimeout(measure, 120);
    return () => {
      window.removeEventListener('resize', measure);
      clearTimeout(timer);
    };
  }, [mode, activeStep.target]);

  const whatsNewItems = [
    {
      icon: <MapIcon className="w-5 h-5 text-[#0A84FF]" />,
      title: '撮影地マップ＆旅の振り返り機能',
      desc: 'RAW・JPEG・動画の GPS から地図にサムネイルピンを表示。ルート線・総移動距離・タイムライン・地名検索・Googleマップ連携に対応しました。',
    },
    {
      icon: <Film className="w-5 h-5 text-[#BF5AF2]" />,
      title: '動画（MP4 / MOV 等）の整理＆高画質軽量再生',
      desc: '一覧では静止画サムネイルで爆速表示し、拡大画面では画質を落とさず必要な部分だけ読み込む軽量ストリーミングで再生できます。',
    },
    {
      icon: <FolderSync className="w-5 h-5 text-[#30D158]" />,
      title: 'ローカルフォルダの双方向自動同期＆キャッシュ掃除',
      desc: 'フォルダへ直接追加・削除した写真や動画を自動で検知し、画面を移動せず一覧とキャッシュを最新に保ちます。',
    },
    {
      icon: <Keyboard className="w-5 h-5 text-[#FFD60A]" />,
      title: 'キーバインド変更＆マウスホイールズーム',
      desc: '「設定」から採用・バツなどのショートカットキーを変更でき、拡大画面ではマウスホイールで最大600%まで拡大してピント確認ができます。',
    },
  ];

  if (mode === 'whats-new') {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 16, filter: 'blur(6px)' }}
          animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, scale: 0.96, y: 10, filter: 'blur(4px)' }}
          transition={APPLE_SPRING_SHEET}
          className="w-full max-w-lg glass-panel rounded-[28px] overflow-hidden shadow-2xl"
        >
          <div className="px-6 pt-5 pb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-[#0A84FF]/20 border border-[#0A84FF]/40 flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-[#64D2FF]" />
              </div>
              <span className="text-xs font-semibold text-white/75 tracking-wide">
                ShutterVault v{CURRENT_APP_VERSION} アップデート
              </span>
            </div>
            <button
              onClick={onClose}
              className="apple-press p-1.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 cursor-pointer"
              title="閉じる"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-6 pb-6 pt-1 space-y-5">
            <div>
              <h2 className="text-xl font-bold apple-title text-white">
                v{CURRENT_APP_VERSION} の新機能
              </h2>
              <p className="text-xs text-white/55 mt-1">
                アップデートありがとうございます！新しく追加・改善された機能をご紹介します。
              </p>
            </div>

            <div className="space-y-2.5">
              {whatsNewItems.map((item) => (
                <div
                  key={item.title}
                  className="p-3.5 rounded-2xl bg-white/[0.045] border border-white/[0.07] flex items-start gap-3"
                >
                  <div className="w-9 h-9 rounded-xl bg-black/35 border border-white/[0.08] flex items-center justify-center shrink-0 mt-0.5">
                    {item.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">{item.title}</div>
                    <p className="text-[11.5px] text-white/60 mt-0.5 leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
              <button
                onClick={() => {
                  setStep(0);
                  onSwitchMode('welcome');
                }}
                className="text-xs text-white/55 hover:text-white underline underline-offset-4 cursor-pointer"
              >
                実際の画面で使い方ツアーを見る
              </button>
              <button
                onClick={onClose}
                className="apple-press inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#0A84FF] hover:bg-[#1E90FF] text-xs font-semibold text-white shadow-lg shadow-[#0A84FF]/30 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                はじめる
              </button>
            </div>
          </div>
        </motion.div>
      </motion.div>
    );
  }

  // スポットライト＋吹き出し位置計算（画面外にはみ出さない安全クランプ）
  const pad = 6;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

  let popoverStyle: React.CSSProperties = {
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
    width: POPOVER_WIDTH,
  };
  let arrowSide: 'left' | 'top' | null = null;
  let arrowOffsetPx = 24;

  if (targetRect) {
    if (activeStep.placement === 'right' && targetRect.left + targetRect.width + POPOVER_WIDTH + 32 < vw) {
      const idealTop = targetRect.top - 8;
      const clampedTop = Math.max(48, Math.min(vh - 260, idealTop));
      popoverStyle = {
        top: clampedTop,
        left: targetRect.left + targetRect.width + 18,
        width: POPOVER_WIDTH,
      };
      arrowSide = 'left';
      arrowOffsetPx = Math.max(18, Math.min(140, targetRect.top + targetRect.height / 2 - clampedTop - 8));
    } else {
      const idealLeft = targetRect.left + targetRect.width / 2 - POPOVER_WIDTH / 2;
      const clampedLeft = Math.max(16, Math.min(vw - POPOVER_WIDTH - 16, idealLeft));
      popoverStyle = {
        top: Math.min(vh - 250, targetRect.top + targetRect.height + 18),
        left: clampedLeft,
        width: POPOVER_WIDTH,
      };
      arrowSide = 'top';
      arrowOffsetPx = Math.max(
        20,
        Math.min(POPOVER_WIDTH - 36, targetRect.left + targetRect.width / 2 - clampedLeft - 8),
      );
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-50 pointer-events-auto"
    >
      {/* アプリ画面をくっきり見せたまま対象ボタンだけを明るく浮かび上がらせるスポットライト */}
      {targetRect ? (
        <motion.div
          animate={{
            top: targetRect.top - pad,
            left: targetRect.left - pad,
            width: targetRect.width + pad * 2,
            height: targetRect.height + pad * 2,
          }}
          transition={APPLE_SPRING_SHEET}
          style={{
            boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.56)',
          }}
          className="fixed rounded-2xl ring-2 ring-[#0A84FF] pointer-events-none"
        />
      ) : (
        <div className="fixed inset-0 bg-black/55" />
      )}

      {/* 対象ボタンから伸びる吹き出しカード */}
      <motion.div
        key={step}
        initial={{ opacity: 0, scale: 0.96, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={APPLE_SPRING_SHEET}
        style={popoverStyle}
        className="fixed z-10 glass-panel rounded-[22px] p-4 shadow-2xl"
      >
        {/* 吹き出しの三角矢印 */}
        {arrowSide === 'left' && (
          <div
            style={{ top: arrowOffsetPx }}
            className="absolute -left-2 w-4 h-4 rotate-45 bg-[#202028] border-l border-b border-white/15"
          />
        )}
        {arrowSide === 'top' && (
          <div
            style={{ left: arrowOffsetPx }}
            className="absolute -top-2 w-4 h-4 rotate-45 bg-[#22222a] border-l border-t border-white/15"
          />
        )}

        <div className="flex items-start justify-between gap-2 mb-2">
          <div>
            <div className="text-[10px] font-bold tracking-wider text-[#64D2FF]">
              STEP {step + 1} / {tourSteps.length}
            </div>
            <h3 className="text-[15px] font-bold apple-title text-white mt-0.5">
              {activeStep.title}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-white/45 hover:text-white hover:bg-white/10 cursor-pointer"
            title="閉じる"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-white/80 leading-relaxed">{activeStep.desc}</p>

        {activeStep.tip && (
          <div className="mt-2.5 px-3 py-2 rounded-xl bg-[#0A84FF]/14 border border-[#0A84FF]/30 text-[11px] text-[#64D2FF] leading-relaxed">
            {activeStep.tip}
          </div>
        )}

        {/* 下部ナビゲーション */}
        <div className="mt-4 pt-3 border-t border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-1">
            {tourSteps.map((_, idx) => (
              <button
                key={idx}
                onClick={() => setStep(idx)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === step ? 'w-5 bg-[#0A84FF]' : 'w-1.5 bg-white/25 hover:bg-white/50'
                }`}
                aria-label={`ステップ ${idx + 1}`}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {step > 0 ? (
              <button
                onClick={() => setStep((s) => s - 1)}
                className="apple-press inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-medium text-white/85 cursor-pointer"
              >
                <ArrowLeft className="w-3 h-3" />
                戻る
              </button>
            ) : (
              <button
                onClick={onClose}
                className="px-2 py-1.5 text-[11px] text-white/50 hover:text-white cursor-pointer"
              >
                スキップ
              </button>
            )}

            {isLastStep ? (
              <button
                onClick={onClose}
                className="apple-press inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#30D158] hover:bg-[#3CE065] text-[11px] font-bold text-black cursor-pointer"
              >
                <Check className="w-3 h-3 stroke-[2.5]" />
                完了
              </button>
            ) : (
              <button
                onClick={() => setStep((s) => s + 1)}
                className="apple-press inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#0A84FF] hover:bg-[#1E90FF] text-[11px] font-semibold text-white cursor-pointer"
              >
                次へ
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};
