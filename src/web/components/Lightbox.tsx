import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileImage,
  Info,
  RotateCcw,
  Star,
  Tag,
  X,
} from 'lucide-react';
import type { PhotoItem, PhotoStatus, TagItem } from '../../shared/types';
import { formatBytes, getPreviewUrl, getThumbUrl } from '../api';
import { APPLE_SPRING_MOMENTUM, projectMomentum, rubberband } from '../appleMotion';

interface LightboxProps {
  photos: PhotoItem[];
  currentIndex: number;
  allTags: TagItem[];
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
  onUpdatePhoto: (id: number, body: { status?: PhotoStatus; rating?: number }) => Promise<void>;
  onToggleTag: (photoId: number, tagId: number) => Promise<void>;
}

const PRELOAD_RADIUS = 6;

interface TouchSample {
  x: number;
  y: number;
  t: number;
}

export const Lightbox: React.FC<LightboxProps> = ({
  photos,
  currentIndex,
  allTags,
  onClose,
  onChangeIndex,
  onUpdatePhoto,
  onToggleTag,
}) => {
  const photo = photos[currentIndex];
  const [showInfo, setShowInfo] = useState(true);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const samplesRef = useRef<TouchSample[]>([]);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const preloadedUrlsRef = useRef<Set<string>>(new Set());
  const filmstripRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex < photos.length - 1;
  const isDesktop = Boolean(window.shutterVaultDesktop?.isDesktop);

  // 前後6枚のプレビュー画像を先読みして切り替え待ち時間をゼロに近づける
  useEffect(() => {
    const start = Math.max(0, currentIndex - PRELOAD_RADIUS);
    const end = Math.min(photos.length - 1, currentIndex + PRELOAD_RADIUS);

    for (let i = start; i <= end; i++) {
      const url = getPreviewUrl(photos[i]);
      if (url && !preloadedUrlsRef.current.has(url)) {
        preloadedUrlsRef.current.add(url);
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
      }
    }
  }, [currentIndex, photos]);

  // 下部フィルムストリップで現在の写真を自動で中央にスクロール
  useEffect(() => {
    const el = filmstripRefs.current[currentIndex];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [currentIndex]);

  useEffect(() => {
    if (!photo) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' && hasPrev) {
        e.preventDefault();
        onChangeIndex(currentIndex - 1);
      } else if (e.key === 'ArrowRight' && hasNext) {
        e.preventDefault();
        onChangeIndex(currentIndex + 1);
      } else if (e.key.toLowerCase() === 'x') {
        e.preventDefault();
        void onUpdatePhoto(photo.id, {
          status: photo.status === 'reject' ? 'unreviewed' : 'reject',
        });
      } else if (e.key.toLowerCase() === 'p') {
        e.preventDefault();
        void onUpdatePhoto(photo.id, {
          status: photo.status === 'pick' ? 'unreviewed' : 'pick',
        });
      } else if (e.key === '0') {
        e.preventDefault();
        void onUpdatePhoto(photo.id, { status: 'unreviewed', rating: 0 });
      } else if (['1', '2', '3', '4', '5'].includes(e.key)) {
        e.preventDefault();
        void onUpdatePhoto(photo.id, { rating: Number(e.key) });
      } else if (e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setShowInfo((v) => !v);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [photo, currentIndex, hasPrev, hasNext, onClose, onChangeIndex, onUpdatePhoto]);

  if (!photo) return null;

  const previewUrl = getPreviewUrl(photo);
  const rawExtLabel = photo.rawExt || '.RAW';
  const photoTagIds = new Set(photo.tags.map((t) => t.id));
  const apertureDisplay =
    photo.aperture && photo.aperture !== 'f/0' && photo.aperture !== '0' ? photo.aperture : '-';

  // Apple Fluid Interfaces：1:1追従 + 境界ラバーバンド + 指数減衰の慣性予測
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const now = performance.now();
    touchStartRef.current = { x: t.clientX, y: t.clientY };
    samplesRef.current = [{ x: t.clientX, y: t.clientY, t: now }];
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    const now = performance.now();
    const rawDx = t.clientX - touchStartRef.current.x;
    const rawDy = t.clientY - touchStartRef.current.y;

    samplesRef.current.push({ x: t.clientX, y: t.clientY, t: now });
    if (samplesRef.current.length > 6) {
      samplesRef.current.shift();
    }

    const stageWidth = stageRef.current?.clientWidth || window.innerWidth;
    const stageHeight = stageRef.current?.clientHeight || window.innerHeight;

    // 端（先頭で右ドラッグ・末尾で左ドラッグ）はゴムのように柔らかく抵抗（ラバーバンド）
    let dx = rawDx;
    if ((rawDx > 0 && !hasPrev) || (rawDx < 0 && !hasNext)) {
      dx = rubberband(rawDx, stageWidth * 0.45);
    }

    // 上方向には抵抗、下方向は1:1追従
    const dy = rawDy < 0 ? rubberband(rawDy, stageHeight * 0.3) : rawDy;

    setDragOffset({ x: dx, y: dy });
  };

  const handleTouchEnd = () => {
    if (!touchStartRef.current) return;
    const samples = samplesRef.current;
    let vx = 0;
    let vy = 0;
    if (samples.length >= 2) {
      const first = samples[0];
      const last = samples[samples.length - 1];
      const dtSec = Math.max(0.016, (last.t - first.t) / 1000);
      vx = (last.x - first.x) / dtSec;
      vy = (last.y - first.y) / dtSec;
    }

    const { x, y } = dragOffset;
    const projectedX = x + projectMomentum(vx, 0.99);
    const projectedY = y + projectMomentum(vy, 0.99);

    touchStartRef.current = null;
    samplesRef.current = [];
    setIsDragging(false);
    setDragOffset({ x: 0, y: 0 });

    // 下フリック / 下ドラッグで閉じる（慣性到達点で判定）
    if (projectedY > 140 && Math.abs(projectedY) > Math.abs(projectedX)) {
      onClose();
      return;
    }
    // 左右フリック / スワイプで次・前の写真へ
    if (projectedX < -95 && hasNext) {
      onChangeIndex(currentIndex + 1);
    } else if (projectedX > 95 && hasPrev) {
      onChangeIndex(currentIndex - 1);
    }
  };

  const backdropDim = Math.max(0.45, 0.96 - Math.max(0, dragOffset.y) / 420);
  const dragScale = Math.max(0.86, 1 - Math.max(0, dragOffset.y) / 1400);

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.985 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      style={{ backgroundColor: `rgba(5, 5, 7, ${backdropDim})` }}
      className={`fixed inset-x-0 bottom-0 z-50 backdrop-blur-2xl flex flex-col select-none ${
        isDesktop ? 'top-9' : 'top-0'
      }`}
    >
      {/* 上部バー（Apple Chrome Glass） */}
      <div className="h-14 px-3 sm:px-5 flex items-center justify-between apple-chrome-glass shrink-0 z-10">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={onClose}
            className="apple-press p-2 rounded-full bg-white/[0.1] hover:bg-white/[0.18] text-white/90 cursor-pointer"
            title="閉じる (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="text-[14px] font-semibold apple-title text-white/95 truncate">
              {photo.baseName}
            </div>
            <div className="text-[11px] text-white/50 tabular-nums">
              {currentIndex + 1} / {photos.length} ・ {photo.takenAt}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {photo.rawPath && (
            <a
              href={`/api/photos/${photo.id}/download/raw`}
              download
              className="apple-press inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0A84FF] hover:bg-[#1E90FF] text-white text-xs font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_6px_18px_-4px_rgba(10,132,255,0.45)]"
              title="iPhoneの共有からLightroomモバイルへ送る用"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">RAWをダウンロード ({rawExtLabel})</span>
              <span className="sm:hidden">RAW</span>
            </a>
          )}

          <a
            href={`/api/photos/${photo.id}/download/jpeg`}
            download
            className="apple-press inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.1] hover:bg-white/[0.18] text-white/90 text-xs font-medium ring-1 ring-inset ring-white/12"
          >
            <FileImage className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">JPEGで保存</span>
            <span className="sm:hidden">JPEG</span>
          </a>

          <button
            onClick={() => setShowInfo((v) => !v)}
            className={`apple-press p-2 rounded-full ring-1 ring-inset cursor-pointer ${
              showInfo
                ? 'bg-white/18 ring-white/25 text-white'
                : 'bg-white/[0.07] ring-white/[0.09] text-white/55 hover:text-white'
            }`}
            title="EXIF情報表示切替 (I)"
          >
            <Info className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* メインエリア */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* 写真表示エリア（即座に切り替え + 1:1 物理ドラッグ＆スプリング復帰） */}
          <div
            ref={stageRef}
            className="relative flex-1 flex items-center justify-center overflow-hidden p-2 sm:p-4 touch-none min-h-0"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          >
            {hasPrev && (
              <button
                onClick={() => onChangeIndex(currentIndex - 1)}
                className="apple-press hidden sm:flex absolute left-4 z-10 w-10 h-10 rounded-full apple-pill-glass items-center justify-center text-white/90 hover:bg-white/20 cursor-pointer"
                title="前の写真 (←)"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            <motion.img
              key={photo.id}
              src={previewUrl}
              alt={photo.baseName}
              decoding="async"
              animate={{
                x: dragOffset.x,
                y: dragOffset.y,
                scale: isDragging ? dragScale : 1,
              }}
              transition={isDragging ? { duration: 0 } : APPLE_SPRING_MOMENTUM}
              className="max-w-full max-h-full object-contain rounded-xl shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] pointer-events-none"
            />

            {hasNext && (
              <button
                onClick={() => onChangeIndex(currentIndex + 1)}
                className="apple-press hidden sm:flex absolute right-4 z-10 w-10 h-10 rounded-full apple-pill-glass items-center justify-center text-white/90 hover:bg-white/20 cursor-pointer"
                title="次の写真 (→)"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* 選別操作バー（Apple Pill Glass） */}
          <div className="px-3 py-2 flex items-center justify-center shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2 px-3 py-1.5 rounded-full apple-pill-glass">
              <button
                onClick={() =>
                  void onUpdatePhoto(photo.id, {
                    status: photo.status === 'pick' ? 'unreviewed' : 'pick',
                  })
                }
                className={`apple-press flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                  photo.status === 'pick'
                    ? 'bg-[#30D158] text-black shadow-[0_4px_16px_rgba(48,209,88,0.4)]'
                    : 'bg-white/[0.08] text-white/85 hover:bg-white/[0.15]'
                }`}
                title="採用 (P)"
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                採用 <span className="hidden sm:inline opacity-65">(P)</span>
              </button>

              <button
                onClick={() =>
                  void onUpdatePhoto(photo.id, {
                    status: photo.status === 'reject' ? 'unreviewed' : 'reject',
                  })
                }
                className={`apple-press flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                  photo.status === 'reject'
                    ? 'bg-[#FF453A] text-white shadow-[0_4px_16px_rgba(255,69,58,0.4)]'
                    : 'bg-white/[0.08] text-white/85 hover:bg-white/[0.15]'
                }`}
                title="バツ (X)"
              >
                <X className="w-3.5 h-3.5 stroke-[2.5]" />
                バツ <span className="hidden sm:inline opacity-65">(X)</span>
              </button>

              <div className="w-px h-5 bg-white/12 mx-1" />

              {/* ★レーティング */}
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    onClick={() =>
                      void onUpdatePhoto(photo.id, { rating: photo.rating === star ? 0 : star })
                    }
                    className="apple-press p-1 cursor-pointer"
                    title={`★${star} (${star}キー)`}
                  >
                    <Star
                      className={`w-4 h-4 transition ${
                        star <= photo.rating
                          ? 'fill-[#FFD60A] text-[#FFD60A]'
                          : 'text-white/35 hover:text-white/75'
                      }`}
                    />
                  </button>
                ))}
              </div>

              <button
                onClick={() => void onUpdatePhoto(photo.id, { status: 'unreviewed', rating: 0 })}
                className="apple-press p-1.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 cursor-pointer"
                title="選別・★を解除 (0)"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 画面下の前後プレビュー（フィルムストリップ） */}
          <div className="h-20 sm:h-24 border-t border-white/[0.08] bg-black/55 backdrop-blur-2xl px-3 flex items-center shrink-0">
            <div className="w-full overflow-x-auto flex items-center gap-2 py-2">
              {photos.map((item, idx) => {
                const isCurrent = idx === currentIndex;
                const isPicked = item.status === 'pick';
                const isRejected = item.status === 'reject';
                const thumb = getThumbUrl(item);

                return (
                  <button
                    key={item.id}
                    ref={(el) => {
                      filmstripRefs.current[idx] = el;
                    }}
                    onClick={() => onChangeIndex(idx)}
                    className={`apple-press relative shrink-0 h-14 sm:h-16 aspect-[4/3] rounded-[10px] overflow-hidden cursor-pointer ${
                      isCurrent
                        ? 'ring-2 ring-[#0A84FF] scale-105 opacity-100 z-10 shadow-[0_8px_20px_-4px_rgba(10,132,255,0.45)]'
                        : isRejected
                          ? 'opacity-30 hover:opacity-75 ring-1 ring-[#FF453A]/50'
                          : isPicked
                            ? 'opacity-85 hover:opacity-100 ring-1 ring-[#30D158]/70'
                            : 'opacity-55 hover:opacity-95 ring-1 ring-white/12'
                    }`}
                    title={item.baseName}
                  >
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={item.baseName}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-zinc-900 flex items-center justify-center text-[9px] text-white/40">
                        {idx + 1}
                      </div>
                    )}

                    {isPicked && (
                      <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#30D158] text-black flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    )}
                    {isRejected && (
                      <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#FF453A] text-white flex items-center justify-center">
                        <X className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    )}
                    {item.rating > 0 && (
                      <span className="absolute bottom-0.5 left-1 text-[9px] font-bold text-[#FFD60A] drop-shadow">
                        ★{item.rating}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 右側 EXIF & タグパネル */}
        {showInfo && (
          <div className="w-full lg:w-80 max-h-56 lg:max-h-none overflow-y-auto apple-sidebar-glass border-t lg:border-t-0 lg:border-l border-white/[0.08] p-4 space-y-5 shrink-0">
            <div>
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase apple-section-label mb-2">
                <Camera className="w-3.5 h-3.5 text-[#0A84FF]" />
                撮影情報 (EXIF)
              </div>
              <div className="p-3.5 rounded-2xl bg-white/[0.045] ring-1 ring-inset ring-white/[0.07] space-y-2.5">
                <div className="text-[14px] font-semibold apple-title text-white/95">
                  {photo.cameraModel || photo.cameraMake || 'カメラ情報なし'}
                </div>
                {photo.lensModel && <div className="text-xs text-white/55">{photo.lensModel}</div>}

                <div className="grid grid-cols-4 gap-1.5 pt-2.5 border-t border-white/[0.07] text-center">
                  <div className="p-1.5 rounded-xl bg-black/35">
                    <div className="text-[10px] text-white/45">焦点</div>
                    <div className="text-xs font-medium text-white/90 tabular-nums">
                      {photo.focalLength || '-'}
                    </div>
                  </div>
                  <div className="p-1.5 rounded-xl bg-black/35">
                    <div className="text-[10px] text-white/45">F値</div>
                    <div className="text-xs font-medium text-white/90 tabular-nums">
                      {apertureDisplay}
                    </div>
                  </div>
                  <div className="p-1.5 rounded-xl bg-black/35">
                    <div className="text-[10px] text-white/45">SS</div>
                    <div className="text-xs font-medium text-white/90 tabular-nums">
                      {photo.shutterSpeed || '-'}
                    </div>
                  </div>
                  <div className="p-1.5 rounded-xl bg-black/35">
                    <div className="text-[10px] text-white/45">ISO</div>
                    <div className="text-xs font-medium text-white/90 tabular-nums">
                      {photo.iso ?? '-'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* タグ付け */}
            <div>
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase apple-section-label mb-2">
                <Tag className="w-3.5 h-3.5 text-[#FF9F0A]" />
                タグ
              </div>
              <div className="flex flex-wrap gap-1.5">
                {allTags.map((tag) => {
                  const active = photoTagIds.has(tag.id);
                  return (
                    <button
                      key={tag.id}
                      onClick={() => void onToggleTag(photo.id, tag.id)}
                      className={`apple-press px-3 py-1 rounded-full text-xs font-medium ring-1 ring-inset cursor-pointer ${
                        active
                          ? 'bg-white/18 ring-white/30 text-white'
                          : 'bg-white/[0.04] ring-white/[0.08] text-white/55 hover:text-white/90'
                      }`}
                    >
                      <span
                        className="inline-block w-2 h-2 rounded-full mr-1.5"
                        style={{ backgroundColor: tag.color }}
                      />
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ファイル詳細 */}
            <div className="space-y-2 text-xs text-white/50 border-t border-white/[0.07] pt-3.5">
              <div className="flex justify-between">
                <span>フォルダ</span>
                <span className="text-white/85 font-medium">{photo.dateFolder}</span>
              </div>
              {photo.width && photo.height && (
                <div className="flex justify-between">
                  <span>解像度</span>
                  <span className="text-white/85 tabular-nums">
                    {photo.width} × {photo.height}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span>RAWファイル</span>
                <span className="text-white/85 tabular-nums">
                  {photo.rawPath ? `${rawExtLabel} (${formatBytes(photo.rawSize)})` : 'なし'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>JPEGファイル</span>
                <span className="text-white/85 tabular-nums">
                  {photo.jpegPath ? formatBytes(photo.jpegSize) : 'お掃除済み / なし'}
                </span>
              </div>
            </div>

            <div className="hidden lg:block text-[11px] text-white/45 bg-white/[0.035] rounded-2xl p-3 leading-relaxed">
              キー操作：<span className="text-white/80 font-medium">P</span> 採用 /{' '}
              <span className="text-white/80 font-medium">X</span> バツ /{' '}
              <span className="text-white/80 font-medium">1〜5</span> ★ /{' '}
              <span className="text-white/80 font-medium">0</span> 解除 /{' '}
              <span className="text-white/80 font-medium">← →</span> 移動
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
};
