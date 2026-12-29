import React from 'react';
import { motion } from 'motion/react';
import { Check, Download, Film, ImageOff, Play, Star, X } from 'lucide-react';
import type { PhotoItem } from '../../shared/types';
import { formatDuration, getThumbUrl } from '../api';
import { APPLE_SPRING_SNAPPY } from '../appleMotion';

interface PhotoGridProps {
  photos: PhotoItem[];
  loading: boolean;
  onSelectPhoto: (index: number) => void;
  onOpenImport: () => void;
}

export const PhotoGrid: React.FC<PhotoGridProps> = ({
  photos,
  loading,
  onSelectPhoto,
  onOpenImport,
}) => {
  if (loading && photos.length === 0) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2 sm:gap-2.5 px-3 sm:px-5 pt-28 sm:pt-20 pb-8">
        {Array.from({ length: 12 }).map((_, i) => (
          <div
            key={i}
            className="aspect-[4/3] rounded-[14px] bg-white/[0.045] animate-pulse ring-1 ring-inset ring-white/[0.06]"
          />
        ))}
      </div>
    );
  }

  if (photos.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center px-8 pt-24 pb-12 text-center">
        <div className="w-16 h-16 rounded-[22px] glass-card flex items-center justify-center mb-4">
          <ImageOff className="w-7 h-7 text-white/40" />
        </div>
        <h2 className="text-[17px] font-semibold apple-title text-white/92">
          表示する写真がありません
        </h2>
        <p className="text-[13px] text-white/50 mt-1.5 max-w-sm leading-relaxed">
          SDカードやフォルダから写真を取り込むか、左側の絞り込み条件を変更してください。
        </p>
        <button
          onClick={onOpenImport}
          className="apple-press mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0A84FF] hover:bg-[#1E90FF] text-white text-[13px] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_8px_24px_-6px_rgba(10,132,255,0.5)] cursor-pointer"
        >
          <Download className="w-4 h-4" />
          写真を取り込む
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-3 px-3 sm:px-5 pt-28 sm:pt-20 pb-12">
      {photos.map((photo, index) => {
        const thumbUrl = getThumbUrl(photo);
        const isVideo = photo.mediaType === 'video';
        const durationLabel = isVideo ? formatDuration(photo.durationSec) : '';
        const isRejected = photo.status === 'reject';
        const isPicked = photo.status === 'pick';

        return (
          <motion.button
            key={photo.id}
            whileHover={{ y: -2.5 }}
            whileTap={{ scale: 0.978 }}
            transition={APPLE_SPRING_SNAPPY}
            onClick={() => onSelectPhoto(index)}
            className={`group relative aspect-[4/3] rounded-[13px] overflow-hidden bg-[#0e0f14] text-left cursor-pointer transition-all duration-200 ${
              isPicked
                ? 'ring-[1.5px] ring-[#30D158]/80 shadow-[0_12px_30px_-10px_rgba(48,209,88,0.38)]'
                : isRejected
                  ? 'ring-1 ring-[#FF453A]/50 opacity-45 hover:opacity-85 saturate-50 hover:saturate-100'
                  : 'ring-1 ring-inset ring-white/[0.08] hover:ring-white/[0.24] shadow-[0_8px_22px_-12px_rgba(0,0,0,0.8)] hover:shadow-[0_18px_36px_-12px_rgba(0,0,0,0.9)]'
            }`}
          >
            {thumbUrl ? (
              <img
                src={thumbUrl}
                alt={photo.baseName}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.045]"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-white/40 text-xs">
                {isVideo && <Film className="w-6 h-6 text-[#BF5AF2]/80" />}
                <span className="sv-mono truncate max-w-[85%]">{photo.baseName}</span>
              </div>
            )}

            {/* ホバー時の光学ハイライトエッジ */}
            <div className="pointer-events-none absolute inset-0 rounded-[13px] ring-1 ring-inset ring-white/[0.06] group-hover:ring-white/[0.16] transition-colors" />

            {/* 上部バッジ（RAW / JPG / 動画形式を常に一目で確認できるすりガラスピル） */}
            <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-none">
              <div className="flex items-center gap-1 opacity-90 group-hover:opacity-100 transition-opacity duration-200">
                {isVideo ? (
                  <span className="sv-mono inline-flex items-center gap-1 px-1.5 py-[2px] rounded-md text-[9.5px] font-semibold tracking-wider bg-black/65 backdrop-blur-md text-[#D084FF] ring-1 ring-inset ring-white/15">
                    <Play className="w-2.5 h-2.5 fill-current" />
                    {photo.videoExt?.replace('.', '') || 'VIDEO'}
                  </span>
                ) : (
                  <>
                    {photo.rawPath && (
                      <span className="sv-mono px-1.5 py-[2px] rounded-md text-[9.5px] font-semibold tracking-wider bg-black/65 backdrop-blur-md text-[#7CC4FF] ring-1 ring-inset ring-white/15">
                        {photo.rawExt?.replace('.', '') || 'RAW'}
                      </span>
                    )}
                    {photo.jpegPath && (
                      <span className="sv-mono px-1.5 py-[2px] rounded-md text-[9.5px] font-medium tracking-wider bg-black/55 backdrop-blur-md text-white/80 ring-1 ring-inset ring-white/12">
                        JPG
                      </span>
                    )}
                  </>
                )}
              </div>

              {isPicked && (
                <span className="w-5 h-5 rounded-full bg-[#30D158] text-black flex items-center justify-center shadow-[0_2px_10px_rgba(48,209,88,0.55)]">
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
              )}
              {isRejected && (
                <span className="w-5 h-5 rounded-full bg-[#FF453A] text-white flex items-center justify-center shadow-[0_2px_10px_rgba(255,69,58,0.55)]">
                  <X className="w-3 h-3 stroke-[3]" />
                </span>
              )}
            </div>

            {/* 下部メタ情報（写真が主役になるよう普段は極薄、ホバーでくっきり表示） */}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/82 via-black/32 to-transparent pt-8 pb-2 px-2.5 flex items-end justify-between gap-1 opacity-80 group-hover:opacity-100 transition-opacity duration-200">
              <div className="min-w-0">
                <div className="sv-mono text-[10.5px] font-medium text-white/85 group-hover:text-white truncate drop-shadow-sm">
                  {photo.baseName}
                </div>
                {photo.tags.length > 0 && (
                  <div className="flex items-center gap-1 mt-1 overflow-hidden">
                    {photo.tags.slice(0, 2).map((t) => (
                      <span
                        key={t.id}
                        className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded-full text-[9px] font-medium bg-black/55 backdrop-blur-md text-white/90 ring-1 ring-inset ring-white/15 truncate"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: t.color }}
                        />
                        {t.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {durationLabel && (
                  <span className="sv-mono px-1.5 py-[1px] rounded-md text-[10px] font-semibold bg-black/70 backdrop-blur-md text-white/95 ring-1 ring-inset ring-white/15">
                    {durationLabel}
                  </span>
                )}
                {photo.rating > 0 && (
                  <div className="flex items-center gap-0.5">
                    {Array.from({ length: photo.rating }).map((_, idx) => (
                      <Star
                        key={idx}
                        className="w-2.5 h-2.5 fill-[#FFD60A] text-[#FFD60A] drop-shadow-[0_0_4px_rgba(255,214,10,0.45)]"
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </motion.button>
        );
      })}
    </div>
  );
};
