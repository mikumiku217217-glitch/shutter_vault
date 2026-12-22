import React from 'react';
import { motion } from 'motion/react';
import { Check, Download, ImageOff, Star, X } from 'lucide-react';
import type { PhotoItem } from '../../shared/types';
import { getThumbUrl } from '../api';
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
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2 sm:gap-2.5 px-3 sm:px-5 pt-20 pb-8">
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
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2 sm:gap-2.5 px-3 sm:px-5 pt-20 pb-10">
      {photos.map((photo, index) => {
        const thumbUrl = getThumbUrl(photo);
        const isRejected = photo.status === 'reject';
        const isPicked = photo.status === 'pick';

        return (
          <motion.button
            key={photo.id}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.975 }}
            transition={APPLE_SPRING_SNAPPY}
            onClick={() => onSelectPhoto(index)}
            className={`group relative aspect-[4/3] rounded-[14px] overflow-hidden bg-[#121216] text-left cursor-pointer transition-shadow duration-200 ${
              isPicked
                ? 'ring-2 ring-[#30D158]/80 shadow-[0_10px_28px_-10px_rgba(48,209,88,0.35)]'
                : isRejected
                  ? 'ring-1 ring-[#FF453A]/55 opacity-50 hover:opacity-85'
                  : 'ring-1 ring-inset ring-white/[0.08] hover:ring-white/25 hover:shadow-[0_14px_32px_-12px_rgba(0,0,0,0.8)]'
            }`}
          >
            {thumbUrl ? (
              <img
                src={thumbUrl}
                alt={photo.baseName}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.035]"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-white/35 text-xs">
                {photo.baseName}
              </div>
            )}

            {/* 上部バッジ（控えめで写真を引き立てるすりガラスピル） */}
            <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-none">
              <div className="flex items-center gap-1 opacity-85 group-hover:opacity-100 transition-opacity">
                {photo.rawPath && (
                  <span className="px-1.5 py-[2px] rounded-md text-[10px] font-semibold tracking-wide bg-black/55 backdrop-blur-md text-[#64D2FF] ring-1 ring-inset ring-white/15">
                    {photo.rawExt?.replace('.', '') || 'RAW'}
                  </span>
                )}
                {photo.jpegPath && (
                  <span className="px-1.5 py-[2px] rounded-md text-[10px] font-medium tracking-wide bg-black/45 backdrop-blur-md text-white/80 ring-1 ring-inset ring-white/12">
                    JPG
                  </span>
                )}
              </div>

              {isPicked && (
                <span className="w-5 h-5 rounded-full bg-[#30D158] text-black flex items-center justify-center shadow-md">
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
              )}
              {isRejected && (
                <span className="w-5 h-5 rounded-full bg-[#FF453A] text-white flex items-center justify-center shadow-md">
                  <X className="w-3 h-3 stroke-[3]" />
                </span>
              )}
            </div>

            {/* 下部グラデーション（★評価・タグ・ファイル名） */}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent pt-7 pb-2 px-2.5 flex items-end justify-between gap-1">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-white/90 truncate drop-shadow-sm">
                  {photo.baseName}
                </div>
                {photo.tags.length > 0 && (
                  <div className="flex items-center gap-1 mt-0.5 overflow-hidden">
                    {photo.tags.slice(0, 2).map((t) => (
                      <span
                        key={t.id}
                        className="px-1.5 py-[1px] rounded-full text-[9.5px] font-medium bg-white/18 backdrop-blur-md text-white/95 truncate"
                      >
                        {t.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {photo.rating > 0 && (
                <div className="flex items-center gap-0.5 shrink-0">
                  {Array.from({ length: photo.rating }).map((_, idx) => (
                    <Star key={idx} className="w-2.5 h-2.5 fill-[#FFD60A] text-[#FFD60A]" />
                  ))}
                </div>
              )}
            </div>
          </motion.button>
        );
      })}
    </div>
  );
};
