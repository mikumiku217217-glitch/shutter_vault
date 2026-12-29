import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Info,
  MapPin,
  Play,
  RotateCcw,
  Star,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DEFAULT_KEY_BINDINGS,
  type KeyBindings,
  type PhotoItem,
  type PhotoStatus,
  type TagItem,
} from '../../shared/types';
import {
  formatBytes,
  formatDuration,
  getPreviewUrl,
  getThumbUrl,
  getVideoStreamUrl,
} from '../api';
import { APPLE_SPRING_MOMENTUM, projectMomentum, rubberband } from '../appleMotion';
import { formatKeyLabel } from './SettingsModal';

interface LightboxProps {
  photos: PhotoItem[];
  currentIndex: number;
  allTags: TagItem[];
  keyBindings?: KeyBindings;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
  onUpdatePhoto: (id: number, body: { status?: PhotoStatus; rating?: number }) => Promise<void>;
  onToggleTag: (photoId: number, tagId: number) => Promise<void>;
}

const PRELOAD_RADIUS = 6;
const MIN_ZOOM = 1;
const MAX_ZOOM = 6;

interface TouchSample {
  x: number;
  y: number;
  t: number;
}

export const Lightbox: React.FC<LightboxProps> = ({
  photos,
  currentIndex,
  allTags,
  keyBindings = DEFAULT_KEY_BINDINGS,
  onClose,
  onChangeIndex,
  onUpdatePhoto,
  onToggleTag,
}) => {
  const photo = photos[currentIndex];
  const [showInfo, setShowInfo] = useState(true);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [zoomPan, setZoomPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [isZoomAnimating, setIsZoomAnimating] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const samplesRef = useRef<TouchSample[]>([]);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const zoomStateRef = useRef({ scale: 1, x: 0, y: 0 });
  const preloadedUrlsRef = useRef<Set<string>>(new Set());
  const filmstripRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  zoomStateRef.current = { scale: zoomScale, x: zoomPan.x, y: zoomPan.y };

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

  // 写真切り替え時にズーム・パンをリセット
  useEffect(() => {
    setZoomScale(1);
    setZoomPan({ x: 0, y: 0 });
    setIsPanning(false);
    setIsZoomAnimating(false);
    panStartRef.current = null;
  }, [photo?.id]);

  // パン範囲をステージと画像サイズ内に収める
  const clampPan = (x: number, y: number, scale: number) => {
    if (scale <= 1) return { x: 0, y: 0 };
    const stage = stageRef.current;
    const img = imgRef.current;
    if (!stage) return { x, y };
    const baseW = img?.clientWidth || stage.clientWidth;
    const baseH = img?.clientHeight || stage.clientHeight;
    const maxX = Math.max(0, (baseW * scale - stage.clientWidth) / 2);
    const maxY = Math.max(0, (baseH * scale - stage.clientHeight) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  // 指定ポイントを中心にズーム倍率を変更
  const zoomAtPoint = (nextScaleRaw: number, clientX?: number, clientY?: number, animate = false) => {
    const nextScale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextScaleRaw));
    setIsZoomAnimating(animate);
    if (nextScale <= 1.01) {
      setZoomScale(1);
      setZoomPan({ x: 0, y: 0 });
      return;
    }

    const stage = stageRef.current;
    const { scale: curScale, x: curX, y: curY } = zoomStateRef.current;
    let nextX = curX;
    let nextY = curY;

    if (stage && clientX !== undefined && clientY !== undefined) {
      const rect = stage.getBoundingClientRect();
      const mx = clientX - (rect.left + rect.width / 2);
      const my = clientY - (rect.top + rect.height / 2);
      const ratio = nextScale / curScale;
      nextX = mx - (mx - curX) * ratio;
      nextY = my - (my - curY) * ratio;
    } else {
      const ratio = nextScale / curScale;
      nextX = curX * ratio;
      nextY = curY * ratio;
    }

    const clamped = clampPan(nextX, nextY, nextScale);
    setZoomScale(nextScale);
    setZoomPan(clamped);
  };

  // マウスホイールでカーソル位置を中心にズーム（動画は除く）
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !photo || photo.mediaType === 'video') return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      // ピンチ(ctrlKey)と通常ホイールどちらでも自然な倍率変化にする
      const intensity = e.ctrlKey ? 0.008 : 0.0018;
      const factor = Math.exp(-e.deltaY * intensity);
      const targetScale = zoomStateRef.current.scale * factor;
      zoomAtPoint(targetScale, e.clientX, e.clientY, false);
    };

    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [photo?.id, photo?.mediaType]);

  // 拡大中のマウスドラッグで表示位置を移動（パン）
  useEffect(() => {
    if (!isPanning) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!panStartRef.current) return;
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      const clamped = clampPan(
        panStartRef.current.panX + dx,
        panStartRef.current.panY + dy,
        zoomStateRef.current.scale,
      );
      setZoomPan(clamped);
    };

    const handleMouseUp = () => {
      panStartRef.current = null;
      setIsPanning(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isPanning]);

  // 下部フィルムストリップで現在の写真を自動で中央にスクロール
  useEffect(() => {
    const el = filmstripRefs.current[currentIndex];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [currentIndex]);

  useEffect(() => {
    if (!photo) return;
    const matchKey = (evKey: string, binding: string) =>
      evKey === binding || evKey.toLowerCase() === binding.toLowerCase();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (matchKey(e.key, keyBindings.prev) && hasPrev) {
        e.preventDefault();
        onChangeIndex(currentIndex - 1);
      } else if (matchKey(e.key, keyBindings.next) && hasNext) {
        e.preventDefault();
        onChangeIndex(currentIndex + 1);
      } else if (matchKey(e.key, keyBindings.reject)) {
        e.preventDefault();
        void onUpdatePhoto(photo.id, {
          status: photo.status === 'reject' ? 'unreviewed' : 'reject',
        });
      } else if (matchKey(e.key, keyBindings.pick)) {
        e.preventDefault();
        void onUpdatePhoto(photo.id, {
          status: photo.status === 'pick' ? 'unreviewed' : 'pick',
        });
      } else if (matchKey(e.key, keyBindings.clear)) {
        e.preventDefault();
        void onUpdatePhoto(photo.id, { status: 'unreviewed', rating: 0 });
      } else if (['1', '2', '3', '4', '5'].includes(e.key)) {
        e.preventDefault();
        void onUpdatePhoto(photo.id, { rating: Number(e.key) });
      } else if (matchKey(e.key, keyBindings.toggleInfo)) {
        e.preventDefault();
        setShowInfo((v) => !v);
      } else if (e.key === ' ' && photo.mediaType === 'video' && videoRef.current) {
        e.preventDefault();
        if (videoRef.current.paused) {
          void videoRef.current.play();
        } else {
          videoRef.current.pause();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [photo, currentIndex, hasPrev, hasNext, keyBindings, onClose, onChangeIndex, onUpdatePhoto]);

  if (!photo) return null;

  const isVideo = photo.mediaType === 'video';
  const previewUrl = getPreviewUrl(photo);
  const videoStreamUrl = isVideo ? getVideoStreamUrl(photo) : '';
  const durationLabel = isVideo ? formatDuration(photo.durationSec) : '';
  const rawExtLabel = photo.rawExt || '.RAW';
  const videoExtLabel = photo.videoExt || '.MP4';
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

  const handleStageMouseDown = (e: React.MouseEvent) => {
    if (isVideo || zoomScale <= 1 || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    setIsZoomAnimating(false);
    setIsPanning(true);
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: zoomPan.x,
      panY: zoomPan.y,
    };
  };

  const handleStageDoubleClick = (e: React.MouseEvent) => {
    if (isVideo) return;
    if ((e.target as HTMLElement).closest('button')) return;
    if (zoomScale > 1.05) {
      zoomAtPoint(1, undefined, undefined, true);
    } else {
      zoomAtPoint(2.5, e.clientX, e.clientY, true);
    }
  };

  const backdropDim = Math.max(0.45, 0.96 - Math.max(0, dragOffset.y) / 420);
  const dragScale = Math.max(0.86, 1 - Math.max(0, dragOffset.y) / 1400);
  const isZoomed = !isVideo && zoomScale > 1.01;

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
            <div className="sv-mono text-[13.5px] font-semibold text-white/95 truncate">
              {photo.baseName}
            </div>
            <div className="sv-mono text-[10.5px] text-white/45">
              {currentIndex + 1} / {photos.length} ・ {photo.takenAt}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!isVideo && (
            <div className="hidden sm:flex items-center gap-1 px-1.5 py-1 rounded-full bg-white/[0.07] ring-1 ring-inset ring-white/[0.09]">
              <button
                onClick={() => zoomAtPoint(zoomScale / 1.4, undefined, undefined, true)}
                disabled={zoomScale <= MIN_ZOOM}
                className="apple-press p-1 rounded-full text-white/75 hover:text-white hover:bg-white/10 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                title="縮小"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => zoomAtPoint(1, undefined, undefined, true)}
                className={`apple-press sv-mono px-1.5 py-0.5 rounded-full text-[11px] font-medium cursor-pointer ${
                  isZoomed
                    ? 'text-[#64D2FF] hover:bg-white/10'
                    : 'text-white/60 hover:text-white'
                }`}
                title="100%に戻す（ダブルクリックでも切替可能）"
              >
                {Math.round(zoomScale * 100)}%
              </button>
              <button
                onClick={() => zoomAtPoint(zoomScale * 1.4, undefined, undefined, true)}
                disabled={zoomScale >= MAX_ZOOM}
                className="apple-press p-1 rounded-full text-white/75 hover:text-white hover:bg-white/10 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                title="拡大"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            onClick={() => setShowInfo((v) => !v)}
            className={`apple-press p-2 rounded-full ring-1 ring-inset cursor-pointer ${
              showInfo
                ? 'bg-white/18 ring-white/25 text-white'
                : 'bg-white/[0.07] ring-white/[0.09] text-white/55 hover:text-white'
            }`}
            title={`EXIF情報表示切替 (${formatKeyLabel(keyBindings.toggleInfo)})`}
          >
            <Info className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* メインエリア */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* 写真表示エリア（即座に切り替え + ホイールズーム・パン + 1:1 物理ドラッグ） */}
          <div
            ref={stageRef}
            className={`relative flex-1 flex items-center justify-center overflow-hidden p-2 sm:p-4 touch-none min-h-0 ${
              isZoomed ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : ''
            }`}
            onTouchStart={isZoomed ? undefined : handleTouchStart}
            onTouchMove={isZoomed ? undefined : handleTouchMove}
            onTouchEnd={isZoomed ? undefined : handleTouchEnd}
            onMouseDown={handleStageMouseDown}
            onDoubleClick={handleStageDoubleClick}
          >
            {hasPrev && (
              <button
                onClick={() => onChangeIndex(currentIndex - 1)}
                className="apple-press hidden sm:flex absolute left-4 z-10 w-10 h-10 rounded-full apple-pill-glass items-center justify-center text-white/90 hover:bg-white/20 cursor-pointer"
                title={`前の写真 (${formatKeyLabel(keyBindings.prev)})`}
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {isVideo ? (
              <motion.div
                key={photo.id}
                animate={{
                  x: dragOffset.x,
                  y: dragOffset.y,
                  scale: isDragging ? dragScale : 1,
                }}
                transition={isDragging ? { duration: 0 } : APPLE_SPRING_MOMENTUM}
                className="w-full h-full flex items-center justify-center"
              >
                <video
                  ref={videoRef}
                  src={videoStreamUrl}
                  poster={previewUrl || undefined}
                  controls
                  playsInline
                  preload="metadata"
                  className="max-w-full max-h-full rounded-xl shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] bg-black outline-none"
                />
              </motion.div>
            ) : (
              <motion.img
                ref={imgRef}
                key={photo.id}
                src={previewUrl}
                alt={photo.baseName}
                decoding="async"
                draggable={false}
                animate={{
                  x: isZoomed ? zoomPan.x : dragOffset.x,
                  y: isZoomed ? zoomPan.y : dragOffset.y,
                  scale: isZoomed ? zoomScale : isDragging ? dragScale : 1,
                }}
                transition={
                  isDragging || isPanning || (!isZoomAnimating && isZoomed)
                    ? { duration: 0 }
                    : isZoomAnimating
                      ? { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
                      : APPLE_SPRING_MOMENTUM
                }
                className="max-w-full max-h-full object-contain rounded-xl shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] pointer-events-none"
              />
            )}

            {hasNext && (
              <button
                onClick={() => onChangeIndex(currentIndex + 1)}
                className="apple-press hidden sm:flex absolute right-4 z-10 w-10 h-10 rounded-full apple-pill-glass items-center justify-center text-white/90 hover:bg-white/20 cursor-pointer"
                title={`次の写真 (${formatKeyLabel(keyBindings.next)})`}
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
                title={`採用 (${formatKeyLabel(keyBindings.pick)})`}
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                採用{' '}
                <span className="hidden sm:inline opacity-65">
                  ({formatKeyLabel(keyBindings.pick)})
                </span>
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
                title={`バツ (${formatKeyLabel(keyBindings.reject)})`}
              >
                <X className="w-3.5 h-3.5 stroke-[2.5]" />
                バツ{' '}
                <span className="hidden sm:inline opacity-65">
                  ({formatKeyLabel(keyBindings.reject)})
                </span>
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
                title={`選別・★を解除 (${formatKeyLabel(keyBindings.clear)})`}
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

                    {item.mediaType === 'video' && (
                      <span className="absolute top-1 left-1 w-4 h-4 rounded-full bg-black/75 text-[#BF5AF2] flex items-center justify-center">
                        <Play className="w-2.5 h-2.5 fill-current" />
                      </span>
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
                  <div className="p-1.5 rounded-xl bg-black/45 border border-white/[0.06]">
                    <div className="text-[9px] uppercase tracking-[0.08em] text-white/40">焦点</div>
                    <div className="sv-mono text-[11.5px] font-semibold text-white/92 mt-0.5">
                      {photo.focalLength || '-'}
                    </div>
                  </div>
                  <div className="p-1.5 rounded-xl bg-black/45 border border-white/[0.06]">
                    <div className="text-[9px] uppercase tracking-[0.08em] text-white/40">F値</div>
                    <div className="sv-mono text-[11.5px] font-semibold text-white/92 mt-0.5">
                      {apertureDisplay}
                    </div>
                  </div>
                  <div className="p-1.5 rounded-xl bg-black/45 border border-white/[0.06]">
                    <div className="text-[9px] uppercase tracking-[0.08em] text-white/40">SS</div>
                    <div className="sv-mono text-[11.5px] font-semibold text-white/92 mt-0.5">
                      {photo.shutterSpeed || '-'}
                    </div>
                  </div>
                  <div className="p-1.5 rounded-xl bg-black/45 border border-white/[0.06]">
                    <div className="text-[9px] uppercase tracking-[0.08em] text-white/40">ISO</div>
                    <div className="sv-mono text-[11.5px] font-semibold text-white/92 mt-0.5">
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
              {photo.latitude != null && photo.longitude != null && (
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#FF453A]" />
                    撮影地
                  </span>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${photo.latitude},${photo.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#64D2FF] hover:text-white transition truncate"
                    title="Googleマップで撮影地点を開く"
                  >
                    <span className="truncate">
                      {photo.locationName ||
                        `${photo.latitude.toFixed(4)}, ${photo.longitude.toFixed(4)}`}
                    </span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                </div>
              )}
              {photo.width && photo.height && (
                <div className="flex justify-between">
                  <span>解像度</span>
                  <span className="text-white/85 tabular-nums">
                    {photo.width} × {photo.height}
                  </span>
                </div>
              )}
              {isVideo ? (
                <>
                  {durationLabel && (
                    <div className="flex justify-between">
                      <span>再生時間</span>
                      <span className="text-white/85 tabular-nums inline-flex items-center gap-1">
                        <Film className="w-3 h-3 text-[#BF5AF2]" />
                        {durationLabel}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>動画ファイル</span>
                    <span className="text-white/85 tabular-nums">
                      {photo.videoPath ? `${videoExtLabel} (${formatBytes(photo.videoSize)})` : 'なし'}
                    </span>
                  </div>
                </>
              ) : (
                <>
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
                </>
              )}
            </div>

            <div className="hidden lg:block text-[11px] text-white/45 bg-white/[0.035] rounded-2xl p-3 leading-relaxed">
              キー操作：
              <span className="text-white/80 font-medium">{formatKeyLabel(keyBindings.pick)}</span>{' '}
              採用 /{' '}
              <span className="text-white/80 font-medium">
                {formatKeyLabel(keyBindings.reject)}
              </span>{' '}
              バツ / <span className="text-white/80 font-medium">1〜5</span> ★ /{' '}
              <span className="text-white/80 font-medium">{formatKeyLabel(keyBindings.clear)}</span>{' '}
              解除 /{' '}
              <span className="text-white/80 font-medium">
                {formatKeyLabel(keyBindings.prev)} {formatKeyLabel(keyBindings.next)}
              </span>{' '}
              移動
              {!isVideo && (
                <>
                  {' '}
                  / <span className="text-white/80 font-medium">ホイール</span> ズーム（ドラッグ移動）
                </>
              )}
              {isVideo && (
                <>
                  {' '}
                  / <span className="text-white/80 font-medium">Space</span> 再生・停止
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
};
